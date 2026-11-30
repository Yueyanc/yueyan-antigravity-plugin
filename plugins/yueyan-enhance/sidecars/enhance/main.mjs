import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getAppDataDir, listRecentConversations, resolveConversationId, parseSessionData, exportTranscript } from '../../lib/session-parser.mjs';
import { startNativeIntegration } from '../../lib/native-host.mjs';
import { serveRuntime } from '../../lib/runtime-control.mjs';
import { installationPaths } from '../../lib/lifecycle.mjs';
import { createSettingsStore, DEFAULT_SETTINGS } from '../../lib/settings.mjs';
import { createExchangeRateStore } from '../../lib/pricing.mjs';
import {
  configureLaunchers,
  createColdStartRelaunchCoordinator,
  isRemoteSshEnvironment,
  manualLaunchCommand,
  maybePromptPostUpdateRelaunch,
  recordDebugPortReady,
  scheduleRelaunchWithDebugPort,
  verifyRelaunchStarted
} from '../../lib/launcher.mjs';
import { startSidecarWebUi } from '../../lib/sidecar-ui.mjs';

export { getAppDataDir, listRecentConversations, resolveConversationId, parseSessionData, exportTranscript };

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const norm = p => {
    let resolved = p;
    try { resolved = realpathSync(p); } catch {}
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(fileURLToPath(import.meta.url)) === norm(process.argv[1]);
})();

if (isDirectRun) {
  const paths = installationPaths();
  const settings = createSettingsStore();
  const fxStore = createExchangeRateStore(paths.data, { home: paths.home, env: process.env });
  if (settings.get().currency === 'CNY') void fxStore.refresh().catch(() => {});
  const remoteSsh = isRemoteSshEnvironment();
  let missingPortPolls = 0;
  let shortcutsHealed = false;
  let everConnectedDebugPort = false;

  const relaunchCoordinator = createColdStartRelaunchCoordinator({
    dataDir: paths.data,
    home: paths.home
  });

  const scheduleHealLaunchers = () => {
    if (shortcutsHealed) return;
    shortcutsHealed = true;
    const t = setTimeout(() => {
      if (relaunchCoordinator.isScheduled()) return;
      try { configureLaunchers({ home: paths.home, dataDir: paths.data }); } catch {}
    }, 0);
    t.unref?.();
  };

  const stop = startNativeIntegration({
    parseSessionData,
    dataDir: paths.data,
    fxStore,
    home: paths.home,
    onDebugPortReady() {
      const wasConnected = everConnectedDebugPort;
      everConnectedDebugPort = true;
      missingPortPolls = 0;
      if (!wasConnected) {
        try { recordDebugPortReady({ dataDir: paths.data, preserveBlocked: false }); } catch {}
      }
    },
    onMissingDebugPort() {
      if (remoteSsh || everConnectedDebugPort) return;
      missingPortPolls++;
      scheduleHealLaunchers();
      const current = settings.get();
      if (current.enabled !== false && missingPortPolls >= 2) {
        if (process.platform === 'darwin' && current.macAutoRelaunch !== false) {
          const autoRes = relaunchCoordinator.attemptMac({
            enabled: current.enabled !== false,
            macAutoRelaunch: current.macAutoRelaunch !== false
          });
          if (autoRes.relaunched || autoRes.reason === 'already-attempted-session' || autoRes.reason === 'cooldown') return;
        }
        maybePromptPostUpdateRelaunch({
          dataDir: paths.data,
          installDir: paths.installed,
          language: current.language || DEFAULT_SETTINGS.language,
          home: paths.home
        });
      }
    }
  });

  const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
  const closeWebUi = await startSidecarWebUi({
    version,
    getStatus: async () => {
      const current = settings.get();
      const health = await stop.health();
      return {
        healthy: health.healthy,
        compatibilityError: health.compatibilityError || '',
        clientVersion: health.clientVersion || '',
        connected: Boolean(health.connected),
        enabled: current.enabled !== false,
        language: current.language || DEFAULT_SETTINGS.language,
        platform: process.platform,
        macAutoRelaunch: current.macAutoRelaunch !== false,
        mode: remoteSsh ? 'ssh-remote' : 'local',
        manualCommand: remoteSsh ? '' : manualLaunchCommand({ home: paths.home }),
        proxy: null,
        update: { available: false, state: 'idle' }
      };
    },
    onRelaunch: async () => {
      const started = await scheduleRelaunchWithDebugPort({ dataDir: paths.data, home: paths.home });
      if (!started) return { ok: false, error: 'relaunch-failed' };
      const verified = await verifyRelaunchStarted({ dataDir: paths.data, home: paths.home });
      return verified ? { ok: true } : { ok: false, error: 'relaunch-timeout' };
    },
    onSetEnabled: enabled => {
      settings.update({ enabled: Boolean(enabled) });
      return { ok: true, enabled: Boolean(enabled) };
    },
    onSetMacAutoRelaunch: enabled => {
      settings.update({ macAutoRelaunch: Boolean(enabled) });
      return { ok: true, macAutoRelaunch: Boolean(enabled) };
    },
    onCheckUpdates: async () => ({ available: false }),
    onStartUpdate: async () => ({ ok: false, error: 'disabled' })
  });

  const closeRuntime = await serveRuntime({
    dataDir: paths.data,
    onStop: () => {
      stop();
      closeWebUi?.();
    }
  });

  const shutdown = () => {
    stop();
    closeWebUi?.();
    closeRuntime?.();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
