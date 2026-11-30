#!/usr/bin/env bash
set -euo pipefail

TAG="${1:?usage: release-notes.sh vX.Y.Z}"
VER="${TAG#v}"

NOTES=$(awk -v ver="$VER" '
  index($0, "## [" ver "]") == 1 { in_sec=1; next }
  in_sec && /^## / { exit }
  in_sec && /^\[[^]]+\]: / { exit }
  in_sec { print }
' CHANGELOG.md)

if [[ -z "${NOTES//[$' \t\r\n']}" ]]; then
  echo "error: no CHANGELOG.md section found for [${VER}]" >&2
  exit 1
fi

printf '%s\n' "$NOTES"
