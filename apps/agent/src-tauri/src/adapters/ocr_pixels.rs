//! The pixels Windows OCR reads (AGN-02): a region of an RGBA frame copied as BGRA and scaled up. The engine reads small
//! text poorly at the game's own size; the Party panel's text is about 12 px high, and a smooth enlargement gives its
//! glyphs the pixels the engine needs (T11). The copy is pure, so it is tested on every
//! platform; only `windows_ocr.rs` hands the result to the engine.

use d2rmm_agent_core::ports::Rgba;
use d2rmm_agent_domain::vision::Region;

/// `region` grown by `pad_x` pixels left and right and `pad_y` pixels above and below, clamped to a frame of `width` × `height`.
/// The engine drops text that touches the edge of what it reads (T9: the character labels sit at their boxes' left edges and
/// read empty), so the crop keeps the frame's own background beside the text. Vertical padding is kept at 0 where rows sit
/// close together: a crop that reaches the next row reads its text too (T9, CI round 2). A region that is not inside the
/// frame is returned unchanged.
pub fn padded_region(region: Region, width: u32, height: u32, pad_x: u32, pad_y: u32) -> Region {
    let x0 = region.x.saturating_sub(pad_x);
    let y0 = region.y.saturating_sub(pad_y);
    let x1 = region
        .x
        .saturating_add(region.width)
        .saturating_add(pad_x)
        .min(width);
    let y1 = region
        .y
        .saturating_add(region.height)
        .saturating_add(pad_y)
        .min(height);
    if x1 <= x0 || y1 <= y0 || region.x >= width || region.y >= height {
        return region;
    }
    Region {
        x: x0,
        y: y0,
        width: x1 - x0,
        height: y1 - y0,
    }
}

/// The two source pixels one output pixel blends along one axis, and the weight of the second one out of `2 * scale`.
struct Tap {
    low: usize,
    high: usize,
    weight: u64,
}

/// The source pixels for output pixel `out` of a row of `len` source pixels enlarged `scale` times. Pixel centres are
/// aligned (output centre `out + 1/2` maps to source `(out + 1/2) / scale - 1/2`) and the ends are clamped to the region,
/// so nothing outside the region is read. Integer arithmetic only: the weight is out of `2 * scale`.
fn tap(out: usize, scale: usize, len: usize) -> Tap {
    let numerator = (2 * out + 1) as i64 - scale as i64;
    if numerator <= 0 {
        return Tap {
            low: 0,
            high: 0,
            weight: 0,
        };
    }
    let step = 2 * scale as i64;
    let low = (numerator / step) as usize;
    if low + 1 >= len {
        return Tap {
            low: len - 1,
            high: len - 1,
            weight: 0,
        };
    }
    Tap {
        low,
        high: low + 1,
        weight: (numerator % step) as u64,
    }
}

/// How a region is enlarged before the engine reads it. `Nearest` repeats each pixel and reads the drawn fixtures and the
/// game's hard-edged text (T9); `Bilinear` blends neighbours and is kept for the `ocr-check` comparison (T14).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Upscale {
    Nearest,
    Bilinear,
}

/// The BGRA rows of `region` enlarged `scale` times with `filter`; see `nearest_bgra` and `scaled_bgra`.
pub fn upscaled_bgra(image: &Rgba, region: Region, scale: u32, filter: Upscale) -> Option<Vec<u8>> {
    match filter {
        Upscale::Nearest => nearest_bgra(image, region, scale),
        Upscale::Bilinear => scaled_bgra(image, region, scale),
    }
}

