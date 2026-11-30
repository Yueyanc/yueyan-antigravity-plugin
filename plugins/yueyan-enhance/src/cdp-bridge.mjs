import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { atomicWriteFile, getAntigravityUserDataDir, getDataDir, getDevToolsPortFile } from './config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_SCRIPT_PATH = join(__dirname, 'client-inject.js');

const HUB_TITLE_RE = /Antigravity/i;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9_-]+|customizations|automations|settings)?(?:\/|$)/;
const SWARM_TARGET_RE = /^plugin:\/\/swarm--swarm_board-/i;

function isLoopbackPage(target) {
  try {
    const u = new URL(target.url || '');
    return target.type === 'page' && ['http:', 'https:'].includes(u.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

function isSwarmTarget(target) {
  return target?.type === 'iframe' && SWARM_TARGET_RE.test(target?.url || '');
}

function isAntigravityTarget(target) {
  if (isSwarmTarget(target)) return true;
  if (!isLoopbackPage(target)) return false;
  try {
    const u = new URL(target.url);
    return HUB_TITLE_RE.test(target.title || '') || HUB_PATH_RE.test(u.pathname);
  } catch {
    return false;
  }
}

export function readDebugPort(portFile = getDevToolsPortFile()) {
  try {
    if (!existsSync(portFile)) return null;
    const lines = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
    const port = Number(lines[0]);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
    return { port, wsPath: lines[1] || '' };
  } catch {
    return null;
  }
}

async function listCdpTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2500) });
  if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
  return await res.json();
}

function connectWebSocketCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    const listeners = new Set();

    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('CDP WebSocket timeout'));
    }, 4000);

    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        onEvent(fn) { listeners.add(fn); },
        send(method, params = {}) {
          if (ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP closed'));
          return new Promise((res, rej) => {
            const id = ++seq;
            const t = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`CDP ${method} timeout`));
            }, 8000);
            pending.set(id, { res, rej, t });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try { ws.close(); } catch {}
        }
      });
    });

    ws.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.t);
        if (msg.error) entry.rej(new Error(msg.error.message || 'CDP error'));
        else entry.res(msg.result);
      } else {
        for (const fn of listeners) {
          try { fn(msg); } catch {}
        }
      }
    });

    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('CDP WebSocket error'));
    });

    ws.addEventListener('close', () => {
      for (const entry of pending.values()) {
        clearTimeout(entry.t);
        entry.rej(new Error('CDP closed'));
      }
      pending.clear();
    });
  });
}

const SCRUB_ENV_EXACT = new Set([
  'ELECTRON_RUN_AS_NODE',
  'NODE_OPTIONS',
  'NODE_USE_ENV_PROXY',
  'ANTIGRAVITY_LS_ADDRESS',
  'ANTIGRAVITY_CSRF_TOKEN',
  'ANTIGRAVITY_AGENTAPI_EXE'
]);

function buildCleanLaunchEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    const upper = key.toUpperCase();
    if (SCRUB_ENV_EXACT.has(upper) || upper.startsWith('ANTIGRAVITY_SIDECAR_')) {
      delete env[key];
    }
  }
  return env;
}

export function relaunchMacWithDebugPort(dataDir = getDataDir()) {
  if (process.platform !== 'darwin') return { ok: false, reason: 'not-macos' };
  const stampPath = join(dataDir, 'last-relaunch.json');
  try {
    if (existsSync(stampPath)) {
      const prev = JSON.parse(readFileSync(stampPath, 'utf8'));
      if (Date.now() - Number(prev.at || 0) < 15_000) {
        return { ok: false, reason: 'cooldown' };
      }
    }
  } catch {}

  atomicWriteFile(stampPath, JSON.stringify({ at: Date.now() }) + '\n');

  const appPath = '/Applications/Antigravity.app';
  const script = [
    "trap '' HUP TERM",
    `APP=${JSON.stringify(appPath)}`,
    'bundle_pids() { /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$1" \'{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) print pid }\'; }',
    'bundle_alive() { /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$APP/Contents/" \'{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) found=1 } END { exit !found }\'; }',
    'sleep 0.4',
    'main_pids=$(bundle_pids "$APP/Contents/MacOS/")',
    'if [ -n "$main_pids" ]; then kill -TERM $main_pids >/dev/null 2>&1 || true; fi',
    'i=0; while [ $i -lt 40 ] && bundle_alive; do sleep 0.25; i=$((i+1)); done',
    'pids=$(bundle_pids "$APP/Contents/")',
    'if [ -n "$pids" ]; then kill -TERM $pids >/dev/null 2>&1 || true; i=0; while [ $i -lt 8 ] && bundle_alive; do sleep 0.25; i=$((i+1)); done; pids=$(bundle_pids "$APP/Contents/"); if [ -n "$pids" ]; then kill -KILL $pids >/dev/null 2>&1 || true; i=0; while [ $i -lt 15 ] && bundle_alive; do sleep 0.2; i=$((i+1)); done; fi; fi',
    'sleep 1.0',
    '/usr/bin/open -a "$APP" --args --remote-debugging-port=0 >/dev/null 2>&1'
  ].join('\n');

  const child = spawn('/bin/sh', ['-c', script], {
    detached: true,
    stdio: 'ignore',
    env: buildCleanLaunchEnv()
  });
  child.unref();
  return { ok: true };
}

