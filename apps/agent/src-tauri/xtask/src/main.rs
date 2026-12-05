//! `cargo run -p xtask -- contracts` regenerates `adapters/src/contracts/generated.rs`;
//! `cargo run -p xtask -- draw-fixture` writes the F0 reference image of the game name (AD-047).

use std::error::Error;
use std::fs;
use std::process::ExitCode;

use xtask::automap_name_fixture::draw_automap_name_fixtures;
use xtask::character_fixture::draw_character_fixtures;
use xtask::chat_fixture::draw_chat_fixtures;
use xtask::fixture::{draw_party_fixtures, fixture_path, render_png};
use xtask::fullscreen_fixture::draw_fullscreen_fixtures;
use xtask::resolutions_fixture::draw_resolution_fixtures;
use xtask::screen_fixture::draw_screen_fixtures;
use xtask::{generate, generate_schema_module, generated_path, schema_dir, schema_module_path};

fn contracts() -> Result<(), Box<dyn Error>> {
    let source = generate(&schema_dir())?;
    let path = generated_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&path, source)?;
    println!("wrote {}", path.display());
    let module = generate_schema_module(&schema_dir())?;
    fs::write(schema_module_path(), module)?;
    println!("wrote {}", schema_module_path().display());
    Ok(())
}

fn draw_fixture() -> Result<(), Box<dyn Error>> {
    let path = fixture_path();
    fs::write(&path, render_png()?)?;
    println!("wrote {}", path.display());
    Ok(())
}

fn draw_party() -> Result<(), Box<dyn Error>> {
    for path in draw_party_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_characters() -> Result<(), Box<dyn Error>> {
    for path in draw_character_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_resolutions() -> Result<(), Box<dyn Error>> {
    for path in draw_resolution_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_fullscreen() -> Result<(), Box<dyn Error>> {
    for path in draw_fullscreen_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_screens() -> Result<(), Box<dyn Error>> {
    for path in draw_screen_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_game_search() -> Result<(), Box<dyn Error>> {
    for path in xtask::game_search_fixture::draw_game_search_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_automap_name() -> Result<(), Box<dyn Error>> {
    for path in draw_automap_name_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn draw_chat() -> Result<(), Box<dyn Error>> {
    for path in draw_chat_fixtures()? {
        println!("wrote {}", path.display());
    }
    Ok(())
}

fn main() -> ExitCode {
    match std::env::args().nth(1).as_deref() {
        Some("contracts") => match contracts() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("xtask contracts: {error}");
                ExitCode::FAILURE
            }
        },
        Some("draw-fixture") => match std::env::args().nth(2).as_deref() {
            None => match draw_fixture() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("party") => match draw_party() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture party: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("characters") => match draw_characters() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture characters: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("fullscreen") => match draw_fullscreen() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture fullscreen: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("resolutions") => match draw_resolutions() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture resolutions: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("screens") => match draw_screens() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture screens: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("game-search") => match draw_game_search() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture game-search: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("automap-name") => match draw_automap_name() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture automap-name: {error}");
                    ExitCode::FAILURE
                }
            },
            Some("chat") => match draw_chat() {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("xtask draw-fixture chat: {error}");
                    ExitCode::FAILURE
                }
            },
            Some(_) => {
                eprintln!(
                    "usage: cargo run -p xtask -- draw-fixture [party | characters | fullscreen | screens | resolutions | game-search | automap-name | chat]"
                );
                ExitCode::from(2)
            }
        },
        _ => {
            eprintln!(
                "usage: cargo run -p xtask -- contracts | draw-fixture [party | characters | fullscreen | screens | resolutions | game-search | automap-name | chat]"
            );
            ExitCode::from(2)
        }
    }
}
