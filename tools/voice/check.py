"""Whether the speech of a recorded day can be made out: Whisper (faster-whisper small.en, MIT, on the CPU) writes down
each clip that tools/acceptance-record.mjs kept, and its words are held against the line that was asked for. Names,
which no recognizer knows, are left out of the rate. It tells whether the words are clear, and whether a clip is
silent, clipped or cut short; it says nothing of whether the voice sounds natural: that needs an ear.

    <venv python> -X utf8 tools/voice/check.py OUTDIR
"""
from __future__ import annotations
import json, os, re, sys, wave
from pathlib import Path
import numpy as np
os.environ.setdefault("HF_HOME", "D:/ai-tools/genesis-voice/hf")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
from faster_whisper import WhisperModel

out = Path(sys.argv[1])
rec = json.loads((out / "record.json").read_text(encoding="utf8"))
WORD = re.compile(r"[a-z']+")


def words(s: str, skip: set[str]) -> list[str]:
    return [w for w in WORD.findall(s.lower().replace("’", "'")) if w not in skip]


def errors(r: list[str], h: list[str]) -> int:
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1]))
    return d[len(h)]


asr = WhisperModel("Systran/faster-whisper-small.en", device="cpu", compute_type="int8", cpu_threads=6)
rows, bad = [], 0
for c in rec["speech"]:
    with wave.open(str(out / c["file"])) as f:
        x, sr = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768, f.getframerate()
    heard = " ".join(s.text for s in asr.transcribe(str(out / c["file"]), language="en", beam_size=1)[0]).strip()
    skip = {n.lower() for n in c.get("names") or []}
    r = words(c["text"], skip)
    row = {"file": c["file"], "s": round(len(x) / sr, 2), "rms": round(float(np.sqrt((x**2).mean())), 4), "clipped": int((np.abs(x) > 0.999).sum()), "said": c["text"], "heard": heard, "errors": errors(r, words(heard, skip)), "words": len(r)}
    rows.append(row)
    bad += row["rms"] < 0.01 or row["clipped"] > 10
    print(f"{row['file']} {row['s']:5.1f} s  rms {row['rms']:.3f}  {row['errors']}/{row['words']}  {heard}")
e, n = sum(r["errors"] for r in rows), max(1, sum(r["words"] for r in rows))
print(f"\n{len(rows)} clips, {len({json.dumps(c['voice']) for c in rec['speech']})} voices: {100 * e / n:.1f}% of {n} words misheard; {bad} silent or clipped")
(out / "speech.json").write_text(json.dumps({"wer": e / n, "clips": rows}, indent=1, ensure_ascii=False), encoding="utf8")