/// The BGRA rows of `region`, each pixel repeated `scale` times in both directions, every pixel opaque. `None` when the
/// scale or the region is empty, the region leaves the frame, or the frame's pixels do not hold exactly its size.
pub fn nearest_bgra(image: &Rgba, region: Region, scale: u32) -> Option<Vec<u8>> {
    if scale == 0 || region.width == 0 || region.height == 0 {
        return None;
    }
    if region.x.checked_add(region.width)? > image.width
        || region.y.checked_add(region.height)? > image.height
    {
        return None;
    }
    let frame_row = (image.width as usize).checked_mul(4)?;
    if image.pixels.len() != frame_row.checked_mul(image.height as usize)? {
        return None;
    }
    let scale = scale as usize;
    let out_width = (region.width as usize).checked_mul(scale)?;
    let out_height = (region.height as usize).checked_mul(scale)?;
    let mut out = Vec::with_capacity(out_width.checked_mul(out_height)?.checked_mul(4)?);
    for out_y in 0..out_height {
        let source_y = region.y as usize + out_y / scale;
        let row = &image.pixels[source_y * frame_row..(source_y + 1) * frame_row];
        for out_x in 0..out_width {
            let source_x = region.x as usize + out_x / scale;
            let pixel = &row[source_x * 4..source_x * 4 + 4];
            out.extend_from_slice(&[pixel[2], pixel[1], pixel[0], u8::MAX]);
        }
    }
    Some(out)
}

/// The BGRA rows of `region`, enlarged `scale` times in both directions with bilinear interpolation, every pixel opaque. `None` when
/// the scale or the region is empty, the region leaves the frame, or the frame's pixels do not hold exactly its size.
pub fn scaled_bgra(image: &Rgba, region: Region, scale: u32) -> Option<Vec<u8>> {
    if scale == 0 || region.width == 0 || region.height == 0 {
        return None;
    }
    if region.x.checked_add(region.width)? > image.width
        || region.y.checked_add(region.height)? > image.height
    {
        return None;
    }
    let frame_row = (image.width as usize).checked_mul(4)?;
    if image.pixels.len() != frame_row.checked_mul(image.height as usize)? {
        return None;
    }
    let scale = scale as usize;
    let out_width = (region.width as usize).checked_mul(scale)?;
    let out_height = (region.height as usize).checked_mul(scale)?;
    let mut out = Vec::with_capacity(out_width.checked_mul(out_height)?.checked_mul(4)?);
    let weight_one = 2 * scale as u64;
    let columns: Vec<Tap> = (0..out_width)
        .map(|x| tap(x, scale, region.width as usize))
        .collect();
    for out_y in 0..out_height {
        let vertical = tap(out_y, scale, region.height as usize);
        let row0 = (region.y as usize + vertical.low) * frame_row;
        let row1 = (region.y as usize + vertical.high) * frame_row;
        for horizontal in &columns {
            let x0 = (region.x as usize + horizontal.low) * 4;
            let x1 = (region.x as usize + horizontal.high) * 4;
            let mut bgr = [0u8; 3];
            // BGRA order from RGBA: channel 2 is blue, 1 green, 0 red.
            for (slot, channel) in bgr.iter_mut().zip([2usize, 1, 0]) {
                let at = |row: usize, x: usize| image.pixels[row + x + channel] as u64;
                let top = at(row0, x0) * (weight_one - horizontal.weight)
                    + at(row0, x1) * horizontal.weight;
                let bottom = at(row1, x0) * (weight_one - horizontal.weight)
                    + at(row1, x1) * horizontal.weight;
                let total = top * (weight_one - vertical.weight) + bottom * vertical.weight;
                let unit = weight_one * weight_one;
                *slot = ((total + unit / 2) / unit) as u8;
            }
            out.extend_from_slice(&[bgr[0], bgr[1], bgr[2], u8::MAX]);
        }
    }
    Some(out)
}

/// The height of the client the reading was tuned on: the game's text reaches the engine at its best at 3x on a frame this
/// tall or taller (ARR-01; the real prints are 1033 to 1080 px high).
const REFERENCE_HEIGHT: u32 = 1033;

