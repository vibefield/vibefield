//! Synchronous Node-API helpers for vault storage and Windows signed records.
mod node;
mod vault;

#[cfg(windows)]
mod acl;
#[cfg(windows)]
mod private;
