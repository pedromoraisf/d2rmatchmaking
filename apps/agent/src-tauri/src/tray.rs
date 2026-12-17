//! The tray icon and its menu (AGW-11). The agent keeps running when its window is closed (presence and the accept hotkey
//! depend on it), so closing the window hides it to the tray, and the tray holds the three things a player needs then:
//! open the window, open the agent's local options (AGW-12) and quit.
//!
//! The menu's items and their order are the pure `menu_model`; the texts come from the window's locale files (the window
//! sends them once, `set_tray_menu`), so no string is written here (rule 9). The tray is built from the window's text and
//! shows nothing it did not get: a label is cleaned and capped before it is used.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};

/// The label of the one window declared in tauri.conf.json.
const MAIN_WINDOW: &str = "main";
/// The one tray icon of the agent.
const TRAY_ID: &str = "agent-tray";
/// The event that tells the window to show its options screen (AGW-12).
pub const SHOW_OPTIONS_EVENT: &str = "show-options";
/// The longest label the tray shows, in characters.
const MAX_LABEL: usize = 40;

/// What a menu item does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    OpenWindow,
    Options,
    Quit,
}

impl TrayAction {
    /// The id the menu item carries.
    pub fn id(self) -> &'static str {
        match self {
            TrayAction::OpenWindow => "open-window",
            TrayAction::Options => "options",
            TrayAction::Quit => "quit",
        }
    }

    /// The action of a menu item id; any other id does nothing.
    pub fn of_id(id: &str) -> Option<TrayAction> {
        [
            TrayAction::OpenWindow,
            TrayAction::Options,
            TrayAction::Quit,
        ]
        .into_iter()
        .find(|action| action.id() == id)
    }
}

/// The three texts of the menu, as the window translated them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayLabels {
    pub open_window: String,
    pub options: String,
    pub quit: String,
}

/// The Unicode format characters (category Cf) that can reorder or hide text in a menu: the bidirectional marks and
/// overrides, the zero-width characters and joiners, the invisible operators, the soft hyphen, the byte-order mark and the
/// tag characters. Letters with accents, digits, spaces and the ellipsis are none of them.
fn is_format(character: char) -> bool {
    matches!(
        character,
        '\u{00AD}'
            | '\u{0600}'..='\u{0605}'
            | '\u{061C}'
            | '\u{06DD}'
            | '\u{070F}'
            | '\u{180E}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{206F}'
            | '\u{FEFF}'
            | '\u{FFF9}'..='\u{FFFB}'
            | '\u{E0001}'
            | '\u{E0020}'..='\u{E007F}'
    )
}

/// A label as the tray shows it: control and format characters dropped (a bidi override cannot reorder the menu), the `&`
/// dropped (Windows reads it as a mnemonic marker), trimmed, capped. `None` when nothing is left.
pub fn clean_label(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .filter(|character| !character.is_control() && !is_format(*character) && *character != '&')
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.chars().take(MAX_LABEL).collect())
    }
}

impl TrayLabels {
    /// The labels of the window's three strings, or `None` when one is empty after cleaning (no tray without a name).
    pub fn new(open_window: &str, options: &str, quit: &str) -> Option<TrayLabels> {
        Some(TrayLabels {
            open_window: clean_label(open_window)?,
            options: clean_label(options)?,
            quit: clean_label(quit)?,
        })
    }
}

/// One entry of the menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MenuEntry {
    Item { action: TrayAction, label: String },
    Separator,
}

/// The menu: "Open window", "Agent options…", a separator and "Quit", in this order.
pub fn menu_model(labels: &TrayLabels) -> Vec<MenuEntry> {
    vec![
        MenuEntry::Item {
            action: TrayAction::OpenWindow,
            label: labels.open_window.clone(),
        },
        MenuEntry::Item {
            action: TrayAction::Options,
            label: labels.options.clone(),
        },
        MenuEntry::Separator,
        MenuEntry::Item {
            action: TrayAction::Quit,
            label: labels.quit.clone(),
        },
    ]
}

/// Shows and focuses the main window.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Runs one menu action. Quit ends the agent; the other two show the window.
fn run(app: &AppHandle, action: TrayAction) {
    match action {
        TrayAction::OpenWindow => show_main(app),
        TrayAction::Options => {
            show_main(app);
            let _ = app.emit(SHOW_OPTIONS_EVENT, ());
        }
        TrayAction::Quit => app.exit(0),
    }
}

