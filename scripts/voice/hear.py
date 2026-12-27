"""Speech check: transcribes audio clips with Whisper and scores them against target text."""
from __future__ import annotations

import argparse
import difflib
import os
import re
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import torchaudio
from transformers import WhisperForConditionalGeneration, WhisperProcessor


def resolve_whisper_dir(model_dir: str | Path) -> str:
    """Resolve a local Whisper model directory or HuggingFace cache directory."""
    root = Path(model_dir)
    if (root / "config.json").is_file():
        return str(root)

    patterns = (
        "snapshots/*",
        "models--openai--whisper-*/snapshots/*",
        "hub/models--openai--whisper-*/snapshots/*",
    )
    for pattern in patterns:
        matches = sorted(p for p in root.glob(pattern) if (p / "config.json").is_file())
        if matches:
            return str(matches[-1])

    if root.exists():
        return str(root)
    raise FileNotFoundError(f"Whisper model directory not found: {root}")


class Ear:
    def __init__(self, dev: str, model_dir: str | Path | None = None) -> None:
        raw_dir = model_dir if model_dir is not None else os.environ.get("WHISPER_DIR")
        if not raw_dir:
            raise ValueError("Whisper model_dir is required (pass model_dir or set WHISPER_DIR).")
        resolved = resolve_whisper_dir(raw_dir)
        self.dev = dev
        self.dt = torch.float16 if str(dev).startswith("cuda") else torch.float32
        self.p = WhisperProcessor.from_pretrained(resolved, local_files_only=True)
        self.m = (
            WhisperForConditionalGeneration.from_pretrained(
                resolved,
                torch_dtype=self.dt,
                local_files_only=True,
            )
            .to(dev)
            .eval()
        )

    @torch.inference_mode()
    def hear(self, xs: list[np.ndarray], sr: int) -> list[str]:
        if not xs:
            return []
        prepared: list[np.ndarray] = []
        for x in xs:
            arr = np.asarray(x, dtype=np.float32)
            if arr.ndim > 1:
                arr = arr.mean(axis=-1)
            if sr != 16000:
                arr = torchaudio.functional.resample(
                    torch.tensor(arr, dtype=torch.float32), sr, 16000
                ).numpy()
            prepared.append(arr)
        feats = self.p(
            prepared,
            sampling_rate=16000,
            return_tensors="pt",
            return_attention_mask=True,
        )
        out = self.m.generate(
            feats.input_features.to(self.dev, self.dt),
            attention_mask=feats.attention_mask.to(self.dev),
            language="en",
            task="transcribe",
            max_new_tokens=120,
        )
        return [t.strip() for t in self.p.batch_decode(out, skip_special_tokens=True)]

    def norm(self, t: str) -> str:
        return (
            re.sub(r"[^a-z0-9.]+", " ", self.p.tokenizer.normalize(t))
            .replace(". ", " ")
            .strip(" .")
        )

    def score(self, want: str, got: str) -> float:
        return difflib.SequenceMatcher(
            None,
            self.norm(want).replace(" ", ""),
            self.norm(got).replace(" ", ""),
        ).ratio()


def main() -> int:
    parser = argparse.ArgumentParser(description="Transcribe and score sample WAV files.")
    parser.add_argument("--whisper", required=True, help="Local Whisper model or HF cache directory.")
    parser.add_argument("--samples", default="samples", help="Directory containing <voice>.wav files.")
    parser.add_argument("--device", default="cpu", help="Torch device (e.g. cpu or cuda).")
    parser.add_argument(
        "--voices",
        default="willow,rowan,june,atlas,sage",
        help="Comma-separated voice names to test.",
    )
    parser.add_argument(
        "--text",
        default=(
            "Settle in, and follow the breath. Breathe in. Breathe out. "
            "Let the out-breath be a little longer than the in-breath. "
            "Three more breaths. That is five minutes. "
            "Your heart moved with your breath for two minutes."
        ),
        help="Reference text to score against.",
    )
    args = parser.parse_args()

    ear = Ear(args.device, args.whisper)
    samples_dir = Path(args.samples)
    voice_list = [v.strip() for v in args.voices.split(",") if v.strip()]
    for voice in voice_list:
        t0 = time.time()
        audio, sr = sf.read(str(samples_dir / f"{voice}.wav"), dtype="float32")
        heard = ear.hear([audio], int(sr))[0]
        print(voice, round(ear.score(args.text, heard), 3), round(time.time() - t0, 1), "s |", heard, flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
