"""GENESIS's voices: a local speech server for the people of a town, with Kokoro-82M on the CPU.

  D:/ai-tools/genesis-voice/.venv/Scripts/python.exe tools/voice/server.py [--port 8140] [--threads 4] [--data DIR]
      [--cache-mb 500] [--normal-priority]
      [--engine onnx-q8|onnx|torch]   (default onnx-q8: Kokoro-82M through ONNX Runtime, 8-bit; see docs/EMBODIED_WORLD.md §4)

It listens on this computer only (127.0.0.1) and answers only pages served from this computer. GENESIS finds it at
http://127.0.0.1:8140 once "Voices" is set to "Local voices" in Settings; without it the game uses the browser's own
voices, or none. Nothing is sent anywhere else, and no paid service is used.

  GET  /health   what is loaded: engine, model revision, voices, lines cached
  POST /speak    {"text", "blend": [[voice, weight], ...], "accent": "a"|"b", "speed", "pitch", "names": [...]}
                 → audio/wav (16-bit mono, 24 kHz); X-Cache: hit|miss, X-Synth-Ms

- A person's voice is a weighted blend of the engine's voices (their style vectors mixed), read in one of its two
  English accents; pitch is moved by resampling, with the pace set so the length comes out as asked.
- Names keep one pronunciation: the first time a name is met, the sounds the front end gives it are written to
  names.json in the data folder, and from then on the name is always read with those sounds, whatever the sentence
  and whatever later versions of the front end would say. A name can be corrected there by hand.
- Every line made is kept (cache/<hash>.wav, by engine, model revision, voice, accent, pace, pitch, text and the
  sounds of its names), so a line heard again, or a replayed talk, costs nothing.
- One line is made at a time, in the order asked (a lock); requests wait their turn, so the game can ask for the
  next lines of a talk while one is still playing. A line whose page has gone away, or no longer wants it, by the
  time its turn comes is not made.
- It runs at a priority below normal, so that it gives way to the game. The cache is kept within its size.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import select
import socket
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")  # the GPU is the language model's (and proved unstable under CUDA here)
os.environ.setdefault("HF_HOME", "D:/ai-tools/genesis-voice/hf")
os.environ.setdefault("HF_HUB_OFFLINE", "1")

import numpy as np
from scipy.signal import resample_poly

args = sys.argv[1:]
opt = lambda k, d: args[args.index(k) + 1] if k in args else d
PORT, THREADS = int(opt("--port", "8140")), int(opt("--threads", "4"))
DATA = Path(opt("--data", "D:/ai-tools/genesis-voice/data"))
(DATA / "cache").mkdir(parents=True, exist_ok=True)
CACHE_MB = float(opt("--cache-mb", "500"))  # the most speech kept on disk (about 3 hours); the longest unheard goes first
# drawing and the simulation come first: speech is made ahead of its turn, so it can give way to them
if "--normal-priority" not in args:
    import psutil
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS if sys.platform == "win32" else 5)

REPO, SR = "hexgrad/Kokoro-82M", 24000
ENGINE = opt("--engine", "onnx-q8")
sys.path.insert(0, str(Path(__file__).parent))
t0 = time.perf_counter()
if ENGINE == "torch":
    import torch
    torch.set_num_threads(THREADS)
    from huggingface_hub import snapshot_download
    from kokoro import KModel, KPipeline
    REV = Path(snapshot_download(REPO, allow_patterns=["config.json"])).name[:12]
    MODEL = KModel(repo_id=REPO).eval()
    PIPES = {a: KPipeline(lang_code=a, repo_id=REPO, model=MODEL) for a in ("a", "b")}
    VOICE_NAMES = sorted(p.stem for p in (Path(snapshot_download(REPO, allow_patterns=["voices/a*.pt", "voices/b*.pt"])) / "voices").glob("*.pt"))
    G2P = PIPES
else:
    from kokoro_onnx import KokoroOnnx
    KO = KokoroOnnx("model_quantized" if ENGINE == "onnx-q8" else "model", THREADS)
    REV, VOICE_NAMES, G2P = KO.revision, KO.names, KO.g2p
print(f"Kokoro-82M ({ENGINE}, {REV}) loaded in {time.perf_counter() - t0:.1f} s, {len(VOICE_NAMES)} voices, {THREADS} threads", flush=True)

LOCK = threading.Lock()
_blends: dict[str, object] = {}


def blend_of(blend: list):
    key = json.dumps(blend)
    if key not in _blends:
        tot = sum(float(w) for _, w in blend) or 1
        _blends[key] = sum(PIPES["a"].load_single_voice(v) * (float(w) / tot) for v, w in blend) if ENGINE == "torch" else KO.blend(blend)
        if len(_blends) > 400: _blends.pop(next(iter(_blends)))
    return _blends[key]


def make(text: str, voice, accent: str, speed: float):
    if ENGINE == "torch": return [r.audio.numpy() for r in PIPES[accent](text, voice=voice, speed=speed) if r.audio is not None]
    return [a for a, _ in KO.say(text, voice, accent, speed)]


# ── names: one pronunciation each, kept ──────────────────────────────────────
NAMES_FILE = DATA / "names.json"
NAMES: dict[str, dict[str, str]] = json.loads(NAMES_FILE.read_text("utf8")) if NAMES_FILE.exists() else {"a": {}, "b": {}}


def name_sounds(n: str, accent: str) -> str:
    """A name is read by espeak's spelling rules, never as an English word it happens to spell ("Da" is not "duh")."""
    from misaki.token import MToken
    g = G2P[accent].g2p
    ps, _ = g.fallback(MToken(text=n, tag="NNP", whitespace=""))
    return (ps or g(n)[0]).strip()