/// Builds the tray once, with the window's labels. A second call changes nothing (the language is fixed per run).
pub fn ensure_tray(app: &AppHandle, labels: &TrayLabels) -> tauri::Result<()> {
    if app.tray_by_id(TRAY_ID).is_some() {
        return Ok(());
    }
    let menu = Menu::new(app)?;
    for entry in menu_model(labels) {
        match entry {
            MenuEntry::Item { action, label } => {
                menu.append(&MenuItem::with_id(
                    app,
                    action.id(),
                    label,
                    true,
                    None::<&str>,
                )?)?;
            }
            MenuEntry::Separator => menu.append(&PredefinedMenuItem::separator(app)?)?,
        }
    }
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if let Some(action) = TrayAction::of_id(event.id().as_ref()) {
                run(app, action);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    // The tooltip tells the three installers apart: the channel's product name (`channels.json`).
    if let Some(name) = app.config().product_name.as_deref() {
        builder = builder.tooltip(name);
    }
    builder.build(app)?;
    Ok(())
}

/// Closing the window hides it to the tray: the agent keeps running (AGW-11).
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
    }
}

#[cfg(test)]
mod tests {
    use super::{MenuEntry, TrayAction, TrayLabels, clean_label, menu_model};

    fn labels() -> TrayLabels {
        TrayLabels::new("Open window", "Agent options…", "Quit").expect("labels")
    }

    #[test]
    fn the_menu_is_open_options_a_separator_and_quit_in_this_order() {
        let model = menu_model(&labels());
        let shape: Vec<String> = model
            .iter()
            .map(|entry| match entry {
                MenuEntry::Item { action, label } => format!("{}:{label}", action.id()),
                MenuEntry::Separator => "-".to_string(),
            })
            .collect();
        assert_eq!(
            shape,
            [
                "open-window:Open window",
                "options:Agent options…",
                "-",
                "quit:Quit"
            ]
        );
    }

    #[test]
    fn an_id_maps_to_its_action_and_any_other_id_to_nothing() {
        for action in [
            TrayAction::OpenWindow,
            TrayAction::Options,
            TrayAction::Quit,
        ] {
            assert_eq!(TrayAction::of_id(action.id()), Some(action));
        }
        for id in ["", "Quit", "quit ", "open", "exit", "shell:calc"] {
            assert_eq!(TrayAction::of_id(id), None, "{id:?}");
        }
    }

    #[test]
    fn a_label_is_trimmed_stripped_of_control_characters_and_capped() {
        assert_eq!(clean_label("  Sair \n").as_deref(), Some("Sair"));
        assert_eq!(clean_label("A\u{0}B\u{7}C").as_deref(), Some("ABC"));
        assert_eq!(
            clean_label(&"x".repeat(100)).map(|l| l.chars().count()),
            Some(40)
        );
        assert_eq!(
            clean_label(&"é".repeat(41)).map(|l| l.chars().count()),
            Some(40)
        );
        assert_eq!(
            clean_label(&"y".repeat(40)).map(|l| l.chars().count()),
            Some(40)
        );
    }

    #[test]
    fn a_bidi_override_cannot_reorder_the_label() {
        // U+202E (right-to-left override) and the isolates and marks around it are dropped.
        assert_eq!(
            clean_label("Quit\u{202E}txet\u{202C}").as_deref(),
            Some("Quittxet")
        );
        assert_eq!(
            clean_label("\u{2066}Open\u{2069}\u{200E}\u{200F}\u{061C} window").as_deref(),
            Some("Open window")
        );
    }

    #[test]
    fn zero_width_and_invisible_characters_are_dropped() {
        assert_eq!(
            clean_label("Q\u{200D}u\u{200B}i\u{2060}t\u{FEFF}\u{00AD}").as_deref(),
            Some("Quit")
        );
        assert_eq!(clean_label("\u{200D}\u{200B}\u{FEFF}"), None);
    }

    #[test]
    fn an_ampersand_cannot_make_a_menu_mnemonic() {
        assert_eq!(clean_label("&Quit").as_deref(), Some("Quit"));
        assert_eq!(clean_label("Open && close").as_deref(), Some("Open  close"));
        assert_eq!(clean_label("&"), None);
    }

    #[test]
    fn the_real_english_and_pt_br_labels_are_unchanged() {
        for label in [
            "Open window",
            "Agent options…",
            "Quit",
            "Abrir janela",
            "Opções do agente…",
            "Sair",
        ] {
            assert_eq!(clean_label(label).as_deref(), Some(label), "{label}");
        }
    }

    #[test]
    fn no_tray_without_all_three_names() {
        assert_eq!(TrayLabels::new("", "b", "c"), None);
        assert_eq!(TrayLabels::new("a", " \n", "c"), None);
        assert_eq!(TrayLabels::new("a", "b", "\u{0}"), None);
        assert!(TrayLabels::new("a", "b", "c").is_some());
    }
}
