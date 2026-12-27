"""Record, clean, verify, and encode all voice clips for The HeArt App."""
from __future__ import annotations

import argparse, difflib, gc, json, math, os, re, shutil, subprocess, sys, time, zlib
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import numpy as np
import soundfile as sf
import torch

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import hear, voices

TTS_BS, EAR_BS, MAX_ATTEMPTS = 8, 24, 5
CODEC_HZ, RAN_ON_RATIO = 12.5, 0.97
TRIM_DB, PRE_S, POST_S, FADE_IN_S, FADE_OUT_S, FRAME_S = -45.0, 0.030, 0.080, 0.005, 0.025, 0.040
VOICED_REL_DB, TARGET_RMS_DB, PEAK_LIMIT_DB, EAR_PAD_S, MAX_SILENCE_S = -25.0, -21.0, -1.5, 0.400, 1.2
MIN_FREE_VRAM_MIB, VRAM_WAIT_MAX_S, VRAM_POLL_S = int(6.5 * 1024), 3600, 5
EXIT_TIME_LIMIT, MAX_REJECTED_PRINT = 5, 15

LITERAL_REPLS = (("+60°", "plus sixty degrees"), ("-60°", "minus sixty degrees"),
                 ("130 Hz", "one hundred thirty hertz"), ("0.1 Hz", "zero point one hertz"))
WORD_REPLS = (("3D", "three D"), ("24h", "twenty four hour"), ("CCW", "counterclockwise"), ("CW", "clockwise"),
              ("Kp", "K P"), ("mHRA", "M H R A"), ("DistEn", "dist N"), ("I M F B z", "I M F B Z"), ("R M S S D", "R M S S D"))
LETTER_ABBRS = "ECG MCG HVMB HEP DNA MBD CGSA PRSA SQI PPG ARX RQA MSE DDFA CIMVA HRF VCG SCG PEP DSP QRS LV RV AV HRV OPM".split()
_WORD_PATS = tuple((re.compile(rf"\b{re.escape(s)}\b"), d) for s, d in WORD_REPLS) + tuple(
    (re.compile(rf"\b{re.escape(a)}\b"), " ".join(a)) for a in LETTER_ABBRS
)
_HYPHEN_RE = re.compile(r"(?:(?<=\b[A-Z] [A-Z])-)|(?:-(?=[A-Z](?: [A-Z]){1,}\b))")

def configure_runtime() -> None:
    torch.set_num_threads(4)
    if sys.platform != "win32":
        return
    try:
        import psutil
        psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    except ImportError:
        try:
            import ctypes
            k32 = ctypes.windll.kernel32
            k32.GetCurrentProcess.restype = ctypes.c_void_p
            k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
            k32.SetPriorityClass(k32.GetCurrentProcess(), 0x00004000)
        except Exception:
            pass
    except Exception:
        pass

def clock_words(m: re.Match[str]) -> str:
    """5:00 is read as "five minutes", 0:30 as "thirty seconds"."""
    parts = [f"{n} {unit}{'' if n == 1 else 's'}" for n, unit in ((int(m.group(1)), "minute"), (int(m.group(2)), "second")) if n]
    return " and ".join(parts) or "0 seconds"

def spoken(text: str, role: str | None = None) -> str:
    out = text.strip()
    if not out:
        return out
    out = re.sub(r"\b(\d+):(\d\d)\b", clock_words, out)
    for src, dst in LITERAL_REPLS:
        out = out.replace(src, dst)
    for pat, repl in ((r"\s*&\s*", " and "), (r"\s*·\s*", ", "), (r"\s*\(\s*", ", "), (r"\s*\)\s*", ", ")):
        out = re.sub(pat, repl, out)
    for pat, repl in _WORD_PATS:
        out = pat.sub(repl, out)
    out = _HYPHEN_RE.sub(" ", out)
    for pat, repl in ((r"\s+", " "), (r"\s+([,.;:!?])", r"\1"), (r"(,\s*){2,}", ", "), (r",\s*([.;!?])", r"\1"), (r"^,\s*", "")):
        out = re.sub(pat, repl, out).strip()
    low = text.strip().lower()
    if (role == "lead" and not re.search(r"[.!?]$", out)) or (role == "number" and bool(low) and low != "minus" and not low.startswith("point ")):
        out = re.sub(r"[,:;]+$", "", out).rstrip() + ","
    return out

