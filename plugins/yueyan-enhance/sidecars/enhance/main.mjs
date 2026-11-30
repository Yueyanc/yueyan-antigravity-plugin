import { createConfigStore } from '../../src/config.mjs';
import { readSessionTelemetry } from '../../src/telemetry.mjs';
import { createQuotaService } from '../../src/quota.mjs';
import { getDictionary } from '../../src/i18n-dict.mjs';
import { relaunchMacWithDebugPort, startCdpBridge } from '../../src/cdp-bridge.mjs';
import { startSidecarServer } from '../../src/sidecar-panel.mjs';

const configStore = createConfigStore();
const quotaService = createQuotaService(configStore.dataDir);

let bridge = null;

async function buildStateForCid(cid = '') {
  const settings = configStore.get();
  const telemetry = readSessionTelemetry(cid);
  const quota = await quotaService.getQuota();
  const dictionary = getDictionary(settings.language, configStore.getCustomI18n());
  return {
    settings,
    customCss: configStore.getCustomCss(),
    dictionary,
    telemetry,
    quota
  };
}

const server = await startSidecarServer({
  configStore,
  quotaService,
  getTelemetry: cid => readSessionTelemetry(cid),
  getCdpStatus: () => bridge?.getStatus() || { connected: false, targets: 0, debugPort: null, error: '' },
  onRelaunch: () => relaunchMacWithDebugPort(configStore.dataDir)
});

console.log(`[yueyan-enhance] Sidecar HTTP listening on ${server.origin}`);

bridge = startCdpBridge({
  configStore,
  buildStateForCid,
  onStatus: msg => console.log(`[yueyan-enhance] ${msg}`)
});

const shutdown = () => {
  bridge?.stop();
  server.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
