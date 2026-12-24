"""Benchmarks local text-to-speech engines for GENESIS's voices, on lines people really said.

  D:/ai-tools/genesis-voice/.venv/Scripts/python.exe tools/voice/bench.py <talks.json> <outdir> [--threads 4] [--lines 24]

For each engine and voice: how long until audio can start, how fast it synthesizes (seconds of speech per second of
work, single request), peak memory, CPU time, and how intelligible it is: Whisper (faster-whisper, run here on the CPU)
transcribes each clip and the word error rate is taken over ordinary words (names, which no recognizer knows, are
left out of the rate and checked for consistency apart). It writes the clips, a report (bench.json, bench.md) and a
listening page (listen.html) so the quality can be judged by ear as well.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import wave
from pathlib import Path

os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")  # the GTX 1050 is the model's; it also proved unstable under CUDA
os.environ.setdefault("HF_HOME", "D:/ai-tools/genesis-voice/hf")
os.environ.setdefault("HF_HUB_OFFLINE", "1")

import numpy as np
import psutil
import soundfile as sf

args = sys.argv[1:]
talks_path, out = Path(args[0]), Path(args[1])
opt = lambda k, d: args[args.index(k) + 1] if k in args else d
THREADS, NLINES = int(opt("--threads", "4")), int(opt("--lines", "24"))
out.mkdir(parents=True, exist_ok=True)
proc = psutil.Process()

# ── the lines: spoken lines from a real-model hour, varied in length ──────────
R = json.loads(talks_path.read_text(encoding="utf8"))
lines = []
for c in R["convs"]:
    for l in c.get("lines", []):
        t = l.get("txt", "").strip()
        if 3 <= len(t.split()) <= 40 and t not in lines:
            lines.append(t)
lines.sort(key=len)
step = max(1, len(lines) // NLINES)
LINES = lines[::step][:NLINES]
NAMES = sorted({w for c in R["convs"] for l in c.get("lines", []) for w in re.findall(r"\b[A-Z][a-z]+\b", l.get("txt", ""))})

WORD = re.compile(r"[a-z']+")
COMMON = None


def words(s: str) -> list[str]:
    return WORD.findall(s.lower().replace("’", "'"))


def wer(ref: str, hyp: str, skip: set[str]) -> tuple[int, int]:
    r = [w for w in words(ref) if w not in skip]
    h = [w for w in words(hyp) if w not in skip]
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1]))
            prev, d[j] = d[j], cur
    return d[len(h)], len(r)


# ── engines ───────────────────────────────────────────────────────────────────
import torch

torch.set_num_threads(THREADS)


class Kokoro:
    name, sr = "kokoro-82m", 24000

    def __init__(self):
        from kokoro import KModel, KPipeline
        t = time.perf_counter()
        self.model = KModel(repo_id="hexgrad/Kokoro-82M").eval()
        self.pipes = {"a": KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M", model=self.model), "b": KPipeline(lang_code="b", repo_id="hexgrad/Kokoro-82M", model=self.model)}
        self.load = time.perf_counter() - t

    def say(self, text: str, voice: str, speed=1.0):
        """Yields audio chunk by chunk (the pipeline splits long text), so the first can play while the rest is made."""
        pipe = self.pipes[voice[0]]
        for r in pipe(text, voice=voice, speed=speed):
            yield r.audio.numpy() if hasattr(r.audio, "numpy") else np.asarray(r.audio), r.phonemes

    def phonemes(self, text: str, voice: str) -> str:
        return self.pipes[voice[0]].g2p(text)[0]  # misaki: (phonemes, tokens)


sys.path.insert(0, str(Path(__file__).parent))
from kokoro_onnx import KokoroOnnx


class KOnnx:
    def __init__(self, variant: str):
        t = time.perf_counter()
        self.k = KokoroOnnx(variant, THREADS); self.sr = 24000
        self.load = time.perf_counter() - t

    def say(self, text: str, voice: str, speed=1.0):
        yield from self.k.say(text, self.k.blend([[voice, 1]]), voice[0], speed)


class Piper:
    name, sr = "piper", 22050

    def __init__(self, path: str):
        from piper import PiperVoice
        t = time.perf_counter()
        self.v = PiperVoice.load(path)
        self.sr = self.v.config.sample_rate
        self.load = time.perf_counter() - t

    def say(self, text: str, speaker: int | None = None, speed=1.0):
        from piper import SynthesisConfig
        cfg = SynthesisConfig(speaker_id=speaker, length_scale=1 / speed)
        for ch in self.v.synthesize(text, syn_config=cfg):
            yield ch.audio_float_array, ""


# ── the run ───────────────────────────────────────────────────────────────────
from faster_whisper import WhisperModel

# Whisper small.en (MIT): transcribing is done after all synthesis, so it does not disturb the timings
WHISPER = opt("--whisper", "Systran/faster-whisper-small.en")
skip = {n.lower() for n in NAMES}

PIPER = "D:/ai-tools/genesis-voice/piper/en"
CASES = [
    ("kokoro-82m", "af_heart", None), ("kokoro-82m", "am_michael", None),
    ("kokoro-onnx-q8", "af_heart", None), ("kokoro-onnx-q8", "am_michael", None), ("kokoro-onnx-q8", "bf_emma", None), ("kokoro-onnx-q8", "bm_george", None),
    ("kokoro-onnx-fp32", "af_heart", None), ("kokoro-onnx-fp32", "am_michael", None),
    ("piper", f"{PIPER}/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx", 12), ("piper", f"{PIPER}/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx", 400),
    ("piper", f"{PIPER}/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium.onnx", None),
]
engines: dict[str, object] = {}
rows = []
for kind, voice, spk in CASES:
    rss0 = proc.memory_info().rss
    key = kind if kind.startswith("kokoro") else voice
    if key not in engines:
        engines[key] = Kokoro() if kind == "kokoro-82m" else KOnnx("model_quantized") if kind == "kokoro-onnx-q8" else KOnnx("model") if kind == "kokoro-onnx-fp32" else Piper(voice)
    E = engines[key]
    label = voice if kind.startswith("kokoro") else f"{Path(voice).stem}{'' if spk is None else f'#{spk}'}"
    vdir = out / re.sub(r"[^\w#.-]", "_", f"{kind}-{label}")
    vdir.mkdir(exist_ok=True)
    first, total_t, total_a, errs, n_ref, cpu0, peak = [], 0.0, 0.0, 0, 0, proc.cpu_times(), rss0
    clips = []
    for i, text in enumerate(LINES):
        t0 = time.perf_counter(); f = None; parts = []
        for audio, _ in (E.say(text, voice) if kind.startswith("kokoro") else E.say(text, spk)):
            if f is None: f = time.perf_counter() - t0
            parts.append(np.asarray(audio, dtype=np.float32))
        dt = time.perf_counter() - t0
        a = np.concatenate(parts) if parts else np.zeros(1, np.float32)
        peak = max(peak, proc.memory_info().rss)
        fn = vdir / f"{i:02d}.wav"; sf.write(fn, a, E.sr)
        first.append(f or dt); total_t += dt; total_a += len(a) / E.sr
        clips.append({"i": i, "text": text, "file": str(fn.relative_to(out)).replace("\\", "/"), "sec": round(len(a) / E.sr, 2), "synth": round(dt, 3)})
    cpu1 = proc.cpu_times()
    rows.append({
        "engine": kind, "voice": label, "load_s": round(getattr(E, "load", 0), 2), "lines": len(LINES),
        "first_audio_ms_median": round(1000 * float(np.median(first))), "first_audio_ms_max": round(1000 * max(first)),
        "speed_x_realtime": round(total_a / total_t, 2), "speech_s": round(total_a, 1),
        "cpu_s_per_speech_s": round(((cpu1.user - cpu0.user) + (cpu1.system - cpu0.system)) / total_a, 2) if total_a else 0,
        "peak_rss_mb": round(peak / 2**20), "clips": clips,
    })
    print(f"{kind:11s} {label:42s} first {rows[-1]['first_audio_ms_median']:5d} ms  x{rows[-1]['speed_x_realtime']:5.1f} realtime  rss {rows[-1]['peak_rss_mb']} MB", flush=True)

# intelligibility, once everything is made
asr = WhisperModel(WHISPER, device="cpu", compute_type="int8", cpu_threads=THREADS)
for r in rows:
    errs = n_ref = 0
    for c in r["clips"]:
        segs, _ = asr.transcribe(str(out / c["file"]), language="en", beam_size=1)
        c["heard"] = " ".join(s.text for s in segs).strip()
        e, n = wer(c["text"], c["heard"], skip); errs += e; n_ref += n
    r["wer_pct"] = round(100 * errs / max(1, n_ref), 1)
    print(f"{r['voice']:42s} word error {r['wer_pct']}%", flush=True)

# names: the same name, said in different sentences, gets the same sounds (Kokoro's front end)
K = engines.get("kokoro-82m")
names = {}
if K:
    for n in NAMES[:12]:
        ps = {K.phonemes(s.format(n), "af_heart") for s in ("{} is here.", "I saw {} at the well.", "Then {} said nothing.")}
        names[n] = {"alone": K.phonemes(n, "af_heart"), "in_sentences": sorted(ps)}

(out / "bench.json").write_text(json.dumps({"threads": THREADS, "cpu": "i7-8750H", "lines": LINES, "names": names, "rows": rows}, indent=1), encoding="utf8")
md = ["| Engine | Voice | First audio (median / max) | Speed | CPU s per s of speech | Peak memory | Word error |", "|---|---|---|---|---|---|---|"]
md += [f"| {r['engine']} | {r['voice']} | {r['first_audio_ms_median']} / {r['first_audio_ms_max']} ms | {r['speed_x_realtime']}× real time | {r['cpu_s_per_speech_s']} | {r['peak_rss_mb']} MB | {r['wer_pct']}% |" for r in rows]
(out / "bench.md").write_text("\n".join(md) + "\n", encoding="utf8")
html = ["<!doctype html><meta charset=utf-8><title>GENESIS voices: listening</title><style>body{font:14px system-ui;margin:20px}td{padding:3px 8px;vertical-align:top}audio{height:28px}</style><h2>Listen</h2><table>"]
for i, t in enumerate(LINES):
    html.append(f"<tr><td colspan=9><b>{i}. {t}</b></td></tr><tr>" + "".join(f"<td><small>{r['voice']}</small><br><audio controls preload=none src='{r['clips'][i]['file']}'></audio></td>" for r in rows) + "</tr>")
(out / "listen.html").write_text("\n".join(html) + "</table>", encoding="utf8")
print("\n".join(md))
