# Playback model

Shared records describe practice plans; playback is personal to the current
page. Starting freezes a validated copy of the plan. Later shared edits are
announced and loaded after stopping, so a collaborator cannot silently change
the tempo mid-practice. A deleted selected preset stops playback.

AudioContext time is the beat clock. A 20 ms JavaScript timer schedules at most
80 ms ahead; it does not trigger sounds at callback arrival times. Oscillators
use short gain envelopes and a capped master volume. A late scheduling callback
stops playback instead of releasing a burst of overdue clicks. Animation frames
show the most recent tick on the same clock.

BPM counts the written beat unit: 120 BPM in 6/8 means 120 eighth notes per
minute, not 120 dotted quarter notes. Beat accents cycle between strong, light
and silent. A silent beat also silences its subdivisions. Count-in bars use the
first stage's meter, tempo and accents.

Playback needs a user gesture and a focused foreground page. Window blur, page
hiding, leaving the page or audio interruption stops it. Starting again begins
at stage one. There is no background keepalive, audio recording, pitch analysis
or rendered audio export. The application generates original oscillator clicks;
it bundles no third-party recordings.

`metronome-audio.test.mjs` injects an audio clock and irregular callbacks to test
scheduling, rests, late-stop, cancellation and cleanup. `metronome.ui-test.mjs`
uses a real browser AudioContext to verify scheduled sounds, visible beats,
preset collaboration and stop behavior on a blur event. It also covers Chinese
and English, light/dark, read-only practice and 1280/390/320 CSS-pixel widths.
