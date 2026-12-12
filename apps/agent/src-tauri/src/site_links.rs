//! The places the window can send the player to (AGW-10). The window passes a **name** from a closed list; this module
//! turns it into an address from the build channel's site base and a fixed path, so the window never holds or sends a URL
//! and an unknown name opens nothing.
//!
//! The site is one page at `/` today (and `/code-signing`, `/profile`), so a target opens the home page until the feature
//! that owns the route adds it here: `room-list-screen` (rooms), the ready-check screen (ready check), `room-screens`
//! (room). `profile` owns settings and pair (PRF-01, AGW-10): the profile holds the pairing steps and the account's
//! settings. No terms or help page exists, so both open the home page too.

/// The closed list of targets, in the names the window uses (`apps/agent/src/window/siteTargets.ts`).
const TARGETS: [(&str, &str); 7] = [
    ("pair", "/profile"),
    ("rooms", "/"),
    ("readyCheck", "/"),
    ("room", "/"),
    ("settings", "/profile"),
    ("terms", "/"),
    ("help", "/"),
];

/// The names of every target, for the test that keeps the window's list and this one equal.
pub fn target_names() -> impl Iterator<Item = &'static str> {
    TARGETS.iter().map(|(name, _)| *name)
}

/// The address of a target: the channel's site base and the target's fixed path. `None` for a name that is not in the
/// list. The base is a committed constant (`channels.json`), never text from the window.
pub fn site_url(base: &str, target: &str) -> Option<String> {
    TARGETS
        .iter()
        .find(|(name, _)| *name == target)
        .map(|(_, path)| format!("{}{path}", base.trim_end_matches('/')))
}

/// Opens an address in the system browser. A port, so the command is tested without a browser.
pub trait UrlOpener {
    fn open(&self, url: &str) -> bool;
}

/// The window's "open this place" (AGW-10): opens the target's address, or nothing for an unknown name. Returns whether
/// something was opened. It runs only from the player's click in the window: nothing calls it on its own (rule 5).
pub fn open_site(base: &str, target: &str, opener: &dyn UrlOpener) -> bool {
    match site_url(base, target) {
        Some(url) => opener.open(&url),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::{UrlOpener, open_site, site_url, target_names};
    use crate::channel::Channel;

    const BASE: &str = "https://staging.d2rmatchmaking.pages.dev";

    #[derive(Default)]
    struct Recorder {
        opened: RefCell<Vec<String>>,
    }

    impl UrlOpener for Recorder {
        fn open(&self, url: &str) -> bool {
            self.opened.borrow_mut().push(url.to_string());
            true
        }
    }

    #[test]
    fn every_target_of_the_window_has_an_address_on_the_site_base() {
        let names: Vec<&str> = target_names().collect();
        assert_eq!(
            names,
            [
                "pair",
                "rooms",
                "readyCheck",
                "room",
                "settings",
                "terms",
                "help"
            ]
        );
        for name in names {
            let url = site_url(BASE, name).expect("a known target");
            assert!(url.starts_with(BASE), "{url}");
        }
    }

    #[test]
    fn the_window_names_and_this_table_stay_the_same_list() {
        let source = include_str!("../../src/window/siteTargets.ts");
        let list = source
            .split("SITE_TARGETS = [")
            .nth(1)
            .and_then(|rest| rest.split("] as const").next())
            .expect("the window's list of targets");
        let window_names: Vec<&str> = list
            .split(',')
            .map(|name| name.trim().trim_matches('\''))
            .filter(|name| !name.is_empty())
            .collect();
        assert_eq!(window_names, target_names().collect::<Vec<_>>());
    }

    #[test]
    fn a_base_with_a_trailing_slash_gives_one_slash() {
        assert_eq!(
            site_url("https://d2rmatchmaking.pages.dev/", "rooms").as_deref(),
            Some("https://d2rmatchmaking.pages.dev/")
        );
    }

    #[test]
    fn each_channel_opens_its_own_site() {
        for channel in Channel::ALL {
            let base = channel.config().site_base;
            assert_eq!(site_url(&base, "pair"), Some(format!("{base}/profile")));
        }
    }

    #[test]
    fn settings_and_pair_open_the_profile_and_the_rest_the_home_page() {
        for name in target_names() {
            let expected = match name {
                "settings" | "pair" => format!("{BASE}/profile"),
                _ => format!("{BASE}/"),
            };
            assert_eq!(site_url(BASE, name), Some(expected), "{name}");
        }
    }

    #[test]
    fn an_unknown_name_opens_nothing() {
        let recorder = Recorder::default();
        for name in [
            "",
            "Pair",
            "pair ",
            "https://evil.example/",
            "//evil.example",
            "javascript:alert(1)",
            "../x",
            "rooms/../../x",
            "pair\n",
        ] {
            assert_eq!(site_url(BASE, name), None, "{name:?}");
            assert!(!open_site(BASE, name, &recorder), "{name:?}");
        }
        assert!(recorder.opened.borrow().is_empty());
    }

    #[test]
    fn a_known_name_opens_exactly_its_address_once() {
        let recorder = Recorder::default();
        assert!(open_site(BASE, "readyCheck", &recorder));
        assert_eq!(*recorder.opened.borrow(), [format!("{BASE}/")]);
    }
}