def _build_number_map() -> dict[str, str]:
    ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
    tens = ["", ""] + "twenty thirty forty fifty sixty seventy eighty ninety".split()
    t: dict[str, str] = {"minus": "minus"}
    for n in range(100):
        k = str(n)
        t[k] = t[ones[n] if n < 20 else (tens[n // 10] if n % 10 == 0 else f"{tens[n // 10]} {ones[n % 10]}")] = k
    for i in range(1, 10):
        t[str(i * 100)] = t[f"{ones[i]} hundred"] = str(i * 100)
        t[str(i * 1000)] = t[f"{ones[i]} thousand"] = str(i * 1000)
    for d in range(10):
        t[f"point {d}"] = t[f"point {ones[d]}"] = f"point {d}"
    return t

NUMBER_WORD_MAP = _build_number_map()

def normalize_number(raw: str, ear: hear.Ear) -> str:
    s = re.sub(r"[,;!?]+$", "", re.sub(r"(?<=\d),(?=\d)", "", raw.strip().lower())).strip()
    if s.endswith(".") and len(s) > 1:
        s = s[:-1].strip()
    if s == "-":
        return "minus"
    m = re.fullmatch(r"\.(\d)", s)
    if m:
        return f"point {m.group(1)}"
    compact = re.sub(r"[\s\-]+", " ", s).strip()
    if compact in NUMBER_WORD_MAP:
        return NUMBER_WORD_MAP[compact]
    normed = re.sub(r"[\s\-]+", " ", ear.norm(s)).strip()
    return NUMBER_WORD_MAP.get(normed, normed)

def clean_take(audio: np.ndarray, sr: int) -> np.ndarray:
    x = np.asarray(audio, dtype=np.float32)
    x = x.mean(axis=-1) if x.ndim > 1 else x
    if x.size == 0 or not np.all(np.isfinite(x)):
        return x
    x = (x - float(np.mean(x, dtype=np.float64))).astype(np.float32)
    peak = float(np.max(np.abs(x)))
    if peak <= 1e-9:
        return np.zeros(0, dtype=np.float32)
    voiced = np.flatnonzero(np.abs(x) >= peak * (10.0 ** (TRIM_DB / 20.0)))
    if voiced.size == 0:
        return np.zeros(0, dtype=np.float32)
    orig_len, pre, post = x.size, int(round(PRE_S * sr)), int(round(POST_S * sr))
    first, last = int(voiced[0]), int(voiced[-1])
    x = x[max(0, first - pre) : min(orig_len, last + 1 + post)].copy()
    x = (x - float(np.mean(x, dtype=np.float64))).astype(np.float32)
    pad_l, pad_r = max(0, pre - first), max(0, (last + 1 + post) - orig_len)
    if pad_l or pad_r:
        x = np.concatenate([np.zeros(pad_l, np.float32), x, np.zeros(pad_r, np.float32)])
    fi, fo = min(int(round(FADE_IN_S * sr)), x.size), min(int(round(FADE_OUT_S * sr)), x.size)
    if fi > 1:
        x[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    if fo > 1:
        x[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    flen = max(1, int(round(FRAME_S * sr)))
    nf = x.size // flen
    frms = np.sqrt(np.mean(x[: nf * flen].reshape(nf, flen).astype(np.float64) ** 2, axis=1)) if nf > 0 else np.array([float(np.sqrt(np.mean(x.astype(np.float64) ** 2)))])
    max_rms = float(np.max(frms))
    if max_rms > 1e-9:
        vf = frms[frms >= max_rms * (10.0 ** (VOICED_REL_DB / 20.0))]
        gain = (10.0 ** (TARGET_RMS_DB / 20.0)) / float(np.sqrt(np.mean((vf if vf.size else frms) ** 2)))
        cur_peak, plim = float(np.max(np.abs(x))), 10.0 ** (PEAK_LIMIT_DB / 20.0)
        gain = min(gain, plim / cur_peak) if cur_peak > 0.0 else gain
        x = (x * float(gain)).astype(np.float32)
    return x

def max_internal_silence_sec(audio: np.ndarray, sr: int) -> float:
    if audio.size == 0 or not np.all(np.isfinite(audio)):
        return 0.0
    peak = float(np.max(np.abs(audio)))
    if peak <= 1e-9:
        return float(audio.size / sr)
    hop = max(1, int(round(0.010 * sr)))
    nb = audio.size // hop
    if nb == 0:
        return 0.0
    silent = np.max(np.abs(audio[: nb * hop].reshape(nb, hop)), axis=1) < peak * (10.0 ** (TRIM_DB / 20.0))
    vidx = np.flatnonzero(~silent)
    if vidx.size < 2:
        return 0.0
    best = cur = 0
    for s in silent[vidx[0] : vidx[-1] + 1]:
        cur = cur + 1 if s else 0
        best = max(best, cur)
    return best * (hop / sr)

def calc_max_tokens(max_chars: int) -> int: return math.ceil(CODEC_HZ * (1.0 + 0.13 * max_chars * 1.25))

# Words that sound the same: the checker can only guess the spelling, so either one is right.
SAME_SOUND = {"wait": "weight", "waits": "weights", "brake": "break", "won": "1", "too": "to", "two": "2", "for": "4", "four": "4",
              "modeled": "mottled", "suite": "sweet", "hertz": "hz"}


def wrong_words(want: str, got: str, ear: hear.Ear) -> list[str]:
    """Words left out, added or swapped. A long line can lose a "not" and still score well by letters."""
    def words(t: str) -> list[str]:
        return [SAME_SOUND.get(w, w) for w in (x.strip(".") for x in ear.norm(same_sound(t)).split()) if w]
    a, b = words(want), words(got)
    out: list[str] = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        x, y = "".join(a[i1:i2]), "".join(b[j1:j2])
        if op != "equal" and difflib.SequenceMatcher(None, x, y).ratio() < 0.75:
            out.append(f"{' '.join(a[i1:i2]) or '-'} > {' '.join(b[j1:j2]) or '-'}")
    return out


def same_sound(t: str) -> str:
    t = re.sub(r"\b(?:[A-Z] )+[A-Z]\b", lambda m: m.group(0).replace(" ", ""), t)  # O P M is heard as OPM
    return re.sub(r"[A-Za-z]+", lambda m: SAME_SOUND.get(m.group(0).lower(), m.group(0)), t)


def decode_one_at_a_time(tts: Any) -> None:
    """Turning a whole batch into sound at once spills out of a 12 GB card and slows everything down."""
    tok = tts.model.speech_tokenizer
    whole = tok.decode
    def decode(encoded: Any) -> tuple[list[np.ndarray], int]:
        if not isinstance(encoded, list): return whole(encoded)
        wavs, sr = [], 24000
        for e in encoded:
            w, sr = whole([e])
            wavs.extend(w)
        return wavs, sr
    tok.decode = decode


def evaluate_take(role: str, spoken_text: str, raw_audio: np.ndarray, cleaned: np.ndarray, sr: int, heard: str, ear: hear.Ear, max_tokens: int, raw_nan: bool = False) -> tuple[bool, float, float, list[str]]:
    if raw_nan or not bool(np.all(np.isfinite(raw_audio))) or not bool(np.all(np.isfinite(cleaned))):
        return False, 0.0, 0.0, ["nan"]
    if raw_audio.size == 0 or cleaned.size == 0:
        return False, 0.0, 0.0, ["empty"]
    reasons: list[str] = []
    if max_tokens > 0 and (raw_audio.size / sr) >= RAN_ON_RATIO * (max_tokens / CODEC_HZ):
        reasons.append("ran_on")
    dur, n_chars = float(cleaned.size / sr), len(spoken_text)
    max_dur, min_dur = 0.55 + 0.13 * n_chars, 0.025 * n_chars
    if dur > max_dur: reasons.append(f"too_long ({dur:.2f}s > {max_dur:.2f}s)")
    if dur < min_dur: reasons.append(f"too_short ({dur:.2f}s < {min_dur:.2f}s)")
    gap = max_internal_silence_sec(cleaned, sr)
    if gap > MAX_SILENCE_S: reasons.append(f"internal_silence ({gap:.2f}s > {MAX_SILENCE_S:.2f}s)")
    if role == "number":
        wc, gc_ = normalize_number(spoken_text, ear), normalize_number(heard, ear)
        if wc == gc_ and wc != "":
            sc = 1.0
        else:
            sc = min(0.99, difflib.SequenceMatcher(None, wc.replace(" ", ""), gc_.replace(" ", "")).ratio())
            reasons.append(f"number_mismatch (want={wc!r}, got={gc_!r})")
    else:
        sc, min_sc = float(ear.score(same_sound(spoken_text), same_sound(heard))), (0.92 if role == "sentence" else 0.85)
        if sc < min_sc: reasons.append(f"score ({sc:.3f} < {min_sc:.2f})")
        bad = wrong_words(spoken_text, heard, ear)
        if bad: reasons.append(f"words ({'; '.join(bad[:3])})")
    return len(reasons) == 0, sc, dur, reasons

@contextmanager
def atomic_write_path(dst: Path) -> Iterator[Path]:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.parent / f".{dst.name}.{os.getpid()}.tmp"
    try:
        yield tmp
        os.replace(tmp, dst)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise

def write_mp3(audio: np.ndarray, sr: int, dst: Path) -> None:
    with atomic_write_path(dst) as tmp:
        cmd = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(int(sr)),
            "-ac", "1", "-i", "pipe:0", "-vn", "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame",
            "-b:a", "64k", "-map_metadata", "-1", "-id3v2_version", "0", "-f", "mp3", str(tmp),
        ]
        proc = subprocess.run(cmd, input=np.ascontiguousarray(audio, "<f4").tobytes(), stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=False)
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg failed ({proc.returncode}) for {dst.name}: {proc.stderr.decode('utf-8', 'replace').strip()}")

def write_wav(audio: np.ndarray, sr: int, dst: Path) -> None:
    with atomic_write_path(dst) as tmp: sf.write(str(tmp), audio, int(sr), subtype="PCM_16", format="WAV")

def read_mono_wav(path: Path) -> tuple[np.ndarray, int]:
    audio, sr = sf.read(str(path), dtype="float32")
    return np.asarray(audio.mean(axis=-1) if audio.ndim > 1 else audio, dtype=np.float32), int(sr)

def write_json(path: Path, data: Any) -> None:
    with atomic_write_path(path) as tmp: tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

def load_work_state(path: Path) -> dict[str, dict[str, Any]]:
    if not path.is_file(): return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    return {e["id"]: e for e in raw if isinstance(e, dict) and "id" in e} if isinstance(raw, list) else ({k: v for k, v in raw.items() if isinstance(v, dict)} if isinstance(raw, dict) else {})

def save_voice_state(work_dir: Path, voice: str, state: dict[str, dict[str, Any]], clip_order: list[str]) -> None:
    idx = {cid: i for i, cid in enumerate(clip_order)}
    ordered = sorted(state.values(), key=lambda e: (idx.get(e["id"], 10**9), e["id"]))
    write_json(work_dir / f"{voice}.json", ordered)
    review = [{"id": e["id"], "text": e.get("text", ""), "spoken": e.get("spoken", ""), "heard": e.get("heard", ""),
               "score": e.get("score", 0.0), "reasons": e.get("reasons", []), "attempts": e.get("rejected", [])}
              for e in ordered if not e.get("passed", False)]
    write_json(work_dir / f"{voice}-review.json", review)

def free_cuda() -> None:
    gc.collect()
    if torch.cuda.is_available(): torch.cuda.empty_cache()

def past_deadline(deadline: float | None) -> bool: return deadline is not None and time.monotonic() >= deadline

def is_cuda_oom(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return isinstance(exc, torch.cuda.OutOfMemoryError) or ("out of memory" in msg and any(k in msg for k in ("cuda", "cublas", "cudnn")))

def wait_for_vram(deadline: float | None = None) -> bool:
    gpu_idx = os.environ.get("CUDA_VISIBLE_DEVICES", "0").split(",")[0].strip() or "0"
    start, last_log = time.monotonic(), -60.0
    while True:
        if past_deadline(deadline): return False
        proc = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits", "-i", gpu_idx], capture_output=True, text=True, check=False)
        if proc.returncode != 0: raise RuntimeError(f"nvidia-smi failed: {proc.stderr.strip()}")
        free_mib = int(float(proc.stdout.strip().splitlines()[0].strip()))
        if free_mib >= MIN_FREE_VRAM_MIB:
            if last_log >= 0: print(f"GPU ready: {free_mib} MiB free.", flush=True)
            return True
        elapsed = time.monotonic() - start
        if elapsed >= VRAM_WAIT_MAX_S:
            raise TimeoutError(f"Timed out after {int(elapsed)}s waiting for {MIN_FREE_VRAM_MIB} MiB free VRAM ({free_mib} MiB free).")
        if elapsed - last_log >= 60.0:
            print(f"Waiting for GPU VRAM: {free_mib} / {MIN_FREE_VRAM_MIB} MiB free ({int(elapsed)}s / {VRAM_WAIT_MAX_S}s)...", flush=True)
            last_log = elapsed
        sleep_s = VRAM_POLL_S if deadline is None else min(VRAM_POLL_S, max(0.0, deadline - time.monotonic()))
        if sleep_s <= 0.0: return False
        time.sleep(sleep_s)

def checked_attempts(entry: dict[str, Any] | None) -> set[int]:
    return {int(r["attempt"]) for r in (entry or {}).get("rejected", []) if isinstance(r, dict) and "attempt" in r}

def is_clip_done(entry: dict[str, Any] | None, clip: dict[str, str], mp3_path: Path) -> bool:
    if entry is None or entry.get("spoken") != clip["spoken"] or not (mp3_path.is_file() and mp3_path.stat().st_size > 0):
        return False
    return entry.get("passed") is True or len(checked_attempts(entry)) >= MAX_ATTEMPTS

def update_state(
    state: dict[str, dict[str, Any]], clip: dict[str, str], attempt: int, passed: bool,
    heard: str, score: float, seconds: float, reasons: list[str], has_audio: bool,
) -> None:
    cid, prev = clip["id"], state.get(clip["id"])
    rejected = list(prev.get("rejected", [])) if prev else []
    if not passed:
        by_att = {int(r["attempt"]): r for r in rejected if isinstance(r, dict) and "attempt" in r}
        by_att[int(attempt)] = {"attempt": int(attempt), "heard": heard, "score": round(float(score), 4), "reasons": list(reasons)}
        rejected = [by_att[k] for k in sorted(by_att)]
    pr = prev.get("reasons", []) if prev else []
    replace = (
        passed or prev is None or prev.get("passed") is True or prev.get("spoken") != clip["spoken"]
        or not prev.get("best_attempt")
        or (has_audio, float(score), -len(reasons)) > ("nan" not in pr and "empty" not in pr, float(prev.get("score", 0.0)), -len(pr))
    )
    if replace:
        state[cid] = {
            "id": cid, "text": clip["text"], "spoken": clip["spoken"], "heard": heard,
            "score": round(float(score), 4), "seconds": round(float(seconds), 3),
            "attempts": max(int(attempt), int(prev.get("attempts", 0)) if prev else 0),
            "best_attempt": int(attempt), "passed": bool(passed),
            "reasons": [] if passed else list(reasons), "rejected": rejected,
        }
    else:
        assert prev is not None
        prev["attempts"], prev["rejected"] = max(int(attempt), int(prev.get("attempts", 0))), rejected

def run_tts_phase(
    voice: str, attempt: int, to_gen: list[dict[str, str]], attempt_dir: Path,
    take_index: dict[str, Any], base_dir: Path, ref_audio: np.ndarray, ref_sr: int,
    tts_bs: int, deadline: float | None,
) -> tuple[bool, int]:
    if not wait_for_vram(deadline): return True, tts_bs
    tts: Any = None
    prompt: Any = None
    try:
        from qwen_tts import Qwen3TTSModel
        torch.cuda.set_per_process_memory_fraction(0.75)  # an error is better than spilling into system memory
        tts = Qwen3TTSModel.from_pretrained(str(base_dir), device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
        decode_one_at_a_time(tts)
        prompt = tts.create_voice_clone_prompt(ref_audio=(ref_audio, ref_sr), ref_text=voices.REF)
        idx = 0
        while idx < len(to_gen):
            if past_deadline(deadline): return True, tts_bs
            t0, sub = time.monotonic(), to_gen[idx : idx + tts_bs]
            max_tok, texts = calc_max_tokens(max(len(c["spoken"]) for c in sub)), [c["spoken"] for c in sub]
            seed = int(zlib.crc32(f"{voice}:{attempt}:{sub[0]['id']}".encode("utf-8")) & 0x7FFFFFFF)
            torch.manual_seed(seed)
            if torch.cuda.is_available(): torch.cuda.manual_seed_all(seed)
            retry_oom = False
            try:
                with torch.inference_mode():
                    wavs, sr = tts.generate_voice_clone(text=texts, language=["English"] * len(texts), voice_clone_prompt=prompt, max_new_tokens=max_tok)
            except RuntimeError as exc:
                if is_cuda_oom(exc) and tts_bs > 1: retry_oom = True
                else: raise
            if retry_oom:
                free_cuda()
                tts_bs = max(1, tts_bs // 2)
                print(f"[{voice}] CUDA OOM during TTS; halving batch size to {tts_bs}.", flush=True)
                continue
            wavs_list = [wavs] if (isinstance(wavs, np.ndarray) or torch.is_tensor(wavs)) and wavs.ndim == 1 else list(wavs)
            if len(wavs_list) != len(sub): raise RuntimeError(f"TTS returned {len(wavs_list)} wavs for {len(sub)} texts.")
            for clip, w in zip(sub, wavs_list):
                arr = w.detach().float().cpu().numpy() if torch.is_tensor(w) else np.asarray(w, dtype=np.float32)
                arr = arr.mean(axis=-1) if arr.ndim > 1 else arr
                is_nan = not bool(np.all(np.isfinite(arr)))
                write_wav(np.zeros(1, np.float32) if is_nan else np.clip(arr.astype(np.float32, copy=False), -1.0, 1.0), int(sr), attempt_dir / f"{clip['id']}.wav")
                take_index[clip["id"]] = {"spoken": clip["spoken"], "max_tokens": max_tok, **({"nan": True} if is_nan else {})}
            del wavs, wavs_list
            write_json(attempt_dir / "index.json", take_index)
            idx += len(sub)
            print(f"[{voice}] att {attempt}/{MAX_ATTEMPTS} tts {idx}/{len(to_gen)} (bs={len(sub)}, max_tok={max_tok}) | {time.monotonic() - t0:.1f}s", flush=True)
        return False, tts_bs
    finally:
        del prompt, tts
        free_cuda()

def run_ear_phase(
    voice: str, attempt: int, ordered: list[dict[str, str]], clips: list[dict[str, str]],
    attempt_dir: Path, take_index: dict[str, Any], whisper_dir: Path, voice_out: Path,
    work_dir: Path, state: dict[str, dict[str, Any]], clip_order: list[str],
    ear_bs: int, deadline: float | None,
) -> tuple[bool, list[dict[str, str]], int]:
    if not wait_for_vram(deadline): return True, [], ear_bs
    ear: hear.Ear | None = None
    next_failed, rejected_log, stopped = [], [], False
    try:
        ear = hear.Ear("cuda", whisper_dir)
        eidx = 0
        while eidx < len(ordered):
            if past_deadline(deadline):
                stopped = True
                break
            t0, chunk = time.monotonic(), ordered[eidx : eidx + ear_bs]
            loaded = [(take_index.get(c["id"], {}), *read_mono_wav(attempt_dir / f"{c['id']}.wav")) for c in chunk]
            cleans = [np.zeros(0, np.float32) if m.get("nan") else clean_take(r, sr) for m, r, sr in loaded]
            batch_sr = loaded[0][2] if loaded else 24000
            pad = np.zeros(int(round(EAR_PAD_S * batch_sr)), dtype=np.float32)
            vidx = [i for i, a in enumerate(cleans) if a.size > 0 and bool(np.all(np.isfinite(a)))]
            padded, heard_list, pidx = [np.concatenate([pad, cleans[i], pad]) for i in vidx], [""] * len(chunk), 0
            while pidx < len(padded):
                sub, retry_oom = padded[pidx : pidx + ear_bs], False
                try:
                    texts = ear.hear(sub, batch_sr)
                except RuntimeError as exc:
                    if is_cuda_oom(exc) and ear_bs > 1: retry_oom = True
                    else: raise
                if retry_oom:
                    free_cuda()
                    ear_bs = max(1, ear_bs // 2)
                    print(f"[{voice}] CUDA OOM during Ear; halving batch size to {ear_bs}.", flush=True)
                    continue
                for off, text in enumerate(texts): heard_list[vidx[pidx + off]] = text
                pidx += len(sub)
            for clip, (meta, raw_a, clip_sr), clean_a, heard_t in zip(chunk, loaded, cleans, heard_list):
                is_nan, max_tok = bool(meta.get("nan", False)), int(meta.get("max_tokens") or calc_max_tokens(len(clip["spoken"])))
                passed, sc, dur, reasons = evaluate_take(clip["role"], clip["spoken"], raw_a, clean_a, clip_sr, heard_t, ear, max_tok, is_nan)
                has_audio = (not is_nan) and clean_a.size > 0 and bool(np.all(np.isfinite(clean_a)))
                if passed and has_audio:
                    write_mp3(clean_a, clip_sr, voice_out / f"{clip['id']}.mp3")
                else:
                    next_failed.append(clip)
                    rejected_log.append((clip["id"], clip["spoken"], heard_t, reasons))
                update_state(state, clip, attempt, passed and has_audio, heard_t, sc, dur, reasons, has_audio)
            save_voice_state(work_dir, voice, state, clip_order)
            eidx += len(chunk)
            passed_n = sum(1 for c in clips if state.get(c["id"], {}).get("passed") is True)
            print(f"[{voice}] att {attempt}/{MAX_ATTEMPTS} ear {eidx}/{len(ordered)} ({len(chunk)} clips) | passed {passed_n}/{len(clips)} | {time.monotonic() - t0:.1f}s", flush=True)
    finally:
        del ear
        free_cuda()
    if rejected_log:
        shown = rejected_log[:MAX_REJECTED_PRINT]
        print(f"[{voice}] att {attempt}/{MAX_ATTEMPTS} rejected {len(rejected_log)} clips (showing {len(shown)}):", flush=True)
        for cid, wanted, heard_t, reasons in shown:
            print(f"  {cid} | want={wanted!r} | heard={heard_t!r} | reasons={', '.join(reasons)}", flush=True)
    return stopped, next_failed, ear_bs

def maybe_cleanup_takes(work_dir: Path, voice: str, state: dict[str, dict[str, Any]], clips: list[dict[str, str]]) -> None:
    takes_dir = work_dir / "takes" / voice
    if takes_dir.exists() and all(state.get(c["id"], {}).get("passed") is True for c in clips) and not any(not e.get("passed", False) for e in state.values()):
        shutil.rmtree(takes_dir, ignore_errors=True)

def record_voice(
    voice: str, clips: list[dict[str, str]], base_dir: Path, whisper_dir: Path,
    refs_dir: Path, work_dir: Path, out_dir: Path, deadline: float | None,
) -> bool:
    voice_out = out_dir / voice
    voice_out.mkdir(parents=True, exist_ok=True)
    clip_order, state, pending = [c["id"] for c in clips], load_work_state(work_dir / f"{voice}.json"), []
    for clip in clips:
        cid, entry = clip["id"], state.get(clip["id"])
        if is_clip_done(entry, clip, voice_out / f"{cid}.mp3"):
            continue
        if entry is not None and (entry.get("spoken") != clip["spoken"] or entry.get("passed") is True or len(checked_attempts(entry)) >= MAX_ATTEMPTS):
            state.pop(cid, None)
        pending.append(clip)
    if not pending:
        save_voice_state(work_dir, voice, state, clip_order)
        maybe_cleanup_takes(work_dir, voice, state, clips)
        return False
    ref_path = refs_dir / f"{voice}.wav"
    if not ref_path.is_file():
        raise FileNotFoundError(f"Reference audio not found: {ref_path}")
    ref_audio, ref_sr = read_mono_wav(ref_path)
    tts_bs, ear_bs = TTS_BS, EAR_BS
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if not pending:
            break
        if past_deadline(deadline):
            return True
        already = [c for c in pending if attempt in checked_attempts(state.get(c["id"]))]
        active = [c for c in pending if attempt not in checked_attempts(state.get(c["id"]))]
        if not active:
            pending = already
            continue
        ordered = sorted(active, key=lambda c: (len(c["spoken"]), c["id"]))
        attempt_dir = work_dir / "takes" / voice / str(attempt)
        idx_file = attempt_dir / "index.json"
        raw_idx = json.loads(idx_file.read_text(encoding="utf-8")) if idx_file.is_file() else {}
        take_index: dict[str, Any] = raw_idx if isinstance(raw_idx, dict) else {}
        to_gen = [
            c for c in ordered
            if not (isinstance(take_index.get(c["id"]), dict) and take_index[c["id"]].get("spoken") == c["spoken"]
                    and (attempt_dir / f"{c['id']}.wav").is_file() and (attempt_dir / f"{c['id']}.wav").stat().st_size > 0)
        ]
        if len(ordered) > len(to_gen):
            print(f"[{voice}] att {attempt}/{MAX_ATTEMPTS}: reusing {len(ordered) - len(to_gen)}/{len(ordered)} saved takes.", flush=True)
        if to_gen:
            stopped, tts_bs = run_tts_phase(voice, attempt, to_gen, attempt_dir, take_index, base_dir, ref_audio, ref_sr, tts_bs, deadline)
            if stopped:
                return True
        if past_deadline(deadline):
            return True
        stopped, next_failed, ear_bs = run_ear_phase(
            voice, attempt, ordered, clips, attempt_dir, take_index, whisper_dir, voice_out, work_dir, state, clip_order, ear_bs, deadline,
        )
        if stopped:
            return True
        pending = already + next_failed
    if pending:
        for clip in pending:
            best_att = (state.get(clip["id"]) or {}).get("best_attempt")
            wav_path = work_dir / "takes" / voice / str(best_att) / f"{clip['id']}.wav" if best_att else None
            if wav_path and wav_path.is_file():
                raw_a, sr = read_mono_wav(wav_path)
                clean_a = clean_take(raw_a, sr)
                if clean_a.size > 0 and bool(np.all(np.isfinite(clean_a))):
                    write_mp3(clean_a, sr, voice_out / f"{clip['id']}.mp3")
        save_voice_state(work_dir, voice, state, clip_order)
    maybe_cleanup_takes(work_dir, voice, state, clips)
    return False

def print_voice_summary(voice: str, clips: list[dict[str, str]], work_dir: Path, out_dir: Path) -> int:
    voice_out, state = out_dir / voice, load_work_state(work_dir / f"{voice}.json")
    passed = review = missing = total_bytes = 0
    total_sec = 0.0
    for clip in clips:
        mp3, entry = voice_out / f"{clip['id']}.mp3", state.get(clip["id"])
        exists = mp3.is_file() and mp3.stat().st_size > 0
        total_bytes += mp3.stat().st_size if exists else 0
        missing += 0 if exists else 1
        total_sec += float(entry.get("seconds", 0.0)) if entry else 0.0
        passed, review = (passed + 1, review) if (entry and entry.get("passed") is True and exists) else (passed, review + 1)
    print(f"Summary [{voice}]: clips={len(clips)} passed={passed} review={review} audio={total_sec / 60.0:.2f} min size={total_bytes / 1048576.0:.2f} MB" + (f" missing={missing}" if missing else ""), flush=True)
    return missing

def main(argv: list[str] | None = None) -> int:
    configure_runtime()
    p = argparse.ArgumentParser(description="Record every clip in every voice for The HeArt App.")
    for flag, desc in (("--clips", "Path to clips.json."), ("--models", "Dir containing Base (Qwen3-TTS)."), ("--whisper", "Local Whisper model or HF cache dir."),
                       ("--refs", "Dir containing <voice>.wav files."), ("--work", "Dir for work state and takes."), ("--out", "Output dir for MP3s.")):
        p.add_argument(flag, required=True, help=desc)
    p.add_argument("--voices", default=None, help="Optional comma-separated subset of voices.")
    p.add_argument("--only", default=None, help="Optional comma-separated subset of clip IDs.")
    p.add_argument("--minutes", type=float, default=None, help="Stop cleanly between batches after N minutes (exit 5).")
    args = p.parse_args(argv)
    models_dir, whisper_dir, refs_dir, work_dir, out_dir = Path(args.models), Path(args.whisper), Path(args.refs), Path(args.work), Path(args.out)
    raw_clips = json.loads(Path(args.clips).read_text(encoding="utf-8"))
    if not isinstance(raw_clips, list):
        raise ValueError("clips.json must be a JSON array of {id, text, role}.")
    clips = [{"id": str(x["id"]), "text": str(x["text"]), "role": str(x["role"]), "spoken": spoken(str(x["text"]), str(x["role"]))} for x in raw_clips]
    if args.only:
        only_ids = [x.strip() for x in args.only.split(",") if x.strip()]
        unknown = [cid for cid in only_ids if cid not in {c["id"] for c in clips}]
        if unknown:
            raise ValueError(f"Unknown clip IDs in --only: {', '.join(unknown)}")
        only_set = set(only_ids)
        clips = [c for c in clips if c["id"] in only_set]
    selected = [v.strip() for v in args.voices.split(",") if v.strip()] if args.voices else list(voices.VOICES.keys())
    unknown_v = [v for v in selected if v not in voices.VOICES]
    if unknown_v:
        raise ValueError(f"Unknown voices in --voices: {', '.join(unknown_v)}")
    needs_gpu = any(
        not is_clip_done(st.get(c["id"]), c, out_dir / v / f"{c['id']}.mp3")
        for v in selected for st in (load_work_state(work_dir / f"{v}.json"),) for c in clips
    )
    stopped = False
    if needs_gpu:
        base_dir = models_dir / "Base" if (models_dir / "Base").exists() else models_dir
        if not (base_dir / "config.json").is_file():
            raise FileNotFoundError(f"Qwen3-TTS Base model directory not found under: {models_dir}")
        hear.resolve_whisper_dir(whisper_dir)
        deadline = time.monotonic() + args.minutes * 60.0 if args.minutes is not None and args.minutes > 0 else None
        for v in selected:
            stopped = record_voice(v, clips, base_dir, whisper_dir, refs_dir, work_dir, out_dir, deadline)
            if stopped:
                print(f"Reached --minutes limit ({args.minutes} min); stopping cleanly.", flush=True)
                break
    total_missing = sum(print_voice_summary(v, clips, work_dir, out_dir) for v in selected)
    return EXIT_TIME_LIMIT if stopped else (0 if total_missing == 0 else 1)

if __name__ == "__main__":
    raise SystemExit(main())
