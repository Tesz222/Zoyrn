use crate::error::{Result, SloganError};
use std::path::{Component, Path, PathBuf};

/// Normalize a relative path to strict POSIX format ('/' separators) and reject traversal or absolute paths.
pub fn normalize_posix_rel_path(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SloganError::Invalid("relative path cannot be empty".into()));
    }
    if trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return Err(SloganError::PathTraversal(raw.into()));
    }
    // Reject Windows drive prefix like C:\ or C:/ or C:foo
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(SloganError::PathTraversal(raw.into()));
    }

    let unified = trimmed.replace('\\', "/");
    let mut parts: Vec<&str> = Vec::new();
    for seg in unified.split('/') {
        match seg {
            "" | "." => continue,
            ".." => return Err(SloganError::PathTraversal(raw.into())),
            other => {
                if other.contains('\0') {
                    return Err(SloganError::PathTraversal(raw.into()));
                }
                parts.push(other);
            }
        }
    }
    if parts.is_empty() {
        return Err(SloganError::Invalid("relative path resolves to empty".into()));
    }
    Ok(parts.join("/"))
}

/// Resolve a POSIX relative path under a bound root directory and verify it stays strictly within root.
pub fn resolve_under_root(root: &Path, posix_rel: &str) -> Result<PathBuf> {
    let clean = normalize_posix_rel_path(posix_rel)?;
    let canon_root = std::fs::canonicalize(root)?;
    let mut candidate = canon_root.clone();
    for seg in clean.split('/') {
        candidate.push(seg);
    }

    // Check every lexical component has no ParentDir
    for comp in candidate.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(SloganError::PathTraversal(posix_rel.into()));
        }
    }

    // If the target already exists, canonicalize to defeat symlink escapes; otherwise canonicalize deepest existing ancestor.
    if candidate.exists() {
        let canon_target = std::fs::canonicalize(&candidate)?;
        if !canon_target.starts_with(&canon_root) {
            return Err(SloganError::PathTraversal(posix_rel.into()));
        }
        Ok(canon_target)
    } else {
        let mut ancestor = candidate.as_path();
        while let Some(parent) = ancestor.parent() {
            if parent.exists() {
                let canon_parent = std::fs::canonicalize(parent)?;
                if !canon_parent.starts_with(&canon_root) {
                    return Err(SloganError::PathTraversal(posix_rel.into()));
                }
                break;
            }
            ancestor = parent;
        }
        if !candidate.starts_with(&canon_root) {
            return Err(SloganError::PathTraversal(posix_rel.into()));
        }
        Ok(candidate)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_normalize_posix_rel_path_rejects_traversal() {
        assert!(matches!(
            normalize_posix_rel_path("../secret.txt"),
            Err(SloganError::PathTraversal(_))
        ));
        assert!(matches!(
            normalize_posix_rel_path("a/../../etc/passwd"),
            Err(SloganError::PathTraversal(_))
        ));
        assert!(matches!(
            normalize_posix_rel_path(r"C:\Windows\System32"),
            Err(SloganError::PathTraversal(_))
        ));
        assert!(matches!(
            normalize_posix_rel_path("/etc/passwd"),
            Err(SloganError::PathTraversal(_))
        ));
        assert_eq!(
            normalize_posix_rel_path(r".\report\rev_a\summary.md").unwrap(),
            "report/rev_a/summary.md"
        );
    }

    #[test]
    fn test_resolve_under_root_blocks_escape() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("spice");
        std::fs::create_dir_all(&sub).unwrap();
        let f = sub.join("sim.cir");
        std::fs::write(&f, "* test").unwrap();

        let resolved = resolve_under_root(dir.path(), "spice/sim.cir").unwrap();
        assert!(resolved.ends_with(Path::new("spice").join("sim.cir")));

        assert!(matches!(
            resolve_under_root(dir.path(), "../outside.txt"),
            Err(SloganError::PathTraversal(_))
        ));
    }
}
