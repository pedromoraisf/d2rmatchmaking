//! Zero-mean normalised cross-correlation of a grayscale template in a grayscale search image, at several template
//! scales. Pure: no I/O. A coarse pass on box-downsampled images keeps the best few candidates, each refined at full
//! resolution in a small window.
use d2rmm_agent_core::ports::Rgba;

/// A grayscale image, `data[y * width + x]` in 0..=255.
#[derive(Debug, Clone, PartialEq)]
pub struct Gray {
    pub width: usize,
    pub height: usize,
    pub data: Vec<f32>,
}

/// The best placement of the template: its score (-1..=1), the top-left corner in the search image, and the scale the
/// template was resized by.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Match {
    pub score: f32,
    pub x: usize,
    pub y: usize,
    pub scale: f32,
}

impl Gray {
    pub fn new(width: usize, height: usize, data: Vec<f32>) -> Gray {
        assert_eq!(width * height, data.len());
        Gray {
            width,
            height,
            data,
        }
    }

    fn at(&self, x: usize, y: usize) -> f32 {
        self.data[y * self.width + x]
    }
}

/// The grayscale (Rec. 601 luma) of the `width` x `height` box at (`x`, `y`) of an RGBA frame, clamped to the frame.
pub fn gray_crop(image: &Rgba, x: u32, y: u32, width: u32, height: u32) -> Gray {
    let x0 = x.min(image.width) as usize;
    let y0 = y.min(image.height) as usize;
    let x1 = (x.saturating_add(width)).min(image.width) as usize;
    let y1 = (y.saturating_add(height)).min(image.height) as usize;
    let (w, h) = (x1 - x0, y1 - y0);
    let mut data = Vec::with_capacity(w * h);
    for row in y0..y1 {
        for col in x0..x1 {
            let i = (row * image.width as usize + col) * 4;
            let p = &image.pixels[i..i + 4];
            data.push(0.299 * f32::from(p[0]) + 0.587 * f32::from(p[1]) + 0.114 * f32::from(p[2]));
        }
    }
    Gray::new(w, h, data)
}

/// Bilinear resize (pixel-centre aligned). Shrinking more than 2x first box-averages so the result does not alias.
pub fn resize(image: &Gray, width: usize, height: usize) -> Gray {
    if width == 0 || height == 0 || image.width == 0 || image.height == 0 {
        return Gray::new(width, height, vec![0.0; width * height]);
    }
    let mut source = image.clone();
    while source.width >= 2 * width && source.width >= 2
        || source.height >= 2 * height && source.height >= 2
    {
        let fx = if source.width >= 2 * width { 2 } else { 1 };
        let fy = if source.height >= 2 * height { 2 } else { 1 };
        source = box_down(&source, fx, fy);
    }
    let sx = source.width as f32 / width as f32;
    let sy = source.height as f32 / height as f32;
    let mut data = Vec::with_capacity(width * height);
    for y in 0..height {
        let fy = ((y as f32 + 0.5) * sy - 0.5).clamp(0.0, (source.height - 1) as f32);
        let y0 = fy.floor() as usize;
        let y1 = (y0 + 1).min(source.height - 1);
        let wy = fy - y0 as f32;
        for x in 0..width {
            let fx = ((x as f32 + 0.5) * sx - 0.5).clamp(0.0, (source.width - 1) as f32);
            let x0 = fx.floor() as usize;
            let x1 = (x0 + 1).min(source.width - 1);
            let wx = fx - x0 as f32;
            let top = source.at(x0, y0) * (1.0 - wx) + source.at(x1, y0) * wx;
            let bottom = source.at(x0, y1) * (1.0 - wx) + source.at(x1, y1) * wx;
            data.push(top * (1.0 - wy) + bottom * wy);
        }
    }
    Gray::new(width, height, data)
}

