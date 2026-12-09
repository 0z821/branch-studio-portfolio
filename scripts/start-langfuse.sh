#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/node@22/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"
cd "$(dirname "$0")/.."
config="$HOME/.local/share/otome-langfuse"

wait_for() {
  local url="$1" description="$2"
  for ((attempt=0; attempt<90; attempt++)); do
    if curl --noproxy '*' -fsS --max-time 2 "$url" >/dev/null 2>&1; then return; fi
    sleep 2
  done
  printf '等待 %s 启动超时。\n' "$description" >&2
  return 1
}

if ! curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:14890/health >/dev/null 2>&1; then
  qwen="$config/model"
  if [[ ! -x "$qwen/llama-b13043/llama-server" || ! -r "$qwen/qwen36.gguf" ]]; then
    printf '找不到本机 Qwen。请检查 %s。\n' "$qwen" >&2
    exit 1
  fi
  nohup "$qwen/llama-b13043/llama-server" -m "$qwen/qwen36.gguf" -a Qwen3.6-35B-A3B \
    --host 127.0.0.1 --port 14890 -c 49152 -np 2 --reasoning-budget 1400 -n 8000 \
    --sleep-idle-seconds 300 >"$config/qwen.log" 2>&1 </dev/null &
fi
colima start otome-langfuse --activate=false
docker --context colima-otome-langfuse compose --project-directory "$config" -p otome-langfuse up -d langfuse-web langfuse-worker
wait_for http://127.0.0.1:4355/api/public/health Langfuse
wait_for http://127.0.0.1:14890/health Qwen
if [[ "${1:-}" != "--no-open" ]]; then
  open http://localhost:4355/project/director/prompts
fi
