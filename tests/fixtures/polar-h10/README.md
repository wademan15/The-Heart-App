# Real Polar H10 recordings

Excerpts of the de-identified example recordings in
[BYU-PRISM/h10-heart](https://github.com/BYU-PRISM/h10-heart) (commit `9a5ed8e`),
MIT licensed, see `LICENSE`. Sample values and timestamps are unchanged.

| File | Taken from | What it covers |
| --- | --- | --- |
| `rest.csv.gz` | `subject-a/rest`, all 8.2 min | Clean seated rest |
| `sleep-dropout.csv.gz` | `subject-a/sleep-3`, 6 min | Slow heart rate and one 5 s Bluetooth dropout |
| `run.csv.gz` | `subject-b/workout`, 5 min | Hard run, about 145 bpm |
| `run-poor-contact.csv.gz` | `subject-b/workout`, first 4 min | Poor skin contact with 20 mV spikes |

Columns: `time` (epoch ns), `ecg` (mV, about 130 Hz), `hr`, `rr` (the strap's own values, ms).
The recordings have no accelerometer stream.

`reference-rpeaks.json` holds heartbeat times in ms from the first sample, found
without any app code: NeuroKit2 0.3.0 detection, then the apex of a cubic spline
through a zero-phase 5-35 Hz band-pass. On the rest and sleep recordings the resulting
RR intervals agree with the strap's own to a median of 0.4 ms.
