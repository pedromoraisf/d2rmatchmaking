//! The maintainer's standalone Windows OCR check: `ocr-check.exe <folder>` (apps/agent/README.md, "The Party panel check").
//! It reads the five screenshots named in the README in the folder, with the production reader (`WindowsOcr`) and the shared
//! check (`d2rmm_agent::ocr_check`), prints PASS or FAIL per file with why (no character or game name unless `--show-reads`), and exits non-zero when a file
//! fails, is missing, or the en-US Windows OCR language is not installed. An example, never shipped in the installer.
//! `ocr-check --variations <folder>` measures the robustness of the reading instead (`d2rmm_agent::ocr_variations`).
//! Windows only: the engine is the Windows OCR engine.
//!
//! SPIKE (never merged): `--reader windows|embedded` (default `windows`, unchanged), `--models <dir>` and `--embedded-scale <n>`
//! (default 2) pick the embedded PP-OCRv5 reader of the `embedded-ocr` feature for the plain check and for `--variations`; it
//! also runs on other systems than Windows.
//! `ocr-check --raw-lines --models <dir> [--json <file>] [--summary <file.md>] <folder>` is the raw-line measure
//! (`d2rmm_agent::ocr_raw_lines`): counts per reader configuration, no text.

fn main() -> std::process::ExitCode {
    use std::process::ExitCode;

    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let spike = match Spike::extract(&mut args) {
        Ok(spike) => spike,
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::from(2);
        }
    };
    if let Some(at) = args.iter().position(|arg| arg == "--raw-lines") {
        args.remove(at);
        return raw_lines_main(&args, &spike);
    }
    if spike.reader == "embedded" {
        return embedded_main(&args, &spike);
    }
    windows_main(args)
}

/// The spike's options, taken out of the arguments before the original ones are read.
struct Spike {
    /// `windows` (the default) or `embedded`.
    reader: String,
    models: Option<String>,
    embedded_scale: u32,
}

impl Spike {
    fn extract(args: &mut Vec<String>) -> Result<Self, String> {
        let mut take = |flag: &str| -> Result<Option<String>, String> {
            let Some(at) = args.iter().position(|arg| arg == flag) else {
                return Ok(None);
            };
            if at + 1 >= args.len() {
                return Err(format!("{flag} needs a value"));
            }
            let value = args.remove(at + 1);
            args.remove(at);
            Ok(Some(value))
        };
        let reader = take("--reader")?.unwrap_or_else(|| "windows".to_string());
        if reader != "windows" && reader != "embedded" {
            return Err(format!("--reader {reader:?} is not windows or embedded"));
        }
        let models = take("--models")?;
        let embedded_scale = match take("--embedded-scale")? {
            Some(value) => value
                .parse::<u32>()
                .ok()
                .filter(|scale| *scale >= 1)
                .ok_or_else(|| format!("--embedded-scale {value:?} is not a number from 1"))?,
            None => 2,
        };
        Ok(Spike {
            reader,
            models,
            embedded_scale,
        })
    }
}

#[cfg(feature = "embedded-ocr")]
fn embedded_reader(
    spike: &Spike,
) -> Result<
    std::sync::Arc<dyn d2rmm_agent_core::ports::TextReader + Send + Sync>,
    std::process::ExitCode,
> {
    use d2rmm_agent::adapters::embedded_ocr::EmbeddedOcr;

    let Some(models) = &spike.models else {
        eprintln!("--reader embedded needs --models <dir> with the three model files");
        return Err(std::process::ExitCode::from(2));
    };
    match EmbeddedOcr::from_dir(std::path::Path::new(models), spike.embedded_scale) {
        Ok(reader) => Ok(std::sync::Arc::new(reader)),
        Err(_) => {
            eprintln!("The embedded OCR models could not be loaded from the --models folder.");
            Err(std::process::ExitCode::from(1))
        }
    }
}

/// The plain check or `--variations` with the embedded reader.
#[cfg(feature = "embedded-ocr")]
fn embedded_main(args: &[String], spike: &Spike) -> std::process::ExitCode {
    use std::path::Path;
    use std::process::ExitCode;

    use d2rmm_agent::ocr_check::{check_folder, folder_screenshots};

    let reader = match embedded_reader(spike) {
        Ok(reader) => reader,
        Err(code) => return code,
    };
    if args.iter().any(|arg| arg == "--variations") {
        return variations_with(args, reader);
    }
    let show_reads = args.iter().any(|arg| arg == "--show-reads");
    let rest: Vec<&String> = args.iter().filter(|arg| *arg != "--show-reads").collect();
    let [folder] = rest.as_slice() else {
        eprintln!(
            "usage: ocr-check --reader embedded --models <dir> [--embedded-scale <n>] [--show-reads] <folder>"
        );
        return ExitCode::from(2);
    };
    // No comparison readers: the embedded run reads with the one reader.
    match check_folder(Path::new(folder), reader, Vec::new(), show_reads) {
        Ok(()) => {
            println!(
                "All {} files PASS.",
                folder_screenshots(Path::new(folder)).len()
            );
            ExitCode::SUCCESS
        }
        Err(failed) => {
            println!(
                "{} of {} files FAIL.",
                failed.len(),
                folder_screenshots(Path::new(folder)).len()
            );
            ExitCode::from(1)
        }
    }
}