/// The factor of the first enlargement, `base_scale(frame_height)` (ARR-01): 3 on a frame of 1033 px or more (today's value, so
/// today's prints read exactly as before), else `ceil(3 * 1033 / height)` up to 6, so text on a smaller frame reaches the
/// engine about as large as it does on the 1080 client. A height of 0 reads as the reference height.
pub fn base_scale(frame_height: u32) -> u32 {
    if frame_height >= REFERENCE_HEIGHT || frame_height == 0 {
        return 3;
    }
    (3 * REFERENCE_HEIGHT).div_ceil(frame_height).min(6)
}

/// How many enlargements the reader asks of one region on a frame of 1033 px or more: `base` (3), 4 and 5, each nearest and
/// bilinear. A shorter frame asks the same six, with the larger first one (see `variant_plan`).
pub const VARIANT_COUNT: usize = 6;

/// The variants the agent read with before the factor followed the frame (3x, 4x and 5x, nearest and bilinear), in order. On a
/// frame of 1033 px or more they are still the whole list.
const LEGACY_VARIANTS: [(u32, Upscale); VARIANT_COUNT] = [
    (3, Upscale::Nearest),
    (3, Upscale::Bilinear),
    (4, Upscale::Nearest),
    (4, Upscale::Bilinear),
    (5, Upscale::Nearest),
    (5, Upscale::Bilinear),
];

/// The enlargements the reader asks of a region of a frame `frame_height` px high, in order (ARR-01).
///
/// A frame of 1033 px or more asks `LEGACY_VARIANTS`, today's list. A shorter frame asks `base_scale` nearest **first**, so the
/// reading that finds lines (`read` and `read_lines` use the first variant alone) sees the letters at the size they have on the
/// 1080 client, and then the legacy variants, without a repeat of the first. The others stay the legacy ones because the
/// `ocr-variations` ratchet measured the alternatives on the real prints resized down (correct / wrong, base 5727 / 45):
/// all of `base`, `base + 1`, `base + 2` in both filters 5706 / 39 (and 21.9 min on one print, over the 20-minute budget),
/// without `base + 2` bilinear 5678 / 38, without `base + 2` 5672 / 33. The family table is in `design.md` (step 1a).
pub fn variant_plan(frame_height: u32) -> Vec<(u32, Upscale)> {
    if frame_height == 0 || frame_height >= REFERENCE_HEIGHT {
        return LEGACY_VARIANTS.to_vec();
    }
    let first = (base_scale(frame_height), Upscale::Nearest);
    std::iter::once(first)
        .chain(
            LEGACY_VARIANTS
                .into_iter()
                .filter(|variant| *variant != first),
        )
        .collect()
}

/// The scale a `width` x `height` crop is read at so that its enlarged bitmap stays within the engine's maximum image
/// dimension `max`: `wanted` when it fits, else the largest whole scale that fits. `None` when even 1x is too large (or
/// the crop or the wanted scale is empty), so the read fails instead of handing the engine a bitmap it refuses.
pub fn fit_scale(width: u32, height: u32, wanted: u32, max: u32) -> Option<u32> {
    let longest = width.max(height);
    if wanted == 0 || longest == 0 {
        return None;
    }
    let fits = max / longest;
    (fits >= 1).then(|| wanted.min(fits))
}

/// The frame region a line of OCR words covers: the union of the words' boxes, which the engine measures in pixels of the
/// image it read (the crop `read`, enlarged `scale` times), mapped back to pixels of the frame. A box is `(x, y, width,
/// height)`. `None` for a line without a usable box or a zero scale.
pub fn frame_region_of_boxes(
    read: Region,
    scale: u32,
    boxes: &[(f32, f32, f32, f32)],
) -> Option<Region> {
    if scale == 0 {
        return None;
    }
    let scale = scale as f32;
    let mut union: Option<(f32, f32, f32, f32)> = None;
    for &(x, y, width, height) in boxes {
        if !(x.is_finite() && y.is_finite() && width.is_finite() && height.is_finite()) {
            continue;
        }
        let (left, top, right, bottom) = (x, y, x + width, y + height);
        union = Some(match union {
            None => (left, top, right, bottom),
            Some((l, t, r, b)) => (l.min(left), t.min(top), r.max(right), b.max(bottom)),
        });
    }
    let (left, top, right, bottom) = union?;
    let x0 = (left / scale).floor().max(0.0) as u32;
    let y0 = (top / scale).floor().max(0.0) as u32;
    let x1 = (right / scale).ceil().max(0.0) as u32;
    let y1 = (bottom / scale).ceil().max(0.0) as u32;
    (x1 > x0 && y1 > y0).then(|| Region {
        x: read.x.saturating_add(x0),
        y: read.y.saturating_add(y0),
        width: x1 - x0,
        height: y1 - y0,
    })
}

