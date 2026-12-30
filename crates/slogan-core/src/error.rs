use thiserror::Error;

#[derive(Debug, Error)]
pub enum SloganError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("path traversal rejected: {0}")]
    PathTraversal(String),
    #[error("security violation: {0}")]
    Security(String),
    #[error("git error: {0}")]
    Git(String),
    #[error("unimplemented: {0}")]
    Unimplemented(&'static str),
}

pub type Result<T> = std::result::Result<T, SloganError>;
