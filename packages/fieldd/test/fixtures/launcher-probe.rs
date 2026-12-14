// A real, deliberately slow Node version probe on Windows.
use std::{env, fs, process, thread, time::Duration};

fn main() {
    let exe = env::current_exe().unwrap();
    let args: Vec<_> = env::args().skip(1).collect();
    assert_eq!(args, ["-p", "process.versions.node"]);
    fs::write(exe.with_file_name("started"), process::id().to_string()).unwrap();
    thread::sleep(Duration::from_secs(10));
}