def with_names(text: str, accent: str, names: list[str]) -> tuple[str, str]:
    """The text with each known name marked with its kept sounds (misaki's [word](/sounds/) form)."""
    lex, new = NAMES.setdefault(accent, {}), False
    for n in names:
        if n and n not in lex and re.fullmatch(r"[A-Za-z'’-]+", n):
            lex[n] = name_sounds(n, accent); new = True
    if new: NAMES_FILE.write_text(json.dumps(NAMES, ensure_ascii=False, indent=1, sort_keys=True), "utf8")
    used = []
    def mark(m):
        w = m.group(0)
        if w in lex: used.append(f"{w}={lex[w]}"); return f"[{w}](/{lex[w]}/)"
        return w
    return re.sub(r"\b[A-Z][a-z'’-]+\b", mark, text), ";".join(used)


class Gone(Exception):
    """The page no longer wants this line."""


def left(conn) -> bool:
    """Whether the page closed its connection while its line waited to be made."""
    try: return bool(select.select([conn], [], [], 0)[0]) and conn.recv(1, socket.MSG_PEEK) == b""
    except OSError: return True


def trim():
    """Keep the cache within its size: the lines longest unheard go first (called with LOCK held)."""
    global CACHED
    if CACHED <= CACHE_MB * 2**20: return
    L = sorted(((p.stat().st_mtime, p.stat().st_size, p) for p in (DATA / "cache").glob("*.wav")), key=lambda x: x[0])
    CACHED = sum(s for _, s, _ in L)
    for _, s, p in L:
        if CACHED <= CACHE_MB * 2**20 * 0.9: break
        try: p.unlink(); CACHED -= s
        except OSError: pass  # being read: next time


CACHED = sum(p.stat().st_size for p in (DATA / "cache").glob("*.wav"))


def kept(path: Path) -> bytes | None:
    try:
        data = path.read_bytes()
        os.utime(path)  # heard now
        return data
    except OSError: return None


