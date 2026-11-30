//! Names of the scratch directories the tests of this crate create under the temporary directory.
//!
//! `cargo nextest` runs every test in a process of its own, so a counter inside the process is 0 in all of them, and the
//! Windows clock ticks every 100 ns: two processes that start together get the same time and the same counter. A name
//! made of those two collides, and one test reads the file of another. The process id is what tells the processes apart.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

/// `<prefix>-<pid>-<nanos>-<number>`: the process, the instant and the order inside the process.
pub(crate) fn scratch_name(prefix: &str, process: u32, nanos: u128, number: u32) -> String {
    format!("{prefix}-{process}-{nanos}-{number}")
}

/// A directory path under the temporary directory that no other test, in this process or another, uses.
pub(crate) fn scratch_directory(prefix: &str) -> PathBuf {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let number = NEXT.fetch_add(1, Ordering::SeqCst);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos());
    std::env::temp_dir().join(scratch_name(prefix, std::process::id(), nanos, number))
}

#[cfg(test)]
mod tests {
    use super::{scratch_directory, scratch_name};

    #[test]
    fn two_processes_that_start_together_do_not_share_a_directory() {
        // The same clock reading and the same counter, as two nextest processes get on Windows: only the pid differs.
        let first = scratch_name("d2rmm-config", 4_120, 1_796_000_000_000_000_000, 0);
        let second = scratch_name("d2rmm-config", 7_788, 1_796_000_000_000_000_000, 0);
        assert_ne!(first, second);
        assert!(first.contains("-4120-") && second.contains("-7788-"));
    }

    #[test]
    fn the_same_process_gets_a_new_directory_each_time() {
        let first = scratch_directory("d2rmm-test");
        let second = scratch_directory("d2rmm-test");
        assert_ne!(first, second);
        assert!(first.starts_with(std::env::temp_dir()));
        assert!(
            first
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.contains(&format!("-{}-", std::process::id())))
        );
    }
}