#[cfg(test)]
mod tests {
    use d2rmm_agent_core::ports::Rgba;
    use d2rmm_agent_domain::vision::Region;

    use super::{
        Upscale, VARIANT_COUNT, base_scale, fit_scale, frame_region_of_boxes, nearest_bgra,
        scaled_bgra, upscaled_bgra, variant_plan,
    };

    #[test]
    fn the_base_scale_follows_the_frame_height() {
        for (height, want) in [
            (720, 5),
            (768, 5),
            (800, 4),
            (900, 4),
            (990, 4),
            (1032, 4),
            (1033, 3),
            (1045, 3),
            (1050, 3),
            (1056, 3),
            (1080, 3),
            (1440, 3),
            (2160, 3),
        ] {
            assert_eq!(base_scale(height), want, "a frame {height} px high");
        }
        assert_eq!(base_scale(0), 3, "no height reads as the reference");
        assert_eq!(base_scale(100), 6, "the factor stops at 6");
    }

    #[test]
    fn the_variants_of_a_1033_to_1080_frame_are_todays() {
        let today = [
            (3, Upscale::Nearest),
            (3, Upscale::Bilinear),
            (4, Upscale::Nearest),
            (4, Upscale::Bilinear),
            (5, Upscale::Nearest),
            (5, Upscale::Bilinear),
        ];
        for height in [1033, 1045, 1050, 1056, 1080, 1440, 2160] {
            assert_eq!(variant_plan(height), today, "a frame {height} px high");
        }
        assert_eq!(variant_plan(1080).len(), VARIANT_COUNT);
    }

    #[test]
    fn a_frame_under_1033_asks_the_larger_letters_first_and_then_the_legacy_variants() {
        // Factor 5: its nearest first, then the legacy ones without a repeat of it.
        assert_eq!(
            variant_plan(720),
            [
                (5, Upscale::Nearest),
                (3, Upscale::Nearest),
                (3, Upscale::Bilinear),
                (4, Upscale::Nearest),
                (4, Upscale::Bilinear),
                (5, Upscale::Bilinear),
            ]
        );
        // Factor 4: its nearest first, in the legacy list's place.
        assert_eq!(
            variant_plan(900),
            [
                (4, Upscale::Nearest),
                (3, Upscale::Nearest),
                (3, Upscale::Bilinear),
                (4, Upscale::Bilinear),
                (5, Upscale::Nearest),
                (5, Upscale::Bilinear),
            ]
        );
        for height in [720, 768, 800, 864, 900, 990, 1032] {
            let plan = variant_plan(height);
            assert_eq!(plan.len(), VARIANT_COUNT, "{height}");
            assert_eq!(plan[0], (base_scale(height), Upscale::Nearest), "{height}");
            let mut sorted = plan.clone();
            sorted.sort_by_key(|(scale, filter)| (*scale, *filter == Upscale::Bilinear));
            sorted.dedup();
            assert_eq!(sorted.len(), plan.len(), "{height}: no variant twice");
        }
    }

    #[test]
    fn a_frame_so_small_that_its_factor_is_not_a_legacy_one_asks_one_more() {
        let plan = variant_plan(500);
        assert_eq!(plan[0], (6, Upscale::Nearest));
        assert_eq!(plan.len(), VARIANT_COUNT + 1);
    }

