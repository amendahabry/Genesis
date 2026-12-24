"""Kokoro-82M through ONNX Runtime on the CPU: the same model and voices as the PyTorch package, run faster.

The text front end is Kokoro's own (misaki, with espeak-ng for words it does not know, such as invented names); the
phonemes are turned into the model's tokens with the vocabulary from Kokoro's config.json; a voice is its style
vectors (one per length of input), blended by weight. Long text is split into sentences, each made in turn, so the
first can be played while the rest is made.
"""
from __future__ import annotations

import glob
import json
import os
import re
from pathlib import Path

import numpy as np
import onnxruntime as ort

HF = os.environ.get("HF_HOME", "D:/ai-tools/genesis-voice/hf")
SR = 24000


def _snap(repo: str) -> Path:
    return Path(sorted(glob.glob(f"{HF}/hub/models--{repo.replace('/', '--')}/snapshots/*"))[0])


class KokoroOnnx:
    def __init__(self, variant: str = "model_quantized", threads: int = 4):
        from kokoro import KPipeline
        base, onx = _snap("hexgrad/Kokoro-82M"), _snap("onnx-community/Kokoro-82M-v1.0-ONNX")
        self.revision = base.name[:12]
        self.vocab: dict[str, int] = json.loads((base / "config.json").read_text("utf8"))["vocab"]
        so = ort.SessionOptions(); so.intra_op_num_threads = threads; so.inter_op_num_threads = 1
        self.sess = ort.InferenceSession(str(onx / "onnx" / f"{variant}.onnx"), so, providers=["CPUExecutionProvider"])
        self.g2p = {a: KPipeline(lang_code=a, repo_id="hexgrad/Kokoro-82M", model=False) for a in ("a", "b")}
        self.voices_dir = base / "voices"
        self.names = sorted(p.stem for p in self.voices_dir.glob("*.pt"))
        self._packs: dict[str, np.ndarray] = {}
        self.variant = variant

    def pack(self, name: str) -> np.ndarray:
        if name not in self._packs:
            import torch
            self._packs[name] = torch.load(self.voices_dir / f"{name}.pt", weights_only=True).numpy().astype(np.float32)  # (510, 1, 256)
        return self._packs[name]

    def blend(self, blend: list) -> np.ndarray:
        tot = sum(float(w) for _, w in blend) or 1.0
        return sum(self.pack(v) * (float(w) / tot) for v, w in blend)

    def phonemes(self, text: str, accent: str = "a") -> list[str]:
        """The text as phonemes, sentence by sentence (each under the model's 510-token limit)."""
        out = []
        for gs, ps, _ in self.g2p[accent](text):
            if ps: out.append(ps)
        return out

    def say(self, text: str, voice: np.ndarray, accent: str = "a", speed: float = 1.0):
        """Yields audio, one piece per sentence."""
        for ps in self.phonemes(text, accent):
            ids = [self.vocab[c] for c in ps if c in self.vocab][:510]
            if not ids: continue
            style = voice[len(ids) - 1]  # (1, 256): the style for an input of this length
            a = self.sess.run(None, {"input_ids": np.array([[0, *ids, 0]], dtype=np.int64), "style": style.astype(np.float32), "speed": np.array([speed], dtype=np.float32)})[0]
            yield np.asarray(a, dtype=np.float32).reshape(-1), ps
