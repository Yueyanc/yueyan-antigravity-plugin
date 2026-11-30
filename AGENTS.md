# Repository Guidelines

This repository is a multi-plugin monorepo for Antigravity plugins.

## Structure

- `plugins/<plugin-name>/` — Published plugins (each subdirectory is a standalone Antigravity plugin).
- `templates/plugin-template/` — Starter scaffold for new plugins (kept outside `plugins/` so it is never auto-discovered).
- `scripts/` — Automation for scaffolding, local symlink testing, and validation.

## Plugin Authoring Rules

1. **One coherent purpose per plugin.** Scope each plugin around a single external service, artifact type, or recurring workflow.
2. **Allowed `plugin.json` top-level fields only:** `name`, `displayName`, `description`, `version`, `logo`, `suggestedPrompts`, `author`, `homepage`, `repository`, `disabled`. Unknown fields are silently dropped by Antigravity.
3. **Global namespace hygiene:**
   - Plugin `name` must be unique, lowercase kebab-case.
   - MCP server keys in `mcp_config.json` must be prefixed with the plugin name (e.g., `<plugin-name>-api`).
4. **Thin rules, rich skills:** Keep `rules/AGENTS.md` concise (always injected when enabled). Put detailed procedures, scripts, and references under `skills/<skill-name>/SKILL.md` for progressive disclosure.
5. **Root-level hooks:** Place `hooks.json` directly at `plugins/<plugin-name>/hooks.json` (never under `hooks/hooks.json`).
6. **Validate before committing:** Run `python3 scripts/validate.py` after any plugin change.
