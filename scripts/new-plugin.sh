#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE_DIR="$ROOT_DIR/templates/plugin-template"
PLUGINS_DIR="$ROOT_DIR/plugins"

usage() {
  echo "Usage: $0 <plugin-name> [description]"
  echo "Example: $0 yueyan-git \"Git workflow helpers and commit conventions.\""
  exit 1
}

if [[ $# -lt 1 ]]; then
  usage
fi

PLUGIN_NAME="$1"
DESCRIPTION="${2:-TODO: Describe what this plugin does and who it is for.}"

if [[ ! "$PLUGIN_NAME" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "Error: plugin name must be lowercase kebab-case (e.g. yueyan-git)." >&2
  exit 1
fi

TARGET_DIR="$PLUGINS_DIR/$PLUGIN_NAME"
if [[ -e "$TARGET_DIR" ]]; then
  echo "Error: $TARGET_DIR already exists." >&2
  exit 1
fi

# Convert kebab-case to Title Case for displayName
DISPLAY_NAME="$(echo "$PLUGIN_NAME" | awk -F'-' '{for(i=1;i<=NF;i++) $i=toupper(substr($i,1,1)) substr($i,2)} 1')"

cp -R "$TEMPLATE_DIR" "$TARGET_DIR"

export PLUGIN_NAME DISPLAY_NAME DESCRIPTION
python3 - "$TARGET_DIR" <<'PY'
import os
import pathlib
import sys

root = pathlib.Path(sys.argv[1])
replacements = {
    "__PLUGIN_NAME__": os.environ["PLUGIN_NAME"],
    "__DISPLAY_NAME__": os.environ["DISPLAY_NAME"],
    "__DESCRIPTION__": os.environ["DESCRIPTION"],
}

for path in root.rglob("*"):
    if path.is_file():
        text = path.read_text(encoding="utf-8")
        for key, value in replacements.items():
            text = text.replace(key, value)
        path.write_text(text, encoding="utf-8")
PY

echo "Created plugin at: $TARGET_DIR"
echo "Next steps:"
echo "  1. Edit $TARGET_DIR/plugin.json and add your skills/rules/mcp_config.json"
echo "  2. Validate: python3 scripts/validate.py"
echo "  3. Link locally: ./scripts/link-plugin.sh $PLUGIN_NAME"
