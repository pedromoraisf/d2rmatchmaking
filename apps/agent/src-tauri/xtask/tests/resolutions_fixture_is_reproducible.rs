//! The committed resolution fixtures are what `draw-fixture resolutions` renders, byte for byte (ARR-06), and the matrix is the
//! one the spec names: two screens, the eight menu sizes, the full client and the client under a title bar, two languages.

use std::fs;

use xtask::resolutions_fixture::{
    MENU_SIZES, TITLE_BAR, render_resolution_png, resolution_fixture_dir, resolution_fixtures,
    resolution_sidecar, sidecar_text,
};

#[test]
fn the_matrix_is_64_fixtures_at_the_eight_menu_sizes() {
    let all = resolution_fixtures();
    assert_eq!(all.len(), 64);
    assert_eq!(
        MENU_SIZES,
        [
            (1280, 720),
            (1280, 800),
            (1366, 768),
            (1440, 900),
            (1600, 900),
            (1760, 990),
            (1680, 1050),
            (1920, 1080),
        ]
    );
    let mut stems: Vec<String> = all.iter().map(|fixture| fixture.stem()).collect();
    stems.sort();
    stems.dedup();
    assert_eq!(stems.len(), 64, "every stem is its own file");
    assert!(stems.contains(&"select-1440x900-window-pt-br".to_string()));
}

#[test]
fn a_window_client_is_a_title_bar_shorter_than_the_full_one() {
    for fixture in resolution_fixtures() {
        let (width, height) = fixture.frame();
        assert_eq!(width, fixture.menu.0);
        let expected = if fixture.client == "window" {
            fixture.menu.1 - TITLE_BAR
        } else {
            fixture.menu.1
        };
        assert_eq!(height, expected, "{}", fixture.stem());
    }
}

#[test]
fn a_1920_wide_sidecar_names_no_width_and_every_other_names_its_own() {
    for fixture in resolution_fixtures() {
        let sidecar = resolution_sidecar(&fixture).expect("a sidecar");
        let width = fixture.menu.0;
        if width == 1920 {
            assert!(sidecar.get("width").is_none(), "{}", fixture.stem());
        } else {
            assert_eq!(sidecar["width"], width, "{}", fixture.stem());
        }
        assert_eq!(sidecar["height"], fixture.frame().1, "{}", fixture.stem());
    }
}

#[test]
fn the_committed_fixtures_are_what_draw_fixture_resolutions_renders() {
    let dir = resolution_fixture_dir();
    for fixture in resolution_fixtures() {
        let stem = fixture.stem();
        let sidecar = resolution_sidecar(&fixture).expect("a sidecar");
        let committed_png = fs::read(dir.join(format!("{stem}.png"))).unwrap_or_else(|_| {
            panic!("{stem}.png is committed; draw-fixture resolutions writes it")
        });
        assert!(
            committed_png == render_resolution_png(&sidecar).expect("renders"),
            "{stem}.png is not what draw-fixture resolutions renders"
        );
        let committed_json = fs::read_to_string(dir.join(format!("{stem}.png.json")))
            .unwrap_or_else(|_| panic!("{stem}.png.json is committed"));
        assert_eq!(
            committed_json,
            sidecar_text(&sidecar).expect("text"),
            "{stem}.png.json"
        );
    }
}

#[test]
fn the_folder_holds_the_64_pictures_and_their_sidecars_and_nothing_else() {
    let mut files: Vec<String> = fs::read_dir(resolution_fixture_dir())
        .expect("the folder")
        .map(|entry| {
            entry
                .expect("an entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    files.sort();
    let mut expected: Vec<String> = resolution_fixtures()
        .iter()
        .flat_map(|fixture| {
            [
                format!("{}.png", fixture.stem()),
                format!("{}.png.json", fixture.stem()),
            ]
        })
        .collect();
    expected.sort();
    assert_eq!(files, expected);
}

/// The agent drops a frame whose sampled pixels are uniform as a blank capture (`frame_content::summarize`, one pixel in 31). A
/// drawn screen too sparse to be sampled would read as `Unknown` in the headless agent for a reason that has nothing to do with
/// its words (pt-br-select-screen), so every fixture of the matrix must hold enough ink to not be blank.
#[test]
fn no_fixture_of_the_matrix_is_blank_to_the_agent() {
    let mut blank = Vec::new();
    for fixture in resolution_fixtures() {
        let sidecar = resolution_sidecar(&fixture).expect("a sidecar");
        let png = render_resolution_png(&sidecar).expect("renders");
        let mut decoder = png::Decoder::new(std::io::Cursor::new(png))
            .read_info()
            .expect("a PNG");
        let mut pixels = vec![0; decoder.output_buffer_size().expect("a size")];
        decoder.next_frame(&mut pixels).expect("a frame");
        if d2rmm_agent_domain::frame_content::summarize(&pixels).blank {
            blank.push(fixture.stem());
        }
    }
    assert!(blank.is_empty(), "blank to the agent: {blank:?}");
}