def synth(text: str, blend: list, accent: str, speed: float, pitch: float, names: list[str], conn=None) -> tuple[bytes, bool, float]:
    global CACHED
    marked, sounds = with_names(text, accent, names)
    key = hashlib.sha1(json.dumps(["kokoro", ENGINE, REV, blend, accent, round(speed, 3), round(pitch, 2), text, sounds]).encode()).hexdigest()
    path = DATA / "cache" / f"{key}.wav"
    if (data := kept(path)) is not None: return data, True, 0.0
    with LOCK:
        if (data := kept(path)) is not None: return data, True, 0.0
        if conn is not None and left(conn): raise Gone  # dropped while it waited: go on to one that is wanted
        t = time.perf_counter()
        f = 2 ** (pitch / 12)  # resampling by f raises the pitch by f and shortens by f: so speak slower by f first
        parts = make(marked, blend_of(blend), accent, max(0.5, min(2.0, speed / f)))
        a = np.concatenate(parts) if parts else np.zeros(SR // 10, np.float32)
        if abs(pitch) > 0.05:
            up, down = 1000, int(round(1000 * f))
            a = resample_poly(a, up, down).astype(np.float32)
        a = np.concatenate([np.zeros(int(SR * 0.04), np.float32), a, np.zeros(int(SR * 0.08), np.float32)])
        pcm = (np.clip(a, -1, 1) * 32767).astype("<i2").tobytes()
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wv:
            wv.setnchannels(1); wv.setsampwidth(2); wv.setframerate(SR); wv.writeframes(pcm)
        data = buf.getvalue()
        path.write_bytes(data)
        CACHED += len(data)
        trim()
        return data, False, time.perf_counter() - t


LOCAL_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")


class H(BaseHTTPRequestHandler):
    def cors(self):
        o = self.headers.get("Origin", "")
        if LOCAL_ORIGIN.match(o): self.send_header("Access-Control-Allow-Origin", o); self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Expose-Headers", "X-Cache, X-Synth-Ms")

    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()

    def reply(self, code: int, body: bytes, ctype: str, extra: dict | None = None):
        self.send_response(code); self.cors(); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items(): self.send_header(k, v)
        try: self.end_headers(); self.wfile.write(body)
        except (ConnectionAbortedError, BrokenPipeError, ConnectionResetError): pass  # the page went away; the line stays cached

    def do_GET(self):
        if self.path.startswith("/health"):
            n = sum(1 for _ in (DATA / "cache").glob("*.wav"))
            import psutil
            rss = round(psutil.Process().memory_info().rss / 2**20)
            self.reply(200, json.dumps({"ok": True, "engine": f"kokoro-82m {ENGINE}", "revision": REV, "voices": VOICE_NAMES, "cached": n, "names": sum(len(v) for v in NAMES.values()), "rss_mb": rss}).encode(), "application/json")
        else: self.reply(404, b"{}", "application/json")

    def do_POST(self):
        if not self.path.startswith("/speak"): return self.reply(404, b"{}", "application/json")
        o = self.headers.get("Origin", "")
        if o and not LOCAL_ORIGIN.match(o): return self.reply(403, b'{"error":"only pages on this computer"}', "application/json")
        try:
            q = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0") or 0)) or b"{}")
            text = str(q.get("text", "")).strip()[:600]
            blend = [[str(v), float(w)] for v, w in q.get("blend", [["af_heart", 1]]) if str(v) in VOICE_NAMES][:4] or [["af_heart", 1.0]]
            accent = "b" if q.get("accent") == "b" else "a"
            speed, pitch = float(q.get("speed", 1)), max(-6.0, min(8.0, float(q.get("pitch", 0))))
            names = [str(n) for n in q.get("names", [])][:40]
            if not text: return self.reply(400, b'{"error":"no text"}', "application/json")
            data, hit, dt = synth(text, blend, accent, speed, pitch, names, self.connection)
            self.reply(200, data, "audio/wav", {"X-Cache": "hit" if hit else "miss", "X-Synth-Ms": str(round(dt * 1000))})
        except (Gone, ConnectionAbortedError, BrokenPipeError, ConnectionResetError): self.close_connection = True
        except Exception as e:  # a bad request must not stop the server
            self.reply(500, json.dumps({"error": str(e)[:300]}).encode(), "application/json")

    def log_message(self, fmt, *a):
        if "--quiet" not in args: sys.stderr.write("%s\n" % (fmt % a))


synth("Ready.", [["af_heart", 1]], "a", 1, 0, [])  # warm up: the first line otherwise pays for loading
print(f"GENESIS voices on http://127.0.0.1:{PORT} (data in {DATA})", flush=True)
ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