/// `--raw-lines`: every Windows variant (on Windows) and the embedded reader at scales 1, 2 and 3 read the production search area
/// of every expected field; counts only.
#[cfg(feature = "embedded-ocr")]
fn raw_lines_main(args: &[String], spike: &Spike) -> std::process::ExitCode {
    use std::path::Path;
    use std::process::ExitCode;
    use std::sync::Arc;

    use d2rmm_agent::adapters::embedded_ocr::{
        DETECTOR_FILE, DICTIONARY_FILE, EmbeddedOcr, RECOGNIZER_FILE,
    };
    use d2rmm_agent::ocr_raw_lines::{Config, markdown, model_sizes, run_folder, to_json};

    let mut rest: Vec<String> = args.to_vec();
    let mut take = |flag: &str| -> Option<String> {
        let at = rest.iter().position(|arg| arg == flag)?;
        (at + 1 < rest.len()).then(|| {
            let value = rest.remove(at + 1);
            rest.remove(at);
            value
        })
    };
    let json = take("--json");
    let summary = take("--summary");
    let (Some(models), [folder]) = (&spike.models, rest.as_slice()) else {
        eprintln!(
            "usage: ocr-check --raw-lines --models <dir> [--json <file>] [--summary <file.md>] <folder>"
        );
        return ExitCode::from(2);
    };
    let mut configs: Vec<Config> = Vec::new();
    #[cfg(windows)]
    {
        use d2rmm_agent::adapters::ocr_pixels::{Upscale, variant_plan};
        use d2rmm_agent::adapters::windows_ocr::WindowsOcr;

        for (scale, filter) in variant_plan() {
            let word = match filter {
                Upscale::Nearest => "nearest",
                Upscale::Bilinear => "bilinear",
            };
            match WindowsOcr::with_upscale(scale, filter) {
                Ok(reader) => configs.push(Config {
                    name: format!("windows-{scale}x-{word}"),
                    reader: Arc::new(reader),
                    windows: true,
                }),
                Err(_) => eprintln!("windows-{scale}x-{word}: the engine is not available"),
            }
        }
    }
    for scale in [1u32, 2, 3] {
        match EmbeddedOcr::from_dir(Path::new(models), scale) {
            Ok(reader) => configs.push(Config {
                name: format!("embedded-{scale}x"),
                reader: Arc::new(reader),
                windows: false,
            }),
            Err(_) => {
                eprintln!("The embedded OCR models could not be loaded from the --models folder.");
                return ExitCode::from(1);
            }
        }
    }
    let report = match run_folder(Path::new(folder), &configs, &mut |line| println!("{line}")) {
        Ok(report) => report,
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::from(1);
        }
    };
    let sizes = model_sizes(
        Path::new(models),
        &[DETECTOR_FILE, RECOGNIZER_FILE, DICTIONARY_FILE],
    );
    let text = markdown(&report, &sizes);
    println!("{text}");
    if let Some(file) = summary
        && let Err(error) = std::fs::write(&file, &text)
    {
        eprintln!("{file}: {error}");
        return ExitCode::from(1);
    }
    if let Some(file) = json
        && let Err(error) = std::fs::write(&file, to_json(&report, &sizes).to_string())
    {
        eprintln!("{file}: {error}");
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}

#[cfg(not(feature = "embedded-ocr"))]
fn raw_lines_main(_args: &[String], _spike: &Spike) -> std::process::ExitCode {
    eprintln!("This build has no embedded reader: build with --features embedded-ocr.");
    std::process::ExitCode::from(2)
}

#[cfg(not(feature = "embedded-ocr"))]
fn embedded_main(_args: &[String], spike: &Spike) -> std::process::ExitCode {
    let _ = (&spike.models, spike.embedded_scale);
    eprintln!("This build has no embedded reader: build with --features embedded-ocr.");
    std::process::ExitCode::from(2)
}

