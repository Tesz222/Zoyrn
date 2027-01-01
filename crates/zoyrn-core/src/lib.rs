//! Zoyrn Core — Pure Rust domain engine for R&D & research engineers.

pub mod agent_dock;
pub mod contacts;
pub mod db;
pub mod desk;
pub mod error;
pub mod files;
pub mod fs_ops;
pub mod knowledge;
pub mod lan_messenger;
pub mod lan_scan;
pub mod library;
pub mod mcp;
pub mod paths;
pub mod projects;
pub mod quick_notes;
pub mod relations_ai;
pub mod search;
pub mod shadow_git;
pub mod todos;
pub mod versions;
pub mod watcher;

pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_version_non_empty() {
        assert!(!version().is_empty());
    }
}
