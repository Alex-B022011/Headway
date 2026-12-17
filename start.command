#!/bin/bash
# Double-click to run the app on this Mac.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install
npm run dev -- --open
