//! Agent core: every rule the agent follows, behind ports. No Tauri, no Cargo features (AGS-01).
#![forbid(unsafe_code)]

pub mod automap_name;
pub mod beat;
pub mod capturer;
pub mod chat_post;
pub mod chat_step;
pub mod check_update;
pub mod config;
pub mod detail;
pub mod device_state;
pub mod elsewhere;
#[cfg(test)]
mod event_probe;
pub mod fakes;
pub mod follow_stream;
pub mod game_search_reader;
pub mod groups;
pub mod hub;
pub mod messages;
pub mod pair;
pub mod party;
pub mod ports;
pub mod post_observation;
pub mod read_frame;
pub mod reading_diagnostics;
#[cfg(test)]
mod reading_pins;
pub mod ready_check;
pub mod remote_config;
#[cfg(test)]
mod resolution_matrix;
pub mod runtime;
pub mod screen_reader;
pub mod secret;
#[cfg(test)]
mod sidecar_reader;
#[cfg(test)]
mod test_interest;
pub mod title_ink;
pub mod view;
pub mod watch_screen;

#[cfg(test)]
mod tests {
    #[test]
    fn core_builds() {
        assert_eq!(env!("CARGO_PKG_NAME"), "d2rmm-agent-core");
    }
}
