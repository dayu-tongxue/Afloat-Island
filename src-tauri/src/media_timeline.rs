// Afloat Island 6.1.12 playback timeline, implemented from the Windows media
// timeline contract and the existing behavior requirements. The former GPL
// implementation is documented in THIRD_PARTY_NOTICES.md.
use std::sync::Mutex;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct TimelineSample {
    pub(super) start_ms: i64,
    pub(super) end_ms: i64,
    pub(super) position_ms: i64,
    pub(super) updated_ms: Option<i64>,
}

impl TimelineSample {
    fn length(self) -> i64 {
        self.end_ms.saturating_sub(self.start_ms).max(0)
    }

    fn relative_position(self) -> f64 {
        limit(self.position_ms.saturating_sub(self.start_ms) as f64, self.length())
    }

    fn sample_age(self, now: i64) -> Option<i64> {
        let stamp = self.updated_ms.filter(|stamp| *stamp > 0)?;
        let age = now.saturating_sub(stamp);
        let length = self.length();
        if age < -1000 || (length > 0 && age > length.saturating_add(60_000)) {
            return None;
        }
        Some(age.max(0))
    }

    pub(super) fn has_timeline(&self, now_ms: i64) -> bool {
        self.length() > 0 || (self.position_ms > self.start_ms && self.sample_age(now_ms).is_some())
    }
}

fn limit(position: f64, length: i64) -> f64 {
    position.max(0.0).min(if length == 0 { i64::MAX as f64 } else { length as f64 })
}

struct PlayingTrack {
    identity: String,
    reading: TimelineSample,
    elapsed: f64,
    checked_at: i64,
    speed: f64,
}

impl PlayingTrack {
    fn project_to(&self, now: i64) -> f64 {
        let passed = now.saturating_sub(self.checked_at).max(0);
        limit(self.elapsed + passed as f64 * self.speed, self.reading.length())
    }
}

#[derive(Default)]
struct PlaybackTimeline {
    current: Option<PlayingTrack>,
}

impl PlaybackTimeline {
    fn accept(&mut self, identity: &str, reading: TimelineSample, playing: bool, rate: f64, now: i64) -> (i64, i64) {
        let length = reading.length();
        let speed = if !playing { 0.0 } else if rate.is_finite() && rate > 0.0 { rate } else { 1.0 };

        // When the player repeats its reading, advance with the previous speed
        // up to this observation before applying its new play state.
        let previous = self.current.as_ref().filter(|track| {
            track.identity == identity && track.reading.start_ms == reading.start_ms
                && track.reading.end_ms == reading.end_ms
        });
        let elapsed = if let Some(track) = previous.filter(|track| track.reading == reading) {
            track.project_to(now)
        } else {
            // Some providers change the position without changing its timestamp.
            // Treat that update as a fresh observation at the current time.
            let age = if previous.is_some_and(|track| track.reading.updated_ms == reading.updated_ms) {
                0
            } else {
                reading.sample_age(now).unwrap_or(0)
            };
            limit(reading.relative_position() + age as f64 * speed, length)
        };

        self.current = Some(PlayingTrack {
            identity: identity.to_owned(), reading, elapsed, checked_at: now, speed,
        });
        (elapsed.round() as i64, length)
    }

    fn reposition(&mut self, identity: &str, elapsed: i64, now: i64) {
        if let Some(track) = self.current.as_mut().filter(|track| track.identity == identity) {
            track.elapsed = limit(elapsed as f64, track.reading.length());
            track.checked_at = now;
        }
    }
}

static PLAYBACK: Mutex<PlaybackTimeline> = Mutex::new(PlaybackTimeline { current: None });

pub(super) fn observe(session: &str, sample: TimelineSample, playing: bool, rate: f64, now_ms: i64) -> (i64, i64) {
    PLAYBACK.lock().unwrap_or_else(|error| error.into_inner()).accept(session, sample, playing, rate, now_ms)
}

pub(super) fn seeked(session: &str, elapsed_ms: i64, now_ms: i64) {
    PLAYBACK.lock().unwrap_or_else(|error| error.into_inner()).reposition(session, elapsed_ms, now_ms);
}

