//! Opt-in Obsidian-style [[wikilink]] parser and AI-ready document relation discovery engine.
//!
//! Never runs automatically in the background; invoked strictly when the user clicks
//! "Discover Document Relations" or via local MCP tool `zoyrn_propose_relations`.

use crate::error::Result;
use crate::files::{list_file_refs, list_relations, FileRef};
use crate::paths::resolve_under_root;
use regex::Regex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelationProposal {
    pub id: String,
    pub source_ref_id: String,
    pub source_rel_path: String,
    pub target_ref_id: String,
    pub target_rel_path: String,
    pub relation_type: String,
    pub label: String,
    pub evidence: String,
    pub origin: String, // "wikilink" | "ai_inferred" | "mcp"
}

fn infer_relation_type(src_rel: &str, tgt_rel: &str) -> (&'static str, &'static str) {
    let s = src_rel.split('/').next().unwrap_or("");
    let t = tgt_rel.split('/').next().unwrap_or("");
    match (s, t) {
        ("05_Test_Verify", "04_Sim_Exp")
        | ("05_Test_Verify", "03_Design")
        | ("05_Test_Verify", "01_Spec") => ("verifies", "实测验证上游设计/指标"),
        ("06_Issue_Change", _) => ("resolves", "问题整改关联"),
        ("07_Deliverable", _) | ("04_Sim_Exp", "03_Design") => ("produces", "产出/生成产物"),
        (_, "01_Spec") | (_, "02_Reference") => ("references", "依据规格/参考资料"),
        _ => ("references", "文档双向引用"),
    }
}

fn is_readable_text_ext(rel_path: &str) -> bool {
    let ext = rel_path
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "md" | "markdown" | "txt" | "cir" | "v" | "sv" | "c" | "h" | "cpp" | "py" | "rs" | "ts" | "json" | "yaml" | "yml"
    )
}

fn stem_key(rel_path: &str) -> String {
    let fname = rel_path.rsplit('/').next().unwrap_or(rel_path);
    fname
        .rsplit_once('.')
        .map(|(s, _)| s)
        .unwrap_or(fname)
        .to_ascii_lowercase()
}

/// Extract Obsidian-style `[[Target]]` or `[[Target|Alias]]` tokens from document text.
pub fn extract_wikilinks(content: &str) -> Vec<(String, Option<String>)> {
    let re = Regex::new(r"\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]").unwrap();
    let mut out = Vec::new();
    for cap in re.captures_iter(content) {
        let target = cap[1].trim().to_string();
        let label = cap.get(2).map(|m| m.as_str().trim().to_string());
        if !target.is_empty() {
            out.push((target, label));
        }
    }
    out
}

