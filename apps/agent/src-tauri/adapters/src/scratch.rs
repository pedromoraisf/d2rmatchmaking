//! Names of the scratch directories the tests of this crate create under the temporary directory.
//!
//! `cargo nextest` runs every test in a process of its own, so a counter inside the process is 0 in all of them, and the
//! Windows clock ticks every 100 ns: two processes that start together get the same time and the same counter. A name
//! made of those two collides, and one test reads the file of another. A random identifier drawn once per process is what
//! tells the processes apart (the agent crates may not use `std::process`, so the process id is not available).

use std::path::PathBuf;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU32, Ordering};

use uuid::Uuid;

/// `<prefix>-<unique>-<nanos>-<number>`: the process, the instant and the order inside the process.
pub(crate) fn scratch_name(prefix: &str, unique: &str, nanos: u128, number: u32) -> String {
    format!("{prefix}-{unique}-{nanos}-{number}")
}

/// The identifier of this process, drawn on first use and the same for every directory it names.
fn process_identifier() -> &'static str {
    static UNIQUE: OnceLock<String> = OnceLock::new();
    UNIQUE.get_or_init(|| Uuid::new_v4().simple().to_string())
}

/// A directory path under the temporary directory that no other test, in this process or another, uses.
pub(crate) fn scratch_directory(prefix: &str) -> PathBuf {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let number = NEXT.fetch_add(1, Ordering::SeqCst);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos());
    std::env::temp_dir().join(scratch_name(prefix, process_identifier(), nanos, number))
}

#[cfg(test)]
mod tests {
    use super::{process_identifier, scratch_directory, scratch_name};

    #[test]
    fn two_processes_that_start_together_do_not_share_a_directory() {
        // The same clock reading and the same counter, as two nextest processes get on Windows: only the identifier differs.
        let first = scratch_name("d2rmm-config", "aaaa", 1_796_000_000_000_000_000, 0);
        let second = scratch_name("d2rmm-config", "bbbb", 1_796_000_000_000_000_000, 0);
        assert_ne!(first, second);
        assert!(first.contains("-aaaa-") && second.contains("-bbbb-"));
    }

    #[test]
    fn the_same_process_gets_a_new_directory_each_time_under_its_own_identifier() {
        let first = scratch_directory("d2rmm-test");
        let second = scratch_directory("d2rmm-test");
        assert_ne!(first, second);
        assert!(first.starts_with(std::env::temp_dir()));
        let unique = process_identifier();
        assert_eq!(unique.len(), 32, "a v4 uuid in simple form");
        for directory in [&first, &second] {
            let name = directory
                .file_name()
                .and_then(|name| name.to_str())
                .expect("a name");
            assert!(name.contains(&format!("-{unique}-")), "{name}");
        }
    }
}
