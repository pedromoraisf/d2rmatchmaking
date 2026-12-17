//! The budget of the looks the agent exports because they failed (ARR-05; ADR 042). A look that ended as an unknown screen or a
//! refusal is worth more than the 1% sample of vision spans, so while the last look failed the sampler admits the next vision
//! roots up to a fixed number per minute, and the 1% rule decides the rest. The budget is a token bucket: pure, it takes the
//! instant as an argument and reads no clock.

use std::time::{Duration, Instant};

/// The failing looks the agent may export per minute (ARR-05).
pub const FAILURES_PER_MINUTE: u32 = 6;

/// A token bucket of `capacity` tokens that refills `capacity` tokens over `per`: a burst up to the capacity, then the rate.
#[derive(Debug, Clone, Copy)]
pub struct TokenBucket {
    capacity: f64,
    per: Duration,
    tokens: f64,
    last: Option<Instant>,
}

impl TokenBucket {
    /// A full bucket of `capacity` tokens that refills in `per`.
    pub fn new(capacity: u32, per: Duration) -> Self {
        Self {
            capacity: f64::from(capacity),
            per,
            tokens: f64::from(capacity),
            last: None,
        }
    }

    /// The failing-look bucket: six per minute.
    pub fn per_minute() -> Self {
        Self::new(FAILURES_PER_MINUTE, Duration::from_secs(60))
    }

    /// Takes one token at `now`; `false` when the bucket is empty. An instant earlier than the last one refills nothing.
    pub fn take(&mut self, now: Instant) -> bool {
        if let Some(last) = self.last {
            let elapsed = now.saturating_duration_since(last).as_secs_f64();
            let refill = elapsed / self.per.as_secs_f64().max(f64::MIN_POSITIVE) * self.capacity;
            self.tokens = (self.tokens + refill).min(self.capacity);
        }
        self.last = Some(self.last.map_or(now, |last| last.max(now)));
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            true
        } else {
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::{FAILURES_PER_MINUTE, TokenBucket};

    #[test]
    fn six_failures_pass_at_once_and_the_seventh_waits() {
        let start = Instant::now();
        let mut bucket = TokenBucket::per_minute();
        for _ in 0..FAILURES_PER_MINUTE {
            assert!(bucket.take(start));
        }
        assert!(!bucket.take(start), "the budget of the minute is spent");
    }

    #[test]
    fn a_token_comes_back_every_ten_seconds() {
        let start = Instant::now();
        let mut bucket = TokenBucket::per_minute();
        for _ in 0..FAILURES_PER_MINUTE {
            assert!(bucket.take(start));
        }
        assert!(!bucket.take(start + Duration::from_secs(5)));
        assert!(bucket.take(start + Duration::from_secs(10)));
        assert!(!bucket.take(start + Duration::from_secs(10)));
        assert!(bucket.take(start + Duration::from_secs(20)));
    }

    #[test]
    fn a_long_quiet_spell_refills_to_the_capacity_and_no_more() {
        let start = Instant::now();
        let mut bucket = TokenBucket::per_minute();
        assert!(bucket.take(start));
        let later = start + Duration::from_secs(3_600);
        let taken = (0..20).filter(|_| bucket.take(later)).count();
        assert_eq!(taken, FAILURES_PER_MINUTE as usize);
    }

    #[test]
    fn an_instant_that_goes_back_refills_nothing() {
        let start = Instant::now() + Duration::from_secs(100);
        let mut bucket = TokenBucket::per_minute();
        for _ in 0..FAILURES_PER_MINUTE {
            assert!(bucket.take(start));
        }
        assert!(!bucket.take(start - Duration::from_secs(50)));
        assert!(!bucket.take(start));
    }
}
