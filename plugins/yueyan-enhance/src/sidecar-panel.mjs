import http from 'node:http';
import { getDictionary } from './i18n-dict.mjs';
import { SUPPORTED_LANGUAGES, BUBBLE_PRESETS } from './config.mjs';

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 128 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

function renderPanelHtml() {
  const langOptions = SUPPORTED_LANGUAGES.map(l => `<option value="${l}">${l}</option>`).join('');
  const presetOptions = BUBBLE_PRESETS.map(p => `<option value="${p}">${p}</option>`).join('');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Yueyan Enhance</title>
<style>
  :root { color-scheme: light dark; --bg:#0f172a; --card:#1e293b; --fg:#f8fafc; --muted:#94a3b8; --border:#334155; --accent:#38bdf8; }
  @media (prefers-color-scheme: light) {
    :root { --bg:#f8fafc; --card:#ffffff; --fg:#0f172a; --muted:#64748b; --border:#e2e8f0; --accent:#0284c7; }
  }
  * { box-sizing: border-box; }
  body { margin:0; padding:16px; font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:var(--bg); color:var(--fg); }
  h1 { font-size:16px; margin:0 0 4px; }
  .sub { color:var(--muted); margin:0 0 14px; font-size:12px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:12px 14px; margin-bottom:12px; }
  .card h2 { font-size:13px; margin:0 0 10px; color:var(--fg); }
  .row { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:6px 0; border-top:1px solid var(--border); }
  .row:first-of-type { border-top:0; }
  .label { display:flex; flex-direction:column; gap:2px; }
  .hint { font-size:11px; color:var(--muted); }
  select, input[type="text"], input[type="color"], textarea {
    background:var(--bg); color:var(--fg); border:1px solid var(--border); border-radius:6px; padding:5px 8px; font:inherit;
  }
  textarea { width:100%; min-height:90px; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; margin-top:8px; }
  button { background:var(--accent); color:#fff; border:0; border-radius:6px; padding:6px 12px; font:inherit; font-weight:500; cursor:pointer; }
  button.secondary { background:transparent; color:var(--fg); border:1px solid var(--border); }
  .status-pill { display:inline-flex; align-items:center; gap:6px; padding:3px 9px; border-radius:999px; font-size:11px; border:1px solid var(--border); }
  .dot { width:8px; height:8px; border-radius:50%; background:#f59e0b; }
  .dot.ok { background:#22c55e; }
</style>
</head>
<body>
  <h1>Yueyan Enhance</h1>
  <p class="sub">多语言界面 · 外观定制 · 上下文 / 速度 / 双环额度（零动效）</p>

  <div class="card">
    <div class="row">
      <div class="label">
        <strong>连接状态</strong>
        <span id="cdp-detail" class="hint">正在检测 Antigravity 调试接口...</span>
      </div>
      <span class="status-pill"><span id="cdp-dot" class="dot"></span><span id="cdp-text">检测中</span></span>
    </div>
    <div class="row">
      <div class="label">
        <span>以增强模式重启 Antigravity</span>
        <span class="hint">自动附带 --remote-debugging-port=0 挂载界面增强</span>
      </div>
      <button id="btn-relaunch">一键重启挂载</button>
    </div>
    <div class="row">
      <div class="label">
        <span>macOS 冷启动自动挂载</span>
        <span class="hint">普通图标打开后自动带调试端口重开一次（防重启丢失汉化）</span>
      </div>
      <input type="checkbox" id="s-macAutoRelaunch" />
    </div>
  </div>

  <div class="card">
    <h2>语言与外观</h2>
    <div class="row">
      <div class="label"><span>启用增强插件</span></div>
      <input type="checkbox" id="s-enabled" />
    </div>
    <div class="row">
      <div class="label"><span>界面语言</span><span class="hint">支持 custom-i18n.json 覆盖</span></div>
      <select id="s-language">${langOptions}</select>
    </div>
    <div class="row">
      <div class="label"><span>紧凑排版</span><span class="hint">收紧正文行高与段落间距</span></div>
      <input type="checkbox" id="s-compact" />
    </div>
    <div class="row">
      <div class="label"><span>自定义字体</span><span class="hint">例如 PingFang SC / Inter</span></div>
      <input type="text" id="s-customFont" placeholder="跟随系统" style="width:160px" />
    </div>
    <div class="row">
      <div class="label"><span>字体字重</span></div>
      <select id="s-customFontWeight">
        <option value="0">默认</option>
        <option value="300">300</option>
        <option value="400">400</option>
        <option value="500">500</option>
        <option value="600">600</option>
        <option value="700">700</option>
      </select>
    </div>
    <div class="row">
      <div class="label"><span>用户消息气泡着色</span></div>
      <input type="checkbox" id="s-userBubbleTint" />
    </div>
    <div class="row">
      <div class="label"><span>气泡色板 / 自定义颜色</span></div>
      <div style="display:flex;gap:6px;align-items:center">
        <select id="s-userBubblePreset">${presetOptions}</select>
        <input type="color" id="s-userBubbleColor" />
      </div>
    </div>
    <div class="row">
      <div class="label"><span>启用自定义 CSS (custom.css)</span></div>
      <input type="checkbox" id="s-customCssEnabled" />
    </div>
    <textarea id="s-customCss" placeholder="/* 在此编写自定义样式，点击保存即时热重载 */"></textarea>
    <div style="margin-top:8px;display:flex;gap:8px">
      <button id="btn-save-css">保存 CSS</button>
      <button id="btn-reset" class="secondary">恢复默认</button>
    </div>
  </div>

  <div class="card">
    <h2>实时指标（无动效）</h2>
    <div class="row">
      <div class="label"><span>上下文占用圆环</span><span class="hint">显示百分比与缓存命中拆解</span></div>
      <input type="checkbox" id="s-contextRing" />
    </div>
    <div class="row">
      <div class="label"><span>生成速度码表</span><span class="hint">显示 tokens/s 与吞吐折线图</span></div>
      <input type="checkbox" id="s-speedStats" />
    </div>
    <div class="row">
      <div class="label"><span>双环额度指示器</span><span class="hint">外环 5 小时限额 + 内环周限额</span></div>
      <input type="checkbox" id="s-dualQuotaRing" />
    </div>
  </div>

<script>
const $ = id => document.getElementById(id);

async function loadState() {
  const res = await fetch('/api/state', { cache: 'no-store' });
  const data = await res.json();
  const s = data.settings;
  $('s-enabled').checked = !!s.enabled;
  $('s-language').value = s.language;
  $('s-compact').checked = !!s.compact;
  $('s-customFont').value = s.customFont || '';
  $('s-customFontWeight').value = String(s.customFontWeight || 0);
  $('s-userBubbleTint').checked = !!s.userBubbleTint;
  $('s-userBubblePreset').value = s.userBubblePreset;
  $('s-userBubbleColor').value = s.userBubbleColor || '#2F75C3';
  $('s-customCssEnabled').checked = !!s.customCssEnabled;
  $('s-customCss').value = data.customCss || '';
  $('s-contextRing').checked = !!s.contextRing;
  $('s-speedStats').checked = !!s.speedStats;
  $('s-dualQuotaRing').checked = !!s.dualQuotaRing;
  $('s-macAutoRelaunch').checked = s.macAutoRelaunch !== false;

  const cdp = data.cdp || {};
  $('cdp-dot').className = cdp.connected ? 'dot ok' : 'dot';
  $('cdp-text').textContent = cdp.connected ? ('已挂载 (' + cdp.targets + ')') : '等待调试端口';
  $('cdp-detail').textContent = cdp.connected
    ? ('已连接到端口 ' + cdp.debugPort)
    : (cdp.error || '点击右侧按钮以增强模式重启一次即可挂载');
}

async function savePatch(patch) {
  await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
}

for (const key of ['enabled', 'compact', 'userBubbleTint', 'customCssEnabled', 'contextRing', 'speedStats', 'dualQuotaRing', 'macAutoRelaunch']) {
  $('s-' + key).addEventListener('change', e => savePatch({ [key]: e.target.checked }));
}
$('s-language').addEventListener('change', e => savePatch({ language: e.target.value }));
$('s-customFont').addEventListener('change', e => savePatch({ customFont: e.target.value }));
$('s-customFontWeight').addEventListener('change', e => savePatch({ customFontWeight: Number(e.target.value) }));
$('s-userBubblePreset').addEventListener('change', e => savePatch({ userBubblePreset: e.target.value }));
$('s-userBubbleColor').addEventListener('change', e => savePatch({ userBubbleColor: e.target.value }));

$('btn-save-css').addEventListener('click', async () => {
  await fetch('/api/custom-css', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ css: $('s-customCss').value })
  });
});

$('btn-reset').addEventListener('click', async () => {
  await fetch('/api/reset', { method: 'POST' });
  await loadState();
});

$('btn-relaunch').addEventListener('click', async () => {
  $('btn-relaunch').disabled = true;
  await fetch('/api/relaunch', { method: 'POST' });
  setTimeout(() => { $('btn-relaunch').disabled = false; }, 3000);
});

loadState();
setInterval(loadState, 4000);
</script>
</body>
</html>`;
}

export async function startSidecarServer({ configStore, quotaService, getTelemetry, getCdpStatus, onRelaunch }) {
  const requestedPort = Number(
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ||
    process.env.PORT ||
    process.env.SIDECAR_PORT ||
    0
  );

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderPanelHtml());
      return;
    }

    if (req.method === 'GET' && url.pathname === '/healthz') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      const settings = configStore.get();
      const cid = url.searchParams.get('cid') || '';
      const telemetry = getTelemetry(cid);
      const quota = await quotaService.getQuota();
      const dictionary = getDictionary(settings.language, configStore.getCustomI18n());
      sendJson(res, 200, {
        settings,
        customCss: configStore.getCustomCss(),
        dictionary,
        telemetry,
        quota,
        cdp: getCdpStatus()
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/settings') {
      try {
        const body = await readJsonBody(req);
        const updated = configStore.update(body);
        sendJson(res, 200, { ok: true, settings: updated });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/custom-css') {
      try {
        const body = await readJsonBody(req);
        configStore.setCustomCss(body.css || '');
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      const reset = configStore.reset();
      sendJson(res, 200, { ok: true, settings: reset });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/relaunch') {
      const result = onRelaunch();
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'not-found' });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number.isFinite(requestedPort) ? requestedPort : 0, '127.0.0.1', resolve);
  });

  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    port: address.port,
    close: () => server.close()
  };
}
