#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/node@22/bin:$PATH"
cd "$(dirname "$0")/.."
scripts/start-langfuse.sh --no-open
node scripts/langfuse-compare.mjs "$HOME/.local/share/otome-langfuse"
open http://localhost:4355/project/director/traces
