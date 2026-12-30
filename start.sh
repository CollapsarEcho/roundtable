#!/usr/bin/env bash
# bash start.sh            start Roundtable. The assistants are connected on its page.
# bash start.sh gemini     the same with Gemini in place of Claude. It needs an API key.
set -eu
here=$(cd -- "$(dirname -- "$0")" && pwd)
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
  echo 'Roundtable needs Python 3.9 or later. On Ubuntu, run: sudo apt install python3' >&2
  exit 1
fi
partner=claude
case "${1:-}" in
  claude|gemini) partner=$1; shift ;;
esac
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
# A --board of one's own comes later and wins.
exec python3 -B "$here/roundtable.py" --partner "$partner" --board "$HOME/.local/share/roundtable-board" "$@"