#[cfg(windows)]
fn windows_main(mut args: Vec<String>) -> std::process::ExitCode {
    use std::path::Path;
    use std::process::ExitCode;
    use std::sync::Arc;

    use d2rmm_agent::adapters::windows_ocr::{WindowsOcr, comparison_readers};
    use d2rmm_agent::ocr_check::{check_folder, folder_screenshots};

    if args.iter().any(|arg| arg == "--variations") {
        return variations(&args);
    }
    // `--show-reads` prints the character names and the game name the engine read: local runs only, the CI log is public.
    let show_reads = args.iter().any(|arg| arg == "--show-reads");
    args.retain(|arg| arg != "--show-reads");
    let [folder] = args.as_slice() else {
        eprintln!(
            "usage: ocr-check [--show-reads] <folder>   (the folder holds the five maintainer-*.png screenshots)"
        );
        return ExitCode::from(2);
    };
    let reader = match WindowsOcr::new() {
        Ok(reader) => reader,
        Err(_) => {
            eprintln!(
                "The en-US Windows OCR language is not installed on this PC, so no screenshot can be read.\n\
                 Install it: Settings > Time & language > Language & region > Add a language > English (United States),\n\
                 then add its optical character recognition feature (Language options). Then run ocr-check again."
            );
            return ExitCode::from(1);
        }
    };
    match check_folder(
        Path::new(folder),
        Arc::new(reader),
        comparison_readers(),
        show_reads,
    ) {
        Ok(()) => {
            println!(
                "All {} files PASS.",
                folder_screenshots(Path::new(folder)).len()
            );
            ExitCode::SUCCESS
        }
        Err(failed) => {
            println!(
                "{} of {} files FAIL.",
                failed.len(),
                folder_screenshots(Path::new(folder)).len()
            );
            ExitCode::from(1)
        }
    }
}

/// `ocr-check --variations [--combos N] [--shard i/n] [--summary <file.md>] [--json <file.json>] <folder>`: reads hundreds of in-memory
/// variations of each screenshot with the production reading and reports, per transform family, how many read correctly, were
/// refused and read wrong. It measures: the exit code is 0 whatever the counts. Nothing is written but the two report files
/// (counts and variant ids, no text read); no variation image is kept.
#[cfg(windows)]
fn variations(args: &[String]) -> std::process::ExitCode {
    use std::process::ExitCode;
    use std::sync::Arc;

    use d2rmm_agent::adapters::windows_ocr::WindowsOcr;

    // Parsed first, as before: a usage error exits 2 before the missing language does.
    if let Err(code) = variations_options(args) {
        return code;
    }
    let reader = match WindowsOcr::new() {
        Ok(reader) => reader,
        Err(_) => {
            eprintln!(
                "The en-US Windows OCR language is not installed on this PC, so no screenshot can be read."
            );
            return ExitCode::from(1);
        }
    };
    variations_with(args, Arc::new(reader))
}

/// The options of `--variations`, or the exit code of its usage error.
#[cfg(any(windows, feature = "embedded-ocr"))]
fn variations_options(
    args: &[String],
) -> Result<d2rmm_agent::ocr_variations::run::Options, std::process::ExitCode> {
    match d2rmm_agent::ocr_variations::run::parse_args(args) {
        Ok(options) => Ok(options),
        Err(error) => {
            eprintln!("{error}");
            eprintln!(
                "usage: ocr-check --variations [--combos N] [--shard i/n] [--summary <file.md>] [--json <file.json>] <folder>"
            );
            Err(std::process::ExitCode::from(2))
        }
    }
}

/// `--variations` with `reader`.
#[cfg(any(windows, feature = "embedded-ocr"))]
fn variations_with(
    args: &[String],
    reader: std::sync::Arc<dyn d2rmm_agent_core::ports::TextReader + Send + Sync>,
) -> std::process::ExitCode {
    use std::path::Path;
    use std::process::ExitCode;

    use d2rmm_agent::ocr_variations::run::{run_folder, write_outputs};

    let options = match variations_options(args) {
        Ok(options) => options,
        Err(code) => return code,
    };
    let report = match run_folder(
        Path::new(&options.folder),
        reader,
        options.combos,
        options.shard,
        &mut |line| println!("{line}"),
    ) {
        Ok(report) => report,
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::from(1);
        }
    };
    let all = report.totals(None);
    println!(
        "Totals: {} variations, {} correct, {} refused, {} wrong.",
        all.total(),
        all.correct,
        all.refused,
        all.wrong
    );
    for line in report.log_lines() {
        println!("{line}");
    }
    if let Err(error) = write_outputs(&report, &options) {
        eprintln!("{error}");
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}

#[cfg(not(windows))]
fn windows_main(_args: Vec<String>) -> std::process::ExitCode {
    eprintln!("The OCR check runs on Windows only: the engine is the Windows OCR engine.");
    std::process::ExitCode::from(1)
}
