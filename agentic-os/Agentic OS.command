#!/bin/zsh -l
# Double-click in Finder to start Agentic OS and open it in the browser.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Install Node 22 or newer first: https://nodejs.org"; read -r; exit 1; }
[ -d node_modules ] || npm install --omit=dev || { read -r; exit 1; }
(for _ in {1..40}; do curl -s -o /dev/null http://127.0.0.1:3217/ && open http://127.0.0.1:3217 && break; sleep 0.5; done) &
npm start
