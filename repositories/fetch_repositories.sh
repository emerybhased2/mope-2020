#!/usr/bin/env bash
# Re-creates the research clones at the exact commits reviewed in Task 4 (read-only, shallow).
# Committed-in-tree repos (aasb13, universalmope) are already present; this fetches the rest
# and, with --all, also fresh copies of the committed ones into ./_fresh/ for diffing.
set -euo pipefail
cd "$(dirname "$0")"
pin() { # url dir sha
  [ -d "$2/.git" ] && { echo "have $2"; return; }
  git init -q "$2" && git -C "$2" remote add origin "$1" && git -C "$2" fetch -q --depth 1 origin "$3" && git -C "$2" checkout -q FETCH_HEAD && echo "cloned $2 @ $3"
}
pin https://github.com/imarealmexican/mope.io imarealmexican-mope-io 8ca225e3d0580584e52c78d320111e95ed41f00f
pin https://github.com/Epic43110/epic-modpack roams-bettermope/epic43110-epic-modpack bea6b05ca7c92ac1991db12ed4281646c93bc5b7
