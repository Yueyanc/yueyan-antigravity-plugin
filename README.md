# yueyan-antigravity-plugin

A multi-plugin monorepo for [Antigravity](https://antigravity.google) plugins — packaging reusable **Skills**, **Rules**, **Agents**, **Hooks**, and **MCP Servers** as independent, toggleable bundles.

## Repository Structure

```text
yueyan-antigravity-plugin/
├── .github/workflows/
│   └── validate.yml          # CI validation for manifests, skills, and configs
├── plugins/                  # Published plugins (each subdirectory is a standalone plugin)
│   └── <plugin-name>/
│       ├── plugin.json       # Required plugin manifest
│       ├── README.md         # Plugin documentation
│       ├── assets/           # Optional logo.svg / images
│       ├── skills/           # Optional progressive-disclosure skills (<skill>/SKILL.md)
│       ├── rules/            # Optional always-on rules (AGENTS.md)
│       ├── agents/           # Optional custom subagents (<agent>.md)
│       ├── mcp_config.json   # Optional MCP servers (prefixed with plugin name)
│       └── hooks.json        # Optional lifecycle hooks (must live at plugin root)
├── templates/
│   └── plugin-template/      # Starter scaffold for new plugins
├── scripts/
│   ├── new-plugin.sh         # Scaffold a new plugin from template
│   ├── link-plugin.sh        # Symlink plugins to ~/.gemini/config/plugins/ for local dev
│   └── validate.py           # Validate all plugins against Antigravity conventions
└── AGENTS.md                 # Authoring guidelines for AI agents
```

## Available Plugins

| Plugin | Description | Components |
| :--- | :--- | :--- |
| [`yueyan-enhance`](./plugins/yueyan-enhance) | Lightweight UI enhancement: 12-language i18n, appearance & CSS customization, context window breakdown, generation speed, and dual-ring quota indicator (no heavy motion effects). | Sidecar (`sidecars/enhance`) |

## Installation

### Option 1: Symlink individual plugins (recommended for local dev)

```bash
git clone https://github.com/Yueyanc/yueyan-antigravity-plugin.git
cd yueyan-antigravity-plugin

# Install a single plugin
./scripts/link-plugin.sh <plugin-name>

# Or install all plugins
./scripts/link-plugin.sh --all
```

### Option 2: Register via `~/.gemini/config/plugins.json`

Add this repository's `plugins/` directory to `~/.gemini/config/plugins.json`:

```json
{
  "entries": [
    {
      "path": "~/path/to/yueyan-antigravity-plugin/plugins",
      "include_only": ["<plugin-name>"]
    }
  ]
}
```

## Creating a New Plugin

```bash
# 1. Scaffold from template
./scripts/new-plugin.sh yueyan-example "Short description of what this plugin does."

# 2. Validate manifests, skills, and JSON configs
python3 scripts/validate.py

# 3. Symlink locally for live reload in Antigravity
./scripts/link-plugin.sh yueyan-example
```

## License

[MIT](./LICENSE)
