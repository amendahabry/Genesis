# GENESIS voices: the local voice server

Each thinking person speaks in a voice of their own (docs/EMBODIED_WORLD.md §4). The voices are made on this
computer, on the CPU, by Kokoro-82M (Apache-2.0, voices included), and nothing is sent anywhere. Without the
server, GENESIS uses the browser's own voices.

## Setting up (once)

An environment of its own, outside the repository, next to the language model's:

```
uv venv --python 3.11 D:/ai-tools/genesis-voice/.venv
uv pip install --python D:/ai-tools/genesis-voice/.venv/Scripts/python.exe --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple torch==2.6.0
uv pip install --python D:/ai-tools/genesis-voice/.venv/Scripts/python.exe kokoro==0.9.4 soundfile scipy psutil onnxruntime "en_core_web_sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"
```

The models, into the environment's own folder:

```
set HF_HOME=D:/ai-tools/genesis-voice/hf
python -c "from huggingface_hub import snapshot_download as s; s('hexgrad/Kokoro-82M', allow_patterns=['config.json','kokoro-v1_0.pth','voices/a*.pt','voices/b*.pt','README.md','VOICES.md']); s('onnx-community/Kokoro-82M-v1.0-ONNX', allow_patterns=['onnx/model_quantized.onnx','onnx/model.onnx','config.json','README.md'])"
```

For the benchmark only: `faster-whisper` and `piper-tts`, the Piper voices from `rhasspy/piper-voices`, and Whisper
`Systran/faster-whisper-small.en`. Read each Piper voice's MODEL_CARD: several are not for commercial use.

## Running

```
D:/ai-tools/genesis-voice/.venv/Scripts/python.exe tools/voice/server.py [--port 8140] [--threads 4] [--engine onnx-q8|onnx|torch] [--data DIR] [--cache-mb 500] [--normal-priority]
```

Then in GENESIS: Settings → "Read talks aloud" and "Each person's own voice" (server address http://127.0.0.1:8140).
Lines made are kept in `DIR/cache` and names' sounds in `DIR/names.json` (default `D:/ai-tools/genesis-voice/data`);
a name read badly can be corrected there. The cache is kept under `--cache-mb`, the lines longest unheard going first.
The server runs below normal priority. With the town being drawn, two threads take about a quarter longer a line than
four and leave the town about two frames a second more.

## Files

| File | What it is |
|---|---|
| `server.py` | the voice server: blends, pitch, names, cache, one line at a time |
| `kokoro_onnx.py` | Kokoro-82M through ONNX Runtime, with Kokoro's own text front end |
| `bench.py` | the engines compared on lines people said: wait, speed, CPU, memory, intelligibility, a listening page |