    /// The pixels the engine reads for a region at a menu height, relative to the same region at 1080 (3x, 4x, 5x, both
    /// filters). The plan is the legacy set, so a small frame never costs more than the same region at 1080 (and, being smaller,
    /// less): the cost that took `ocr-variations` over its budget when every factor rose.
    #[test]
    fn a_small_frame_never_costs_the_engine_more_than_a_1080_frame() {
        let cost = |height: u32| {
            let side = f64::from(height) / 1080.0;
            variant_plan(height)
                .iter()
                .map(|(scale, _)| side * side * f64::from(*scale).powi(2))
                .sum::<f64>()
        };
        let at_1080 = cost(1080);
        for height in [720, 768, 800, 864, 900, 990, 1032] {
            assert!(
                cost(height) <= at_1080,
                "{height}: {:.2} of the 1080 cost",
                cost(height) / at_1080
            );
        }
    }

    /// The enlarged size of a region at a menu height stays near the same region's at 1080 (the engine's time per look stays
    /// near today's, NFR-02). A region is `1080`'s size times `height / 1080`; the enlarged side is that times the factor.
    #[test]
    fn the_enlarged_region_stays_near_the_size_it_has_at_1080() {
        let enlarged = |height: u32| f64::from(height) * f64::from(base_scale(height));
        let at_1080 = enlarged(1080);
        for height in [720, 768, 800, 900, 990, 1050, 1080] {
            let ratio = enlarged(height) / at_1080;
            assert!(
                (0.75..=1.25).contains(&ratio),
                "a region at {height} px is enlarged to {ratio:.2} of its size at 1080"
            );
        }
    }

    #[test]
    fn the_scale_is_lowered_to_the_largest_whole_one_that_fits_the_engine() {
        // 10 000 px is the engine's usual maximum.
        assert_eq!(fit_scale(1000, 200, 5, 10_000), Some(5), "fits as wanted");
        assert_eq!(
            fit_scale(2000, 200, 5, 10_000),
            Some(5),
            "exactly at the limit"
        );
        assert_eq!(fit_scale(2001, 200, 5, 10_000), Some(4), "one pixel over");
        assert_eq!(
            fit_scale(300, 3500, 3, 10_000),
            Some(2),
            "the height decides"
        );
        assert_eq!(fit_scale(10_000, 10, 3, 10_000), Some(1), "1x is the floor");
        assert_eq!(
            fit_scale(10_001, 10, 3, 10_000),
            None,
            "even 1x is too large"
        );
        assert_eq!(fit_scale(0, 0, 3, 10_000), None, "an empty crop");
        assert_eq!(fit_scale(10, 10, 0, 10_000), None, "an empty scale");
        assert_eq!(fit_scale(10, 10, 3, 0), None, "no room at all");
    }

    #[test]
    fn a_line_maps_back_to_the_frame_as_the_union_of_its_words() {
        let read = Region {
            x: 1544,
            y: 100,
            width: 300,
            height: 40,
        };
        // Two words in a 3x image: x 48..96 and 120..210, y 30..60.
        let region = frame_region_of_boxes(
            read,
            3,
            &[(48.0, 30.0, 48.0, 30.0), (120.0, 33.0, 90.0, 27.0)],
        );
        assert_eq!(
            region,
            Some(Region {
                x: 1544 + 16,
                y: 100 + 10,
                width: 70 - 16,
                height: 20 - 10
            })
        );
    }

    #[test]
    fn a_line_without_a_box_or_a_zero_scale_has_no_region() {
        let read = Region {
            x: 0,
            y: 0,
            width: 10,
            height: 10,
        };
        assert_eq!(frame_region_of_boxes(read, 3, &[]), None);
        assert_eq!(
            frame_region_of_boxes(read, 0, &[(0.0, 0.0, 9.0, 9.0)]),
            None
        );
        assert_eq!(
            frame_region_of_boxes(read, 3, &[(f32::NAN, 0.0, 9.0, 9.0)]),
            None
        );
    }

