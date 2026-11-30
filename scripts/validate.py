#!/usr/bin/env python3
"""Validate all Antigravity plugins under plugins/."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGINS_DIR = ROOT / "plugins"

ALLOWED_MANIFEST_FIELDS = {
    "name",
    "displayName",
    "description",
    "version",
    "logo",
    "suggestedPrompts",
    "author",
    "homepage",
    "repository",
    "disabled",
}
ALLOWED_LOGO_EXTS = {".png", ".svg", ".jpg", ".jpeg", ".webp"}
KEBAB_CASE_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def strip_jsonc(text: str) -> str:
    """Strip // and /* */ comments and trailing commas from JSONC safely."""
    out: list[str] = []
    i = 0
    n = len(text)
    in_string = False
    escape = False

    while i < n:
        ch = text[i]
        if in_string:
            out.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            i += 1
            continue

        if ch == '"':
            in_string = True
            out.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "/":
            i += 2
            while i < n and text[i] != "\n":
                i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "*":
            i += 2
            while i + 1 < n and not (text[i] == "*" and text[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(ch)
            i += 1

    no_comments = "".join(out)
    # Remove trailing commas before } or ]
    return re.sub(r",(\s*[}\]])", r"\1", no_comments)


def load_jsonc(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    data = json.loads(strip_jsonc(raw))
    if not isinstance(data, dict):
        raise ValueError("top-level value must be a JSON object")
    return data


def validate_skill_md(skill_md: Path, errors: list[str]) -> None:
    content = skill_md.read_text(encoding="utf-8")
    match = re.match(r"^---\s*\n(.*?)\n---\s*(?:\n|$)", content, re.DOTALL)
    if not match:
        errors.append(f"{skill_md.relative_to(ROOT)}: missing YAML frontmatter (--- ... ---)")
        return

    frontmatter = match.group(1)
    if not re.search(r"^name:\s*\S+", frontmatter, re.MULTILINE):
        errors.append(f"{skill_md.relative_to(ROOT)}: frontmatter missing 'name'")
    if not re.search(r"^description:\s*\S+", frontmatter, re.MULTILINE):
        errors.append(f"{skill_md.relative_to(ROOT)}: frontmatter missing 'description'")


def validate_plugin(plugin_dir: Path, seen_names: dict[str, Path], errors: list[str], warnings: list[str]) -> None:
    rel_dir = plugin_dir.relative_to(ROOT)
    manifest_path = plugin_dir / "plugin.json"

    if not manifest_path.is_file():
        errors.append(f"{rel_dir}: missing required plugin.json")
        return

    try:
        manifest = load_jsonc(manifest_path)
    except Exception as exc:
        errors.append(f"{manifest_path.relative_to(ROOT)}: invalid JSON/JSONC ({exc})")
        return

    unknown_fields = set(manifest.keys()) - ALLOWED_MANIFEST_FIELDS
    if unknown_fields:
        errors.append(
            f"{manifest_path.relative_to(ROOT)}: unknown top-level field(s) {sorted(unknown_fields)} "
            "(Antigravity silently discards unknown fields)"
        )

    plugin_name = manifest.get("name", plugin_dir.name)
    if not isinstance(plugin_name, str) or not KEBAB_CASE_RE.match(plugin_name):
        errors.append(f"{manifest_path.relative_to(ROOT)}: 'name' must be lowercase kebab-case (got {plugin_name!r})")
    else:
        if plugin_name in seen_names:
            errors.append(
                f"{manifest_path.relative_to(ROOT)}: duplicate plugin name {plugin_name!r} "
                f"(already declared in {seen_names[plugin_name].relative_to(ROOT)})"
            )
        seen_names[plugin_name] = plugin_dir

    description = manifest.get("description")
    if not isinstance(description, str) or not description.strip():
        warnings.append(f"{manifest_path.relative_to(ROOT)}: missing or empty 'description'")

    if "logo" in manifest:
        logo = manifest["logo"]
        if not isinstance(logo, str) or logo.startswith(("/", "http://", "https://")):
            errors.append(f"{manifest_path.relative_to(ROOT)}: 'logo' must be a relative file path")
        else:
            logo_path = plugin_dir / logo
            if logo_path.suffix.lower() not in ALLOWED_LOGO_EXTS:
                errors.append(
                    f"{manifest_path.relative_to(ROOT)}: 'logo' extension must be one of {sorted(ALLOWED_LOGO_EXTS)}"
                )
            elif not logo_path.is_file():
                errors.append(f"{manifest_path.relative_to(ROOT)}: 'logo' file not found: {logo}")

    if "suggestedPrompts" in manifest:
        prompts = manifest["suggestedPrompts"]
        if not isinstance(prompts, list) or not all(isinstance(p, str) for p in prompts):
            errors.append(f"{manifest_path.relative_to(ROOT)}: 'suggestedPrompts' must be a list of strings")
        elif len(prompts) > 3:
            warnings.append(
                f"{manifest_path.relative_to(ROOT)}: 'suggestedPrompts' has {len(prompts)} items "
                "(only the first 3 are shown)"
            )

    # Skills validation
    skills_dir = plugin_dir / "skills"
    if skills_dir.is_dir():
        for skill_entry in sorted(skills_dir.iterdir()):
            if not skill_entry.is_dir() or skill_entry.name.startswith("."):
                continue
            skill_md = skill_entry / "SKILL.md"
            if not skill_md.is_file():
                errors.append(f"{skill_entry.relative_to(ROOT)}: missing SKILL.md")
            else:
                validate_skill_md(skill_md, errors)

    # Hooks validation
    misplaced_hooks = plugin_dir / "hooks" / "hooks.json"
    if misplaced_hooks.is_file():
        errors.append(
            f"{misplaced_hooks.relative_to(ROOT)}: hooks.json must be at plugin root ({rel_dir}/hooks.json)"
        )

    hooks_path = plugin_dir / "hooks.json"
    if hooks_path.is_file():
        try:
            load_jsonc(hooks_path)
        except Exception as exc:
            errors.append(f"{hooks_path.relative_to(ROOT)}: invalid JSON ({exc})")

    # MCP config validation
    mcp_path = plugin_dir / "mcp_config.json"
    if mcp_path.is_file():
        try:
            mcp_data = load_jsonc(mcp_path)
            servers = mcp_data.get("mcpServers", {})
            if isinstance(servers, dict) and isinstance(plugin_name, str):
                for server_name in servers:
                    if not server_name.startswith(plugin_name):
                        warnings.append(
                            f"{mcp_path.relative_to(ROOT)}: MCP server {server_name!r} should be prefixed "
                            f"with plugin name {plugin_name!r} to avoid global collisions"
                        )
        except Exception as exc:
            errors.append(f"{mcp_path.relative_to(ROOT)}: invalid JSON ({exc})")


def main() -> int:
    if not PLUGINS_DIR.is_dir():
        print("ERROR: plugins/ directory not found.", file=sys.stderr)
        return 1

    plugin_dirs = [
        p for p in sorted(PLUGINS_DIR.iterdir())
        if p.is_dir() and not p.name.startswith(".")
    ]

    errors: list[str] = []
    warnings: list[str] = []
    seen_names: dict[str, Path] = {}

    for plugin_dir in plugin_dirs:
        validate_plugin(plugin_dir, seen_names, errors, warnings)

    for w in warnings:
        print(f"WARN:  {w}")
    for e in errors:
        print(f"ERROR: {e}", file=sys.stderr)

    if errors:
        print(f"\nValidation failed with {len(errors)} error(s) across {len(plugin_dirs)} plugin(s).", file=sys.stderr)
        return 1

    print(f"Validation passed ({len(plugin_dirs)} plugin(s), {len(warnings)} warning(s)).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
