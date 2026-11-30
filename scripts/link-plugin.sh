#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGINS_DIR="$ROOT_DIR/plugins"
TARGET_ROOT="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}"

usage() {
  cat <<EOF
Usage:
  $0 <plugin-name>            Symlink one plugin into $TARGET_ROOT
  $0 --all                    Symlink all plugins in plugins/
  $0 --unlink <plugin-name>   Remove symlink for one plugin
EOF
  exit 1
}

link_one() {
  local name="$1"
  local src="$PLUGINS_DIR/$name"
  local dst="$TARGET_ROOT/$name"

  if [[ ! -f "$src/plugin.json" ]]; then
    echo "Error: '$name' is not a valid plugin (missing $src/plugin.json)." >&2
    exit 1
  fi

  mkdir -p "$TARGET_ROOT"
  if [[ -L "$dst" ]]; then
    rm "$dst"
  elif [[ -e "$dst" ]]; then
    echo "Error: $dst already exists and is not a symlink. Refusing to overwrite." >&2
    exit 1
  fi

  ln -s "$src" "$dst"
  echo "Linked $dst -> $src"
}

unlink_one() {
  local name="$1"
  local dst="$TARGET_ROOT/$name"
  if [[ -L "$dst" ]]; then
    rm "$dst"
    echo "Unlinked $dst"
  else
    echo "Nothing to unlink at $dst (not a symlink)."
  fi
}

if [[ $# -lt 1 ]]; then
  usage
fi

case "$1" in
  --all)
    found=0
    for dir in "$PLUGINS_DIR"/*; do
      if [[ -d "$dir" && -f "$dir/plugin.json" ]]; then
        link_one "$(basename "$dir")"
        found=1
      fi
    done
    if [[ $found -eq 0 ]]; then
      echo "No plugins found in $PLUGINS_DIR."
    fi
    ;;
  --unlink)
    [[ $# -eq 2 ]] || usage
    unlink_one "$2"
    ;;
  -h|--help)
    usage
    ;;
  *)
    link_one "$1"
    ;;
esac