/// Average of non-overlapping `fx` x `fy` blocks (the edge remainder is dropped).
fn box_down(image: &Gray, fx: usize, fy: usize) -> Gray {
    let (w, h) = ((image.width / fx).max(1), (image.height / fy).max(1));
    let mut data = Vec::with_capacity(w * h);
    for y in 0..h {
        for x in 0..w {
            let mut sum = 0.0;
            let mut count = 0.0;
            for dy in 0..fy {
                for dx in 0..fx {
                    let (sx, sy) = (x * fx + dx, y * fy + dy);
                    if sx < image.width && sy < image.height {
                        sum += image.at(sx, sy);
                        count += 1.0;
                    }
                }
            }
            data.push(sum / count);
        }
    }
    Gray::new(w, h, data)
}

/// Summed-area tables of the values and their squares, (width+1) x (height+1).
struct Integral {
    stride: usize,
    sum: Vec<f64>,
    sq: Vec<f64>,
}

impl Integral {
    fn new(image: &Gray) -> Integral {
        let stride = image.width + 1;
        let mut sum = vec![0.0; stride * (image.height + 1)];
        let mut sq = vec![0.0; stride * (image.height + 1)];
        for y in 0..image.height {
            let (mut row, mut row_sq) = (0.0, 0.0);
            for x in 0..image.width {
                let v = f64::from(image.at(x, y));
                row += v;
                row_sq += v * v;
                sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + row;
                sq[(y + 1) * stride + x + 1] = sq[y * stride + x + 1] + row_sq;
            }
        }
        Integral { stride, sum, sq }
    }

    fn window(&self, x: usize, y: usize, w: usize, h: usize) -> (f64, f64) {
        let s = self.stride;
        let get = |table: &Vec<f64>| {
            table[(y + h) * s + x + w] - table[y * s + x + w] - table[(y + h) * s + x]
                + table[y * s + x]
        };
        (get(&self.sum), get(&self.sq))
    }
}

/// A template with its mean removed and its norm, ready to score windows.
struct Prepared {
    width: usize,
    height: usize,
    centred: Vec<f32>,
    norm: f64,
}

impl Prepared {
    fn new(template: &Gray) -> Prepared {
        let n = template.data.len().max(1) as f64;
        let mean = template.data.iter().map(|v| f64::from(*v)).sum::<f64>() / n;
        let centred: Vec<f32> = template
            .data
            .iter()
            .map(|v| (f64::from(*v) - mean) as f32)
            .collect();
        let norm = centred
            .iter()
            .map(|v| f64::from(*v) * f64::from(*v))
            .sum::<f64>()
            .sqrt();
        Prepared {
            width: template.width,
            height: template.height,
            centred,
            norm,
        }
    }

    /// The correlation of the window at (`x`, `y`); 0 for a flat window or a flat template, never NaN.
    fn score(&self, search: &Gray, integral: &Integral, x: usize, y: usize) -> f32 {
        let n = (self.width * self.height) as f64;
        let (sum, sq) = integral.window(x, y, self.width, self.height);
        let variance = sq - sum * sum / n;
        // A window whose values barely differ (spread under about 0.01 grey levels) is flat.
        if self.norm < 1e-6 || variance < n * 1e-4 {
            return 0.0;
        }
        let mut dot = 0.0f64;
        for ty in 0..self.height {
            let row = &search.data[(y + ty) * search.width + x..][..self.width];
            let tpl = &self.centred[ty * self.width..][..self.width];
            let mut acc = 0.0f32;
            for (a, b) in row.iter().zip(tpl) {
                acc += a * b;
            }
            dot += f64::from(acc);
        }
        let score = dot / (variance.sqrt() * self.norm);
        if score.is_finite() {
            score.clamp(-1.0, 1.0) as f32
        } else {
            0.0
        }
    }
}

/// Every window's score at `step` 1 over the given ranges; returns (score, x, y) of the best `keep`, far apart.
fn top_candidates(
    search: &Gray,
    tpl: &Prepared,
    keep: usize,
    spacing: usize,
) -> Vec<(f32, usize, usize)> {
    if tpl.width > search.width || tpl.height > search.height {
        return Vec::new();
    }
    let integral = Integral::new(search);
    let mut all = Vec::new();
    for y in 0..=search.height - tpl.height {
        for x in 0..=search.width - tpl.width {
            all.push((tpl.score(search, &integral, x, y), x, y));
        }
    }
    all.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut chosen: Vec<(f32, usize, usize)> = Vec::new();
    for candidate in all {
        if chosen.len() == keep {
            break;
        }
        let near = chosen
            .iter()
            .any(|c| c.1.abs_diff(candidate.1) <= spacing && c.2.abs_diff(candidate.2) <= spacing);
        if !near {
            chosen.push(candidate);
        }
    }
    chosen
}