    /// A 2×2 frame: red, green on the top row; blue, white on the bottom row (RGBA).
    fn frame() -> Rgba {
        Rgba {
            width: 2,
            height: 2,
            pixels: vec![
                255, 0, 0, 255, 0, 255, 0, 255, //
                0, 0, 255, 255, 255, 255, 255, 255,
            ],
        }
    }

    fn whole() -> Region {
        Region {
            x: 0,
            y: 0,
            width: 2,
            height: 2,
        }
    }

    #[test]
    fn the_output_holds_the_region_at_the_scale() {
        let bgra = scaled_bgra(&frame(), whole(), 3).expect("the region is inside the frame");
        assert_eq!(bgra.len(), 6 * 6 * 4, "two pixels become six, both ways");
    }

    #[test]
    fn the_corners_keep_their_pixel_in_bgra_order_and_the_middle_blends() {
        let bgra = scaled_bgra(&frame(), whole(), 2).expect("the region is inside the frame");
        let at = |x: usize, y: usize| &bgra[(y * 4 + x) * 4..(y * 4 + x) * 4 + 4];
        // 4x4 output. The corners are the source pixels (clamped), as blue, green, red, opaque.
        assert_eq!(at(0, 0), &[0, 0, 255, 255], "red, as BGRA");
        assert_eq!(at(3, 0), &[0, 255, 0, 255], "green, as BGRA");
        assert_eq!(at(0, 3), &[255, 0, 0, 255], "blue, as BGRA");
        assert_eq!(at(3, 3), &[255, 255, 255, 255], "white");
        // Output (1, 0) lies a quarter of the way from red to green: 3/4 red, 1/4 green.
        assert_eq!(at(1, 0), &[0, 64, 191, 255], "between red and green");
        // Output (1, 1) is a quarter of the way both ways from red: 9/16 red, 3/16 green, 3/16 blue, 1/16 white.
        assert_eq!(at(1, 1), &[64, 64, 159, 255], "blended from all four");
    }

    #[test]
    fn nearest_repeats_each_pixel_in_bgra_order() {
        let bgra = nearest_bgra(&frame(), whole(), 2).expect("inside");
        assert_eq!(bgra.len(), 4 * 4 * 4);
        let at = |x: usize, y: usize| bgra[(y * 4 + x) * 4..(y * 4 + x) * 4 + 4].to_vec();
        assert_eq!(at(0, 0), [0, 0, 255, 255], "red, as BGRA");
        assert_eq!(at(1, 1), [0, 0, 255, 255], "the same pixel again");
        assert_eq!(at(2, 0), [0, 255, 0, 255], "green");
        assert_eq!(at(0, 2), [255, 0, 0, 255], "blue");
        assert_eq!(at(3, 3), [255, 255, 255, 255], "white");
        assert_eq!(
            upscaled_bgra(&frame(), whole(), 2, Upscale::Nearest),
            Some(bgra),
            "the filter selects nearest"
        );
        assert_eq!(
            upscaled_bgra(&frame(), whole(), 2, Upscale::Bilinear),
            scaled_bgra(&frame(), whole(), 2),
            "the filter selects bilinear"
        );
    }

    #[test]
    fn bilinear_of_an_offset_region_uses_the_frame_stride() {
        // A 4x3 frame whose pixel (x, y) has red = 10 * (4 * y + x); the region is the 2x2 block at (1, 1).
        let pixels = (0..12u8)
            .flat_map(|i| [10 * i, 0, 0, 255])
            .collect::<Vec<_>>();
        let frame = Rgba {
            width: 4,
            height: 3,
            pixels,
        };
        let region = Region {
            x: 1,
            y: 1,
            width: 2,
            height: 2,
        };
        let bgra = scaled_bgra(&frame, region, 2).expect("inside");
        let red = |x: usize, y: usize| bgra[(y * 4 + x) * 4 + 2];
        // The block's pixels hold 50, 60 / 90, 100; the corners are the block's own pixels.
        assert_eq!(red(0, 0), 50);
        assert_eq!(red(3, 0), 60);
        assert_eq!(red(0, 3), 90);
        assert_eq!(red(3, 3), 100);
        // A quarter along x from 50 to 60 is 52.5, rounded to 53.
        assert_eq!(red(1, 0), 53);
    }

