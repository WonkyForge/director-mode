#!/bin/zsh
# Double-click to open Director Mode (runs only on this Mac).
cd "$(dirname "$0")"
if ! curl -s -o /dev/null http://localhost:4849/; then
  python3 editor/server.py > ~/Library/Logs/director-mode.log 2>&1 &
  sleep 1
fi
open "http://localhost:4849"