/// How many candidates the coarse pass hands to the refinement.
const CANDIDATES: usize = 5;
/// The coarse template is about this many pixels tall.
const COARSE_HEIGHT: usize = 8;

/// The best placement of `template` in `search` over the template `scales` (the template is resized by each). A scale whose
/// template does not fit in the search image, or is under 4 px on a side, is skipped; with none left the score is 0.
pub fn best_match(search: &Gray, template: &Gray, scales: &[f32]) -> Match {
    let mut best = Match {
        score: 0.0,
        x: 0,
        y: 0,
        scale: scales.first().copied().unwrap_or(1.0),
    };
    let mut seen = false;
    for &scale in scales {
        let width = (template.width as f32 * scale).round() as usize;
        let height = (template.height as f32 * scale).round() as usize;
        if width < 4 || height < 4 || width > search.width || height > search.height {
            continue;
        }
        let scaled = if width == template.width && height == template.height {
            template.clone()
        } else {
            resize(template, width, height)
        };
        let prepared = Prepared::new(&scaled);
        let factor = (height / COARSE_HEIGHT).max(1);
        let candidates = if factor == 1 {
            top_candidates(search, &prepared, CANDIDATES, 1)
                .into_iter()
                .map(|(_, x, y)| (x, y))
                .collect::<Vec<_>>()
        } else {
            let small_search = box_down(search, factor, factor);
            let small_template = box_down(&scaled, factor, factor);
            top_candidates(
                &small_search,
                &Prepared::new(&small_template),
                CANDIDATES,
                2,
            )
            .into_iter()
            .map(|(_, x, y)| (x * factor, y * factor))
            .collect()
        };
        let integral = Integral::new(search);
        for (cx, cy) in candidates {
            let radius = factor + 1;
            for y in cy.saturating_sub(radius)..=(cy + radius).min(search.height - height) {
                for x in cx.saturating_sub(radius)..=(cx + radius).min(search.width - width) {
                    let score = prepared.score(search, &integral, x, y);
                    if !seen || score > best.score {
                        seen = true;
                        best = Match { score, x, y, scale };
                    }
                }
            }
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ocr_variations::transforms::SplitMix64;

    fn noise(width: usize, height: usize, seed: u64) -> Gray {
        let mut rng = SplitMix64(seed);
        let data = (0..width * height)
            .map(|_| (rng.next_u64() % 256) as f32)
            .collect();
        Gray::new(width, height, data)
    }

    /// A blocky "glyph" pattern: 4 x 4 blocks, on or off by a seeded draw, so two seeds are two unrelated patterns.
    fn glyphs(width: usize, height: usize, seed: u64) -> Gray {
        let mut rng = SplitMix64(seed);
        let (cols, rows) = (width.div_ceil(4), height.div_ceil(4));
        let blocks: Vec<bool> = (0..cols * rows)
            .map(|_| rng.next_u64().is_multiple_of(2))
            .collect();
        let data = (0..width * height)
            .map(|i| {
                let (x, y) = (i % width, i / width);
                if blocks[(y / 4) * cols + x / 4] {
                    220.0
                } else {
                    20.0
                }
            })
            .collect();
        Gray::new(width, height, data)
    }

    fn embed(background: &Gray, patch: &Gray, x: usize, y: usize) -> Gray {
        let mut out = background.clone();
        for row in 0..patch.height {
            for col in 0..patch.width {
                out.data[(y + row) * out.width + x + col] = patch.data[row * patch.width + col];
            }
        }
        out
    }

    fn world() -> (Gray, Gray, Gray) {
        let template = glyphs(60, 20, 1);
        let background = noise(240, 120, 7);
        let search = embed(&background, &template, 83, 47);
        (search, template, background)
    }

    fn blur3(image: &Gray) -> Gray {
        let mut out = image.clone();
        for y in 1..image.height - 1 {
            for x in 1..image.width - 1 {
                let mut sum = 0.0;
                for dy in 0..3 {
                    for dx in 0..3 {
                        sum += image.at(x + dx - 1, y + dy - 1);
                    }
                }
                out.data[y * image.width + x] = sum / 9.0;
            }
        }
        out
    }

    #[test]
    fn it_finds_an_embedded_template_exactly() {
        let (search, template, _) = world();
        let found = best_match(&search, &template, &[1.0]);
        assert_eq!((found.x, found.y), (83, 47));
        assert!(found.score > 0.999, "{}", found.score);
        assert_eq!(found.scale, 1.0);
    }

    #[test]
    fn it_finds_the_template_when_the_search_image_is_resized() {
        let (search, template, _) = world();
        for factor in [0.8f32, 1.25] {
            let resized = resize(
                &search,
                (search.width as f32 * factor).round() as usize,
                (search.height as f32 * factor).round() as usize,
            );
            let found = best_match(&resized, &template, &[0.8, 1.0, 1.25]);
            assert_eq!(found.scale, factor, "scale for {factor}");
            assert!(found.score > 0.85, "score {} for {factor}", found.score);
            let (ex, ey) = (83.0 * factor, 47.0 * factor);
            assert!((found.x as f32 - ex).abs() <= 2.0, "x {} vs {ex}", found.x);
            assert!((found.y as f32 - ey).abs() <= 2.0, "y {} vs {ey}", found.y);
        }
    }

    #[test]
    fn it_finds_the_template_under_blur_and_a_brightness_shift() {
        let (search, template, _) = world();
        let mut degraded = blur3(&search);
        for v in degraded.data.iter_mut() {
            *v = (*v * 0.8 + 30.0).clamp(0.0, 255.0);
        }
        let found = best_match(&degraded, &template, &[1.0]);
        assert!(found.x.abs_diff(83) <= 1 && found.y.abs_diff(47) <= 1);
        assert!(found.score > 0.6, "{}", found.score);
    }

    #[test]
    fn it_scores_low_on_noise_and_on_a_different_pattern() {
        let (_, template, background) = world();
        let on_noise = best_match(&background, &template, &[0.9, 1.0, 1.1]);
        assert!(on_noise.score < 0.5, "{}", on_noise.score);
        let other = glyphs(60, 20, 2);
        let different = embed(&background, &other, 83, 47);
        let on_other = best_match(&different, &template, &[1.0]);
        assert!(on_other.score < 0.5, "{}", on_other.score);
    }

    #[test]
    fn a_flat_window_scores_zero_not_nan() {
        let (_, template, _) = world();
        let flat = Gray::new(100, 60, vec![77.0; 6000]);
        let found = best_match(&flat, &template, &[1.0, 0.9]);
        assert_eq!(found.score, 0.0);
        let flat_template = Gray::new(20, 10, vec![5.0; 200]);
        let (search, _, _) = world();
        assert_eq!(best_match(&search, &flat_template, &[1.0]).score, 0.0);
    }

    #[test]
    fn a_template_larger_than_the_search_scores_zero() {
        let (search, template, _) = world();
        let small = Gray::new(30, 10, search.data[..300].to_vec());
        assert_eq!(best_match(&small, &template, &[1.0]).score, 0.0);
    }

    #[test]
    fn gray_crop_is_luma_and_clamped() {
        let image = Rgba {
            width: 2,
            height: 1,
            pixels: vec![255, 0, 0, 255, 0, 0, 255, 255],
        };
        let gray = gray_crop(&image, 0, 0, 10, 10);
        assert_eq!((gray.width, gray.height), (2, 1));
        assert!((gray.data[0] - 76.245).abs() < 0.01);
        assert!((gray.data[1] - 29.07).abs() < 0.01);
    }

    #[test]
    fn resize_keeps_a_constant_and_the_requested_size() {
        let flat = Gray::new(10, 10, vec![50.0; 100]);
        let out = resize(&flat, 25, 7);
        assert_eq!((out.width, out.height), (25, 7));
        assert!(out.data.iter().all(|v| (v - 50.0).abs() < 1e-3));
        let small = resize(&flat, 3, 3);
        assert!(small.data.iter().all(|v| (v - 50.0).abs() < 1e-3));
    }
}