/// Scan project text documents for explicit Obsidian `[[wikilinks]]` and optional cross-stage semantic mentions.
/// Does NOT mutate database relations; returns proposals for user confirmation.
pub fn discover_relation_proposals(
    conn: &Connection,
    project_id: &str,
    root_dir: &Path,
    include_ai_heuristic: bool,
) -> Result<Vec<RelationProposal>> {
    let files = list_file_refs(conn, project_id)?;
    let existing_rels = list_relations(conn, project_id)?;
    let existing_pairs: HashSet<(String, String)> = existing_rels
        .iter()
        .map(|r| (r.source_ref_id.clone(), r.target_ref_id.clone()))
        .collect();

    let non_dirs: Vec<&FileRef> = files.iter().filter(|f| !f.is_dir && !f.hidden).collect();
    let mut lookup: HashMap<String, &FileRef> = HashMap::new();
    for f in &non_dirs {
        let fname = f.rel_path.rsplit('/').next().unwrap_or(&f.rel_path);
        lookup.insert(f.rel_path.to_ascii_lowercase(), f);
        lookup.insert(fname.to_ascii_lowercase(), f);
        lookup.insert(stem_key(&f.rel_path), f);
        if let Some(alias) = &f.display_alias {
            if !alias.trim().is_empty() {
                lookup.insert(alias.trim().to_ascii_lowercase(), f);
            }
        }
    }

    let mut proposals = Vec::new();
    let mut seen_pairs: HashSet<(String, String)> = existing_pairs;
    let mut seq = 0usize;

    for src in &non_dirs {
        if !is_readable_text_ext(&src.rel_path) {
            continue;
        }
        let abs = match resolve_under_root(root_dir, &src.rel_path) {
            Ok(p) if p.is_file() => p,
            _ => continue,
        };
        let raw = match std::fs::read(&abs) {
            Ok(b) => {
                let cap = b.len().min(64 * 1024);
                String::from_utf8_lossy(&b[..cap]).into_owned()
            }
            Err(_) => continue,
        };

        // 1. Explicit Obsidian [[wikilink]] extraction (pure offline)
        for (target_token, custom_label) in extract_wikilinks(&raw) {
            let key = target_token.to_ascii_lowercase();
            let tgt = lookup.get(&key).copied().or_else(|| {
                let no_ext = key.rsplit_once('.').map(|(s, _)| s).unwrap_or(&key);
                lookup.get(no_ext).copied()
            });
            if let Some(target_file) = tgt {
                if target_file.id == src.id {
                    continue;
                }
                let pair = (src.id.clone(), target_file.id.clone());
                if seen_pairs.insert(pair) {
                    let (rel_type, default_label) = infer_relation_type(&src.rel_path, &target_file.rel_path);
                    seq += 1;
                    proposals.push(RelationProposal {
                        id: format!("prop-wl-{seq}"),
                        source_ref_id: src.id.clone(),
                        source_rel_path: src.rel_path.clone(),
                        target_ref_id: target_file.id.clone(),
                        target_rel_path: target_file.rel_path.clone(),
                        relation_type: rel_type.into(),
                        label: custom_label.unwrap_or_else(|| default_label.into()),
                        evidence: format!("检测到 Obsidian 双链 [[{target_token}]]"),
                        origin: "wikilink".into(),
                    });
                }
            }
        }

        // 2. Optional AI / semantic cross-document mention inference (user opt-in)
        if include_ai_heuristic {
            let lower_body = raw.to_ascii_lowercase();
            for tgt in &non_dirs {
                if tgt.id == src.id {
                    continue;
                }
                let pair = (src.id.clone(), tgt.id.clone());
                if seen_pairs.contains(&pair) {
                    continue;
                }
                let tgt_fname = tgt.rel_path.rsplit('/').next().unwrap_or(&tgt.rel_path).to_ascii_lowercase();
                let tgt_stem = stem_key(&tgt.rel_path);
                let matched_token = if tgt_fname.len() >= 5 && lower_body.contains(&tgt_fname) {
                    Some(tgt_fname)
                } else if tgt_stem.len() >= 5 && lower_body.contains(&tgt_stem) {
                    Some(tgt_stem)
                } else {
                    None
                };
                if let Some(tok) = matched_token {
                    seen_pairs.insert(pair);
                    let (rel_type, default_label) = infer_relation_type(&src.rel_path, &tgt.rel_path);
                    seq += 1;
                    proposals.push(RelationProposal {
                        id: format!("prop-ai-{seq}"),
                        source_ref_id: src.id.clone(),
                        source_rel_path: src.rel_path.clone(),
                        target_ref_id: tgt.id.clone(),
                        target_rel_path: tgt.rel_path.clone(),
                        relation_type: rel_type.into(),
                        label: default_label.into(),
                        evidence: format!("AI 语义扫描：正文提及「{tok}」"),
                        origin: "ai_inferred".into(),
                    });
                }
            }
        }
    }

    Ok(proposals)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_file;
    use crate::fs_ops::{fs_create_file, scaffold_standard_project_dirs};
    use crate::projects::{add_project_root, create_project, CreateProjectInput};
    use tempfile::tempdir;

    #[test]
    fn test_wikilink_and_optional_ai_relation_discovery() {
        let tmp = tempdir().unwrap();
        let root_dir = tmp.path().join("proj");
        std::fs::create_dir_all(&root_dir).unwrap();
        let conn = open_file(&tmp.path().join("z.db")).unwrap();
        let p = create_project(
            &conn,
            &CreateProjectInput {
                code: "PRJ-WL".into(),
                name: "WikiProj".into(),
                description: String::new(),
                archetype: "hardware_fpga".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = add_project_root(&conn, &p.id, "main", true, "m1", &root_dir).unwrap();
        scaffold_standard_project_dirs(&conn, &p.id, &r.id, &root_dir).unwrap();

        fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "01_Spec/adc_spec_v2.md",
            "# ADC Spec",
        )
        .unwrap();
        fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "04_Sim_Exp/ldo_ripple_sim.cir",
            "* ripple sim",
        )
        .unwrap();
        fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "05_Test_Verify/power_report.md",
            "# Report\n依据 [[adc_spec_v2|ADC需求指标]]，并与 ldo_ripple_sim.cir 对比验证通过。",
        )
        .unwrap();

        // Wikilink-only mode finds explicit [[adc_spec_v2]] only
        let wl_only = discover_relation_proposals(&conn, &p.id, &root_dir, false).unwrap();
        assert_eq!(wl_only.len(), 1);
        assert_eq!(wl_only[0].origin, "wikilink");
        assert_eq!(wl_only[0].label, "ADC需求指标");

        // Opt-in AI semantic mode additionally finds ldo_ripple_sim.cir mention
        let with_ai = discover_relation_proposals(&conn, &p.id, &root_dir, true).unwrap();
        assert_eq!(with_ai.len(), 2);
        assert!(with_ai.iter().any(|x| x.origin == "ai_inferred" && x.relation_type == "verifies"));
    }
}
