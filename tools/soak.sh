#!/usr/bin/env bash
# A long unattended soak with a local model: two legs, the second resumed from the first one's save,
# with a full save every SAVE minutes. Each leg writes its record, transcript and report to test-output/llm/.
#   bash tools/soak.sh <name> <hours> [save-minutes]      (a short trial: LEG=3 bash tools/soak.sh trial 1 1)
# Model and server, by environment (defaults are this project's local setup):
#   GENESIS_LLM=D:/ai-tools/genesis-llm  MODEL=Qwen3.5-4B-Q4_K_M.gguf  DEV=Vulkan0  PORT=8139
set -u
cd "$(dirname "$0")/.."
N=$1; H=$2; SAVE=${3:-30}
G=${GENESIS_LLM:-/d/ai-tools/genesis-llm}; MODEL=${MODEL:-Qwen3.5-4B-Q4_K_M.gguf}; DEV=${DEV:-Vulkan0}; PORT=${PORT:-8139}
LEG=${LEG:-$(( H * 30 ))} # minutes in each half (LEG=<minutes> for a short trial)
mkdir -p test-output/llm
serve() {
  "$G/llama/llama-server.exe" -m "$G/models/$MODEL" --host 127.0.0.1 --port $PORT -c 4096 -np 1 -ngl 99 -dev $DEV --jinja --cache-ram 2048 -cms 0 > "test-output/llm/$1-srv.log" 2>&1 &
  until curl -sf http://127.0.0.1:$PORT/health >/dev/null; do sleep 1; done
  PID=$(powershell -NoProfile -Command "(Get-NetTCPConnection -LocalPort $PORT -State Listen).OwningProcess")
}
leg() { # <name> [--resume save]
  local n=$1; shift
  serve "$n"
  npx tsx tools/mind-live.ts "test-output/llm/$n.json" --minutes $LEG --day 60 --minds 24 --seed 11 --warm 240 --url http://127.0.0.1:$PORT/v1 --pid $PID --save-every $SAVE "$@" > "test-output/llm/$n.txt" 2>&1
  powershell -NoProfile -Command "Stop-Process -Id $PID"
  npx tsx tools/mind-live-report.ts "test-output/llm/$n.json" "test-output/llm/$n.md" --talks 40
  tail -1 "test-output/llm/$n.txt"
}
leg "$N-a"
leg "$N-b" --resume "test-output/llm/$N-a.save.json"
