import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const PLUGIN_ID = 'yueyan-enhance';

export const SUPPORTED_LANGUAGES = Object.freeze([
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'fr', 'de', 'es', 'ru', 'vi', 'pt-BR', 'tr'
]);

export const BUBBLE_PRESETS = Object.freeze([
  'accent', 'slate', 'ocean', 'sage', 'sand', 'plum', 'custom'
]);

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  language: 'zh-CN',
  compact: true,
  customFont: '',
  customFontWeight: 0,
  userBubbleTint: false,
  userBubblePreset: 'accent',
  userBubbleColor: '#2F75C3',
  userBubbleStrength: 18,
  customCssEnabled: false,
  contextRing: true,
  speedStats: true,
  dualQuotaRing: true,
  macAutoRelaunch: true
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function getDataDir(home = homedir()) {
  return join(home, '.gemini', 'antigravity', 'plugin_data', PLUGIN_ID);
}

export function getAppDataDir(home = homedir()) {
  return process.env.ANTIGRAVITY_APP_DATA_DIR || join(home, '.gemini', 'antigravity');
}

export function getAntigravityUserDataDir(home = homedir()) {
  if (process.env.ANTIGRAVITY_USER_DATA_DIR) return process.env.ANTIGRAVITY_USER_DATA_DIR;
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'Antigravity');
  if (process.platform === 'win32') return join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity');
  return join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity');
}

export function getDevToolsPortFile(home = homedir()) {
  return process.env.ANTIGRAVITY_CDP_PORT_FILE || join(getAntigravityUserDataDir(home), 'DevToolsActivePort');
}

export function atomicWriteFile(filePath, content, mode = 0o600) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = join(dirname(filePath), `.tmp-${randomUUID()}`);
  try {
    writeFileSync(tmp, content, { encoding: 'utf8', mode });
    renameSync(tmp, filePath);
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch {}
  }
}

export function normalizeSettings(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const weight = Number(src.customFontWeight);
  const strength = Number(src.userBubbleStrength);
  const font = typeof src.customFont === 'string' && src.customFont.length <= 120 && !/[;{}\\<>]/.test(src.customFont)
    ? src.customFont.trim()
    : DEFAULT_SETTINGS.customFont;

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
    language: SUPPORTED_LANGUAGES.includes(src.language) ? src.language : DEFAULT_SETTINGS.language,
    compact: typeof src.compact === 'boolean' ? src.compact : DEFAULT_SETTINGS.compact,
    customFont: font,
    customFontWeight: [0, 300, 400, 500, 600, 700].includes(weight) ? weight : DEFAULT_SETTINGS.customFontWeight,
    userBubbleTint: typeof src.userBubbleTint === 'boolean' ? src.userBubbleTint : DEFAULT_SETTINGS.userBubbleTint,
    userBubblePreset: BUBBLE_PRESETS.includes(src.userBubblePreset) ? src.userBubblePreset : DEFAULT_SETTINGS.userBubblePreset,
    userBubbleColor: typeof src.userBubbleColor === 'string' && HEX_COLOR_RE.test(src.userBubbleColor.trim())
      ? src.userBubbleColor.trim().toUpperCase()
      : DEFAULT_SETTINGS.userBubbleColor,
    userBubbleStrength: Number.isInteger(strength) && strength >= 10 && strength <= 80
      ? strength
      : DEFAULT_SETTINGS.userBubbleStrength,
    customCssEnabled: typeof src.customCssEnabled === 'boolean' ? src.customCssEnabled : DEFAULT_SETTINGS.customCssEnabled,
    contextRing: typeof src.contextRing === 'boolean' ? src.contextRing : DEFAULT_SETTINGS.contextRing,
    speedStats: typeof src.speedStats === 'boolean' ? src.speedStats : DEFAULT_SETTINGS.speedStats,
    dualQuotaRing: typeof src.dualQuotaRing === 'boolean' ? src.dualQuotaRing : DEFAULT_SETTINGS.dualQuotaRing,
    macAutoRelaunch: typeof src.macAutoRelaunch === 'boolean' ? src.macAutoRelaunch : DEFAULT_SETTINGS.macAutoRelaunch
  };
}

export function createConfigStore(dataDir = getDataDir()) {
  const settingsPath = join(dataDir, 'settings.json');
  const customCssPath = join(dataDir, 'custom.css');
  const customI18nPath = join(dataDir, 'custom-i18n.json');

  let state = { ...DEFAULT_SETTINGS };
  try {
    if (existsSync(settingsPath)) {
      state = normalizeSettings(JSON.parse(readFileSync(settingsPath, 'utf8')));
    }
  } catch {}

  const listeners = new Set();

  function notify() {
    for (const fn of listeners) {
      try { fn(state); } catch {}
    }
  }

  return {
    dataDir,
    settingsPath,
    customCssPath,
    customI18nPath,
    get() {
      return { ...state };
    },
    update(patch) {
      state = normalizeSettings({ ...state, ...(patch || {}) });
      atomicWriteFile(settingsPath, JSON.stringify(state, null, 2) + '\n');
      notify();
      return { ...state };
    },
    reset() {
      state = { ...DEFAULT_SETTINGS };
      atomicWriteFile(settingsPath, JSON.stringify(state, null, 2) + '\n');
      notify();
      return { ...state };
    },
    getCustomCss() {
      try { return existsSync(customCssPath) ? readFileSync(customCssPath, 'utf8') : ''; } catch { return ''; }
    },
    setCustomCss(css) {
      const text = typeof css === 'string' ? css.slice(0, 64 * 1024) : '';
      atomicWriteFile(customCssPath, text);
      notify();
      return text;
    },
    getCustomI18n() {
      try {
        if (!existsSync(customI18nPath)) return {};
        const parsed = JSON.parse(readFileSync(customI18nPath, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}
