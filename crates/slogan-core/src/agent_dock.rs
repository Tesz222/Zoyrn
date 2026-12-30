use crate::error::{Result, SloganError};
use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentContextPackage {
    pub project_summary: String,
    pub selected_file: Option<String>,
    pub diff_excerpt: String,
    pub truncated: bool,
}

fn redact_secrets(raw: &str) -> String {
    let re = Regex::new(r"(?i)(sk-[a-z0-9_\-]{8,}|bearer\s+[a-z0-9_\-\.]{8,}|(?:api_?key|token|secret)\s*[:=]\s*[^\s\r\n]+)").unwrap();
    re.replace_all(raw, "[REDACTED]").into_owned()
}

pub fn package_agent_context(
    project_summary: &str,
    selected_file: Option<&str>,
    raw_diff: &str,
    max_bytes: usize,
) -> AgentContextPackage {
    let safe = redact_secrets(raw_diff);
    let truncated = safe.len() > max_bytes;
    let diff_excerpt = if truncated {
        let mut end = max_bytes;
        while end > 0 && !safe.is_char_boundary(end) {
            end -= 1;
        }
        format!("{}\n...[truncated]", &safe[..end])
    } else {
        safe
    };
    AgentContextPackage {
        project_summary: project_summary.into(),
        selected_file: selected_file.map(String::from),
        diff_excerpt,
        truncated,
    }
}

pub fn validate_cli_binary(binary: &str, whitelist: &[String]) -> Result<()> {
    let b = binary.trim();
    if b.is_empty()
        || b.contains(['&', '|', ';', '`', '$', '\n', '\r', '>', '<'])
        || b.contains("&&")
    {
        return Err(SloganError::Security(format!(
            "unsafe CLI binary rejected: {binary}"
        )));
    }
    if !whitelist.iter().any(|w| w.trim() == b) {
        return Err(SloganError::Security(format!(
            "CLI binary not in explicit user whitelist: {b}"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_context_packager_truncates_and_redacts_secrets() {
        let raw = format!("api_key=sk-1234567890abcdef\n{}", "a".repeat(20000));
        let pkg = package_agent_context("PRJ-1", Some("design.md"), &raw, 1024);
        assert!(pkg.truncated);
        assert!(!pkg.diff_excerpt.contains("sk-1234567890abcdef"));
        assert!(pkg.diff_excerpt.contains("[REDACTED]"));
    }

    #[test]
    fn test_cli_adapter_rejects_unwhitelisted_binary() {
        let wl = vec!["claude".to_string(), "codex".to_string()];
        assert!(validate_cli_binary("claude", &wl).is_ok());
        assert!(validate_cli_binary("powershell", &wl).is_err());
        assert!(validate_cli_binary("claude && whoami", &wl).is_err());
    }
}
