// Native Windows equivalent of the test's shell interpreter. Log argument
// shape and variable names only. No interpreter, vendor code or token is read.
use std::{env, fs::OpenOptions, io::Write, path::Path, process};

fn main() {
    let executable = env::current_exe().unwrap();
    let (who, root) = if executable.file_stem().unwrap() == "python3" {
        ("python3", executable.ancestors().nth(2).unwrap())
    } else {
        ("wrapper-python", executable.ancestors().nth(4).unwrap())
    };
    let args: Vec<_> = env::args_os().skip(1).collect();
    let files = args.iter().filter(|arg| Path::new(arg).is_file()).count();
    let lead = match args.first().map(Path::new) {
        Some(script) if script.ends_with("tui-gateway-host.py") && script.is_file() => "gateway",
        _ => "other",
    };
    let log = |name: &str| {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(root.join(name))
            .unwrap()
    };
    let mut names = log(&format!("names-{who}"));
    for (name, _) in env::vars_os() {
        writeln!(names, "{}", name.to_string_lossy()).unwrap();
    }
    writeln!(
        log("runs"),
        "run who={who} argc={} lead={lead} files={files}",
        args.len()
    )
    .unwrap();
    process::exit(1);
}
