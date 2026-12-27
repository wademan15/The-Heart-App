# Voice Recording Pipeline

Offline TTS recording, cleaning, Whisper verification, and MP3 encoding for the app's five spoken voices (`willow`, `rowan`, `june`, `atlas`, `sage`).

## Files

- `list-clips.ts`: Exports the app's voice catalog (`[{id, text, role}]`) as JSON.
- `voices.py`: Reference transcript (`REF`) and voice description strings (`VOICES`).
- `hear.py`: `Ear` wrapper around local Whisper (`whisper-large-v3-turbo`) for transcription and scoring.
- `record.py`: Two-phase recorder using Qwen3-TTS voice cloning, numpy cleanup, `Ear` verification, and `ffmpeg` MP3 encoding.

## Prerequisites

Python 3.12 with `torch` (CUDA), `transformers`, `qwen-tts`, `soundfile`, `torchaudio`, `numpy`, and `ffmpeg` on `PATH` (optional `psutil` for Windows below-normal priority; falls back to `ctypes`). Local copies of Qwen3-TTS (`<models>/Base`), Whisper (`<whisper>`), and reference WAVs (`<refs>/<voice>.wav`).

## Usage

1. Export the clip list:

```bash
node --experimental-strip-types scripts/voice/list-clips.ts > work/clips.json
```

2. Record all voices (resumable):

```bash
python scripts/voice/record.py \
  --clips work/clips.json \
  --models /path/to/qwen-tts-models \
  --whisper /path/to/whisper-large-v3-turbo \
  --refs /path/to/voice-refs \
  --work work \
  --out public/audio/voices
```

Optional flags: `--voices willow,rowan`, `--only id1,id2`, `--minutes 30`.

3. Spot-check sample WAVs directly with `hear.py`:

```bash
python scripts/voice/hear.py --whisper /path/to/whisper-large-v3-turbo --samples samples --device cuda
```

## Execution Model

- **Two phases per voice and attempt:** Only one model is loaded at a time. Before each model load, `record.py` waits for at least 6.5 GB free VRAM. Phase 1 loads Qwen3-TTS, generates all pending takes in length-sorted batches of 8 (halved on OOM), and unloads TTS (`del`, `gc.collect`, `torch.cuda.empty_cache`). Phase 2 loads `Ear`, checks all takes, prints up to 15 rejected clips (`id`, wanted, heard, reasons), and unloads `Ear`.
- **Runaway protection:** Each TTS batch sets `max_new_tokens = ceil(12.5 * (1.0 + 0.13 * longest_spoken_len * 1.25))` (12.5 codec tokens/s). Any take reaching 97% of that length is rejected with reason `ran_on`.
- **Host friendliness:** Caps PyTorch CPU threads (`torch.set_num_threads(4)`) and sets below-normal process priority on Windows.

## Outputs, Resuming, and Exit Codes

- MP3 clips: `<out>/<voice>/<id>.mp3` (mono, 44.1 kHz, 64 kbit/s `libmp3lame`, no metadata).
- Raw takes cache: `<work>/takes/<voice>/<attempt>/<id>.wav` (16-bit PCM) plus `index.json`. Written after every TTS batch and reused on resume when `spoken` text matches. The voice's takes directory is deleted automatically once the voice finishes with nothing to review.
- Work state: `<work>/<voice>.json` (per-clip spoken text, transcription, score, seconds, attempts, passed, rejected attempt history). Reruns skip completed clips whose MP3 exists and whose spoken text is unchanged.
- Review queue: `<work>/<voice>-review.json` lists every clip still rejected after 5 attempts along with every rejected attempt's `heard` text, score, and reasons (the best take is still written as MP3).
- Exit codes: `0` when every requested clip exists, `5` when stopped cleanly by `--minutes` (honoured in both TTS and Ear phases), non-zero on error or missing clips.
