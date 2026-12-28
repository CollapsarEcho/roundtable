#!/usr/bin/env bash
set -eu
here=$(cd -- "$(dirname -- "$0")" && pwd)
if [[ $# -eq 0 ]]; then
  printf '%s\n' 'Choose a partner    1) Claude + GPT    2) Gemini + GPT'
  read -r -p 'Enter 1 or 2 [1]  ' choice
  case "$choice" in
    ""|1) set -- claude ;;
    2) set -- gemini ;;
    *) echo 'Enter 1 or 2.' >&2; exit 2 ;;
  esac
fi
partner=$1
shift
if [[ "$partner" == gemini ]]; then
  echo 'Gemini sends your conversation and imported reports to Google. API charges may apply.'
  if [[ -z "${GEMINI_API_KEY:-}" ]]; then
    read -r -s -p 'Gemini API key (hidden, for this session only)  ' GEMINI_API_KEY
    echo
    [[ -n "$GEMINI_API_KEY" ]] || { echo 'No API key provided.'; exit 2; }
    export GEMINI_API_KEY
  fi
else
  unset GEMINI_API_KEY
fi
exec python3 -B "$here/roundtable.py" --partner "$partner" "$@"