#[cfg(test)]
mod tests {
    use super::*;
    const T: i64 = 1_000_000;

    fn reading(position: i64, updated: Option<i64>) -> TimelineSample {
        TimelineSample { start_ms: 500, end_ms: 180_500, position_ms: position + 500, updated_ms: updated }
    }

    #[test]
    fn origin_rate_and_track_boundaries() {
        let mut timeline = PlaybackTimeline::default();
        let raw = reading(12_000, Some(T - 15_000));
        assert_eq!(timeline.accept("song", raw, true, 1.0, T), (27_000, 180_000));
        assert_eq!(timeline.accept("song", raw, true, 1.5, T + 1000).0, 28_000);
        assert_eq!(timeline.accept("song", raw, true, 1.5, T + 3000).0, 31_000);
        assert_eq!(timeline.accept("song", raw, true, 1.5, T + 200_000).0, 180_000);
    }

    #[test]
    fn pause_and_resume_do_not_count_paused_time() {
        let mut timeline = PlaybackTimeline::default();
        let raw = reading(0, Some(T));
        timeline.accept("song", raw, true, 1.0, T + 20_000);
        assert_eq!(timeline.accept("song", raw, false, 1.0, T + 21_000).0, 21_000);
        assert_eq!(timeline.accept("song", raw, false, 1.0, T + 600_000).0, 21_000);
        assert_eq!(timeline.accept("song", raw, true, 1.0, T + 600_000).0, 21_000);
        assert_eq!(timeline.accept("song", raw, true, 1.0, T + 601_000).0, 22_000);
        assert_eq!(timeline.accept("song", reading(25_000, Some(T + 601_200)), false, 1.0, T + 602_000).0, 25_000);
    }

    #[test]
    fn external_and_local_seeks_rebase_the_clock() {
        let mut timeline = PlaybackTimeline::default();
        let raw = reading(5000, Some(T));
        timeline.accept("song", raw, true, 1.0, T + 1000);
        timeline.reposition("song", 60_000, T + 1000);
        assert_eq!(timeline.accept("song", raw, true, 1.0, T + 2000).0, 61_000);
        let fresh = reading(30_000, Some(T + 2500));
        assert_eq!(timeline.accept("song", fresh, true, 1.0, T + 3000).0, 30_500);
        timeline.reposition("other", 100_000, T + 3000);
        assert_eq!(timeline.accept("song", fresh, true, 1.0, T + 4000).0, 31_500);
        assert_eq!(timeline.accept("other", reading(0, Some(T + 4000)), true, 1.0, T + 4500).0, 500);
    }

    #[test]
    fn unreliable_timestamps_and_unknown_duration() {
        for stamp in [None, Some(0), Some(T + 20_000), Some(T - 500_000)] {
            let mut timeline = PlaybackTimeline::default();
            assert_eq!(timeline.accept("song", reading(9000, stamp), true, 1.0, T).0, 9000);
        }
        let mut timeline = PlaybackTimeline::default();
        timeline.accept("song", reading(1000, Some(T - 1000)), true, 1.0, T);
        assert_eq!(timeline.accept("song", reading(4000, Some(T - 1000)), true, 1.0, T + 4000).0, 4000);
        let unknown = TimelineSample { start_ms: 0, end_ms: 0, position_ms: 1000, updated_ms: Some(T) };
        assert!(unknown.has_timeline(T));
        assert_eq!(timeline.accept("stream", unknown, true, f64::NAN, T + 2000), (3000, 0));
        assert!(!TimelineSample { position_ms: 0, ..unknown }.has_timeline(T));
    }

    #[test]
    fn future_stamp_and_backward_clock_are_safe() {
        let mut timeline = PlaybackTimeline::default();
        let raw = reading(10_000, Some(T + 100));
        assert_eq!(timeline.accept("song", raw, true, 1.0, T).0, 10_000);
        assert_eq!(timeline.accept("song", raw, true, 1.0, T - 100).0, 10_000);
        assert_eq!(timeline.accept("song", raw, true, 1.0, T + 900).0, 11_000);
    }
}
