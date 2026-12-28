#!/usr/bin/env bash
set -eu
here=$(cd -- "$(dirname -- "$0")" && pwd)
if [[ $# -eq 0 ]]; then
  printf '%s\n' '选择搭档  1) Claude + GPT   2) Gemini + GPT'
  read -r -p '输入 1 或 2，回车默认 1  ' choice
  case "$choice" in
    ""|1) set -- claude ;;
    2) set -- gemini ;;
    *) echo '请输入 1 或 2。' >&2; exit 2 ;;
  esac
fi
partner=$1
shift
if [[ "$partner" == gemini ]]; then
  echo 'Gemini 会将对话和已收录的报告发给 Google，API 可能收费。'
  if [[ -z "${GEMINI_API_KEY:-}" ]]; then
    read -r -s -p 'Gemini API key（输入隐藏，只用于本次启动）  ' GEMINI_API_KEY
    echo
    [[ -n "$GEMINI_API_KEY" ]] || { echo '未提供密钥。'; exit 2; }
    export GEMINI_API_KEY
  fi
else
  unset GEMINI_API_KEY
fi
exec python3 -B "$here/roundtable.py" --partner "$partner" "$@"
