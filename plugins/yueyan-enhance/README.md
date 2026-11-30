# Yueyan Enhance

Lightweight native UI enhancement plugin for Antigravity 2.0, focused on three clean capabilities without heavy motion effects or extra prompt/MCP overhead:

- **Multi-language UI (12 languages, 5,700+ curated zh-CN entries)**: Seamless localization (zh-CN, zh-TW, en, ja, ko, fr, de, es, ru, vi, pt-BR, tr) with O(1) case-insensitive lookup, dynamic date/duration/count rules, Swarm iframe support, and `custom-i18n.json` hot-reload, never altering chat messages, code blocks, or Material icon glyphs.
- **Appearance Customization**: Compact layout, custom local fonts & weights, user message bubble tinting, and persistent `custom.css` hot-reload.
- **Composer Live Telemetry**:
  - **Context Window Ring**: Context usage percentage, breakdown by category, cache reuse, and compaction count.
  - **Generation Speed & Stats**: Real-time tokens/sec gauge, throughput sparkline, TTFT, and estimated session cost.
  - **Dual-Ring Quota Indicator**: Concentric 5-hour + weekly quota rings right beside the composer (enabled by default).
- **Zero Motion Bloat**: All WebGL border beams, sidebar beams, quota halos, and 3D particle animations are permanently disabled.

## Local Installation

```bash
# From the repository root
./scripts/link-plugin.sh yueyan-enhance
```

Restart Antigravity after linking. On macOS, if Antigravity starts without a local debugging port, the sidecar automatically relaunches it once with the debugging port enabled so the UI attaches cleanly without modifying `app.asar`.

## Acknowledgements

Localization corpus and CDP architecture insights reference the following MIT-licensed community projects:

- [antigravity-cn-community/Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (MIT)
- [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) (MIT)