    #[test]
    fn a_flat_region_stays_flat_at_any_scale() {
        let flat = Rgba {
            width: 3,
            height: 2,
            pixels: [10, 20, 30, 255].repeat(6),
        };
        let region = Region {
            x: 0,
            y: 0,
            width: 3,
            height: 2,
        };
        let bgra = scaled_bgra(&flat, region, 3).expect("inside");
        assert_eq!(bgra.len(), 9 * 6 * 4);
        assert!(bgra.chunks(4).all(|p| p == [30, 20, 10, 255]));
    }

    #[test]
    fn a_blend_never_reads_outside_the_region() {
        // A 3x1 frame: the region is the middle pixel (green) between red and blue; its enlargement is all green.
        let frame = Rgba {
            width: 3,
            height: 1,
            pixels: vec![255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255],
        };
        let region = Region {
            x: 1,
            y: 0,
            width: 1,
            height: 1,
        };
        let bgra = scaled_bgra(&frame, region, 3).expect("inside");
        assert!(bgra.chunks(4).all(|p| p == [0, 255, 0, 255]));
    }

    #[test]
    fn a_sub_region_starts_at_its_origin() {
        let region = Region {
            x: 1,
            y: 1,
            width: 1,
            height: 1,
        };
        assert_eq!(
            scaled_bgra(&frame(), region, 1),
            Some(vec![255, 255, 255, 255]),
            "the bottom-right pixel"
        );
    }

    #[test]
    fn a_region_outside_the_frame_or_an_empty_scale_is_refused() {
        let outside = Region {
            x: 1,
            y: 1,
            width: 2,
            height: 1,
        };
        assert_eq!(
            scaled_bgra(&frame(), outside, 1),
            None,
            "one column too far"
        );
        assert_eq!(scaled_bgra(&frame(), whole(), 0), None, "no scale");
        let empty = Region {
            x: 0,
            y: 0,
            width: 0,
            height: 1,
        };
        assert_eq!(scaled_bgra(&frame(), empty, 1), None, "no width");
    }

    #[test]
    fn the_crop_grows_by_the_padding_and_clamps_at_the_frame_edges() {
        use super::padded_region;
        let inside = Region {
            x: 10,
            y: 20,
            width: 30,
            height: 40,
        };
        assert_eq!(
            padded_region(inside, 1920, 1080, 16, 4),
            Region {
                x: 0,
                y: 16,
                width: 56,
                height: 48,
            },
            "16 px left and right, the left one clamped to the frame edge at 0; 4 px above and below"
        );
        assert_eq!(
            padded_region(inside, 1920, 1080, 0, 0),
            inside,
            "no padding"
        );
        let corner = Region {
            x: 1900,
            y: 1060,
            width: 20,
            height: 20,
        };
        assert_eq!(
            padded_region(corner, 1920, 1080, 16, 16),
            Region {
                x: 1884,
                y: 1044,
                width: 36,
                height: 36,
            },
            "the right and bottom edges clamp to the frame"
        );
    }

    #[test]
    fn a_region_outside_the_frame_is_returned_unchanged_for_the_scaler_to_refuse() {
        use super::padded_region;
        let outside = Region {
            x: 2000,
            y: 0,
            width: 10,
            height: 10,
        };
        assert_eq!(padded_region(outside, 1920, 1080, 16, 16), outside);
    }

    #[test]
    fn pixels_that_do_not_hold_the_frame_are_refused() {
        let short = Rgba {
            width: 2,
            height: 2,
            pixels: vec![0; 15],
        };
        assert_eq!(scaled_bgra(&short, whole(), 1), None);
    }
}
