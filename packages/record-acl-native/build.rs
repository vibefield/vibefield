fn main() {
    // Apple's linker otherwise records the absolute Cargo output path as the
    // Mach-O install name, even when Rust source paths have been remapped.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo::rustc-cdylib-link-arg=-Wl,-install_name,@rpath/vf_record_acl.node");
    }
}