export function startCdpBridge({ configStore, buildConfigPayload, buildMetricsPayload, onStatus = () => {} }) {
  const sessions = new Map();
  let stopped = false;
  let lastError = '';
  let lastPort = null;
  let configVersion = 1;
  let everConnected = false;
  let missingPortPolls = 0;
  let autoRelaunchTriggered = false;

  async function pushConfigToClient(entry) {
    try {
      const cfg = { ...buildConfigPayload(), showHud: !entry.isSwarm };
      await entry.client.send('Runtime.evaluate', {
        expression: `window.__YUEYAN_ENHANCE__?.applyConfig?.(${JSON.stringify(cfg)})`,
        returnByValue: false
      });
      entry.configVersion = configVersion;
    } catch {}
  }

  async function pushMetricsToClient(entry) {
    if (entry.isSwarm) return;
    try {
      const pathRes = await entry.client.send('Runtime.evaluate', {
        expression: 'location.pathname',
        returnByValue: true
      });
      const pathname = String(pathRes?.result?.value || '');
      const m = pathname.match(/\/c\/([a-zA-Z0-9_-]+)/);
      const cid = m ? m[1] : '';
      const metrics = await buildMetricsPayload(cid);
      await entry.client.send('Runtime.evaluate', {
        expression: `window.__YUEYAN_ENHANCE__?.applyMetrics?.(${JSON.stringify(metrics)})`,
        returnByValue: false
      });
    } catch {}
  }

  async function attachTarget(target) {
    if (sessions.has(target.id) || !target.webSocketDebuggerUrl) return;
    try {
      const client = await connectWebSocketCdp(target.webSocketDebuggerUrl);
      const entry = { client, configVersion: 0, isSwarm: isSwarmTarget(target) };
      sessions.set(target.id, entry);
      everConnected = true;
      missingPortPolls = 0;
      lastError = '';
      onStatus(`Connected to ${target.title || target.id}`);

      await client.send('Page.enable').catch(() => {});
      await client.send('Runtime.enable').catch(() => {});

      const injectAndSync = async () => {
        try {
          const clientCode = readFileSync(CLIENT_SCRIPT_PATH, 'utf8');
          await client.send('Runtime.evaluate', {
            expression: clientCode,
            returnByValue: false
          });
          await pushConfigToClient(entry);
          await pushMetricsToClient(entry);
        } catch (err) {
          onStatus(`Inject error: ${err.message}`);
        }
      };

      await injectAndSync();

      client.onEvent(msg => {
        if (msg.method === 'Page.frameNavigated' && !msg.params?.frame?.parentId) {
          setTimeout(() => void injectAndSync(), 350);
        }
      });

      client.ws.addEventListener('close', () => {
        sessions.delete(target.id);
      });
    } catch (err) {
      lastError = err.message;
      sessions.delete(target.id);
    }
  }

  async function pushConfigToAll() {
    configVersion++;
    for (const entry of sessions.values()) {
      await pushConfigToClient(entry);
    }
  }

  async function pushMetricsToAll() {
    for (const entry of sessions.values()) {
      if (entry.configVersion !== configVersion) {
        await pushConfigToClient(entry);
      }
      await pushMetricsToClient(entry);
    }
  }

  const unsubscribe = configStore.subscribe(() => {
    void pushConfigToAll();
  });

  async function poll() {
    if (stopped) return;
    const info = readDebugPort();
    if (!info) {
      lastPort = null;
      lastError = '未检测到 DevToolsActivePort，请点击上方按钮以增强模式重启 Antigravity';
      missingPortPolls++;
      const cur = configStore.get();
      if (
        process.platform === 'darwin' &&
        cur.enabled !== false &&
        cur.macAutoRelaunch !== false &&
        !everConnected &&
        !autoRelaunchTriggered &&
        missingPortPolls >= 2
      ) {
        autoRelaunchTriggered = true;
        const res = relaunchMacWithDebugPort(configStore.dataDir);
        onStatus(`macOS cold-start auto-relaunch: ${JSON.stringify(res)}`);
      }
      return;
    }
    lastPort = info.port;
    try {
      const targets = await listCdpTargets(info.port);
      const hubTargets = targets.filter(isAntigravityTarget);
      for (const target of hubTargets) {
        await attachTarget(target);
      }
      await pushMetricsToAll();
    } catch (err) {
      lastError = err.message;
    }
  }

  const timer = setInterval(() => void poll(), 4000);
  timer.unref?.();
  void poll();

  return {
    getStatus() {
      return {
        connected: sessions.size > 0,
        targets: sessions.size,
        debugPort: lastPort,
        error: sessions.size > 0 ? '' : lastError
      };
    },
    pushRefresh: pushConfigToAll,
    stop() {
      stopped = true;
      clearInterval(timer);
      unsubscribe();
      for (const entry of sessions.values()) entry.client.close();
      sessions.clear();
    }
  };
}
