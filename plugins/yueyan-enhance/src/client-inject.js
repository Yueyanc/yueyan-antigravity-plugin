(() => {
  if (window.__YUEYAN_ENHANCE__?.version === '1.4.0') {
    return;
  }
  if (window.__YUEYAN_ENHANCE__?.dispose) {
    try { window.__YUEYAN_ENHANCE__.dispose(); } catch {}
  }

  const STYLE_ID = 'yueyan-enhance-style';
  const CUSTOM_CSS_ID = 'yueyan-enhance-custom-css';
  const HUD_ID = 'yueyan-enhance-hud';
  const MAX_CACHE = 6000;

  const BUBBLE_COLORS = {
    accent: '#2F75C3',
    slate: '#475569',
    ocean: '#0284C7',
    sage: '#059669',
    sand: '#B45309',
    plum: '#7C3AED'
  };

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'SVG', 'MATH', 'CANVAS', 'INPUT', 'TEXTAREA'
  ]);
  const PROTECTED_CONTAINER_SELECTOR = [
    '[data-yueyan-hud]',
    '.monaco-editor',
    '.monaco-diff-editor',
    '.xterm',
    '[data-lexical-editor="true"]',
    '[data-testid="user-message-content"]',
    '[data-testid="markdown-content"]',
    '.prose',
    '.markdown-body'
  ].join(', ');

  const ALLOW_OVERRIDE_SELECTOR = [
    'button[data-testid="thinking-collapsible-trigger"]',
    '[data-testid="queued-decorators"]',
    '[data-testid="user-message-actions"]'
  ].join(', ');

  const ENGLISH_MONTHS = {
    january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
    may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
    september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12
  };

  let currentState = { settings: null, customCss: '', telemetry: {}, quota: {}, showHud: true };
  let dict = {};
  let lowerDict = new Map();
  const transCache = new Map();
  let observer = null;
  let flushTimer = null;
  const pendingRoots = new Set();
  let activePopover = '';
  const originalTextMap = new WeakMap();

  function rebuildDictionary(nextDict) {
    dict = nextDict && typeof nextDict === 'object' ? nextDict : {};
    lowerDict = new Map();
    transCache.clear();
    for (const [k, v] of Object.entries(dict)) {
      const lk = k.toLowerCase();
      if (!lowerDict.has(lk)) lowerDict.set(lk, v);
    }
  }

  function cacheSet(key, val) {
    if (transCache.size >= MAX_CACHE) {
      const first = transCache.keys().next().value;
      if (first !== undefined) transCache.delete(first);
    }
    transCache.set(key, val);
  }

  function formatTokens(n) {
    const v = Number(n) || 0;
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
    return String(v);
  }

  function formatDurationCn(str) {
    return String(str || '').trim()
      .replace(/^<\s*1\s*m(?:in(?:ute)?s?)?$/i, '不到 1 分钟')
      .replace(/(\d+)\s*d(?:ays?)?\b/gi, '$1 天 ')
      .replace(/(\d+)\s*h(?:(?:ou)?rs?)?\b/gi, '$1 小时 ')
      .replace(/(\d+)\s*m(?:in(?:ute)?s?)?\b(?!\s*o)/gi, '$1 分钟 ')
      .replace(/(\d+)\s*s(?:ec(?:ond)?s?)?\b/gi, '$1 秒 ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatResetTime(iso) {
    if (!iso) return '-';
    const diff = Date.parse(iso) - Date.now();
    if (!Number.isFinite(diff) || diff <= 0) return '即将重置';
    const mins = Math.floor(diff / 60000);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins}m`;
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#2F75C3').replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) || 47;
    const g = parseInt(clean.slice(2, 4), 16) || 117;
    const b = parseInt(clean.slice(4, 6), 16) || 195;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function applyAppearance(settings, customCss) {
    let styleEl = document.getElementById(STYLE_ID);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      document.head.appendChild(styleEl);
    }

    if (!settings?.enabled) {
      styleEl.textContent = '';
      const customEl = document.getElementById(CUSTOM_CSS_ID);
      if (customEl) customEl.textContent = '';
      return;
    }

    const rules = [];

    if (settings.compact) {
      rules.push(`
        body { line-height: 1.42; }
        main p { margin-block: 0.35em; }
        main ul, main ol { margin-block: 0.3em; }
      `);
    }

    if (settings.customFont) {
      const safeFont = settings.customFont.replace(/['"\\]/g, '');
      rules.push(`
        body, button, input, textarea, select {
          font-family: "${safeFont}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
        }
      `);
    }

    if (settings.customFontWeight > 0) {
      rules.push(`body { font-weight: ${settings.customFontWeight}; }`);
    }

    if (settings.userBubbleTint) {
      const baseColor = settings.userBubblePreset === 'custom'
        ? settings.userBubbleColor
        : (BUBBLE_COLORS[settings.userBubblePreset] || BUBBLE_COLORS.accent);
      const bgAlpha = Math.max(0.06, Math.min(0.45, (settings.userBubbleStrength || 18) / 100));
      const borderAlpha = Math.min(0.6, bgAlpha + 0.14);
      rules.push(`
        [data-role="user"], [data-message-author-role="user"] {
          background-color: ${hexToRgba(baseColor, bgAlpha)} !important;
          border: 1px solid ${hexToRgba(baseColor, borderAlpha)} !important;
          border-radius: 12px !important;
        }
      `);
    }

    rules.push(`
      #${HUD_ID} {
        position: fixed;
        right: 16px;
        bottom: 14px;
        z-index: 99990;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--background, #18181b) 92%, transparent);
        border: 1px solid color-mix(in srgb, var(--border, #3f3f46) 80%, transparent);
        color: var(--foreground, #e4e4e7);
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
        backdrop-filter: blur(8px);
        user-select: none;
      }
      #${HUD_ID} .ye-chip {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 6px;
        border-radius: 999px;
        cursor: pointer;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
      }
      #${HUD_ID} .ye-chip:hover {
        background: color-mix(in srgb, var(--muted, #27272a) 80%, transparent);
      }
      #${HUD_ID} .ye-sep {
        width: 1px;
        height: 12px;
        background: color-mix(in srgb, var(--border, #3f3f46) 75%, transparent);
      }
      #${HUD_ID} .ye-pop {
        position: absolute;
        right: 0;
        bottom: calc(100% + 10px);
        min-width: 240px;
        padding: 10px 12px;
        border-radius: 10px;
        background: var(--popover, #18181b);
        color: var(--popover-foreground, #f4f4f5);
        border: 1px solid var(--border, #3f3f46);
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
        text-align: left;
        z-index: 99999;
      }
      #${HUD_ID} .ye-pop-title {
        font-weight: 600;
        font-size: 12px;
        margin-bottom: 6px;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      #${HUD_ID} .ye-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 2px 0;
        color: var(--muted-foreground, #a1a1aa);
      }
      #${HUD_ID} .ye-row strong {
        color: var(--foreground, #f4f4f5);
        font-weight: 500;
      }
    `);

    styleEl.textContent = rules.join('\n');

    let customEl = document.getElementById(CUSTOM_CSS_ID);
    if (!customEl) {
      customEl = document.createElement('style');
      customEl.id = CUSTOM_CSS_ID;
      document.head.appendChild(customEl);
    }
    customEl.textContent = settings.customCssEnabled ? (customCss || '') : '';
  }

  function isFontIconElement(el) {
    if (!el || !el.classList) return false;
    return (
      el.classList.contains('google-symbols') ||
      el.classList.contains('material-symbols-outlined') ||
      el.classList.contains('material-symbols-rounded') ||
      el.classList.contains('material-icons')
    );
  }

  function shouldSkipNode(node) {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return true;
    if (SKIP_TAGS.has(el.tagName) || isFontIconElement(el)) return true;
    if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true' || el.getAttribute?.('role') === 'textbox') {
      return true;
    }
    if (el.closest?.(ALLOW_OVERRIDE_SELECTOR)) return false;
    if (el.closest?.('[data-testid="project-header"], button[data-project-card="true"]')) return true;
    if (el.closest?.(PROTECTED_CONTAINER_SELECTOR)) return true;
    return false;
  }

  const DYNAMIC_ZH_RULES = [
    [/^(\d+)\s+files?\s+changed$/i, (_, n) => `${n} 个文件变更`],
    [/^(\d+)\s+lines?(?:\s+changed)?$/i, (_, n) => `${n} 行`],
    [/^(\d+)\s*s(?:ec(?:ond)?s?)?\s+ago$/i, (_, n) => `${n} 秒前`],
    [/^(\d+)\s*m(?:in(?:ute)?s?)?\s+ago$/i, (_, n) => `${n} 分钟前`],
    [/^(\d+)\s*h(?:(?:ou)?rs?)?\s+ago$/i, (_, n) => `${n} 小时前`],
    [/^(\d+)\s*d(?:ays?)?\s+ago$/i, (_, n) => `${n} 天前`],
    [/^(\d+)\s*w(?:eeks?)?\s+ago$/i, (_, n) => `${n} 周前`],
    [/^(\d+)\s*mo(?:nths?)?\s+ago$/i, (_, n) => `${n} 个月前`],
    [/^just now$/i, () => '刚刚'],
    [/^Resets in\s+(.+)$/i, (_, d) => `${formatDurationCn(d)}后重置`],
    [/^Thought for\s+(.+)$/i, (_, d) => `思考了 ${formatDurationCn(d)}`],
    [/^Worked for\s+(.+)$/i, (_, d) => `用时 ${formatDurationCn(d)}`],
    [/^Step\s+(\d+)\s+of\s+(\d+)$/i, (_, a, b) => `第 ${a} / ${b} 步`],
    [/^Showing\s+(\d+)\s+of\s+(\d+)$/i, (_, a, b) => `显示 ${a} / ${b}`],
    [/^(\d+)\s+steps?$/i, (_, n) => `${n} 个步骤`],
    [/^(\d+)\s+tasks?\s+done$/i, (_, n) => `已完成 ${n} 项任务`],
    [/^(\d+)\s+tools?\s+used$/i, (_, n) => `调用了 ${n} 个工具`],
    [/^Edited\s+(\d+)\s+files?$/i, (_, n) => `已编辑 ${n} 个文件`],
    [/^Read\s+(\d+)\s+files?$/i, (_, n) => `已读取 ${n} 个文件`],
    [/^Ran\s+(\d+)\s+commands?$/i, (_, n) => `已运行 ${n} 条命令`],
    [/^Searched\s+(\d+)\s+times?$/i, (_, n) => `已搜索 ${n} 次`],
    [/^(\d+)\s+results?$/i, (_, n) => `${n} 条结果`],
    [/^(\d+)\s+matches?$/i, (_, n) => `${n} 处匹配`],
    [/^(\d+)\s+changes?$/i, (_, n) => `${n} 处变更`],
    [/^(\d+)\s+conversations?$/i, (_, n) => `${n} 个会话`],
    [/^(\d+)\s+projects?$/i, (_, n) => `${n} 个项目`],
    [/^(\d+)\s+plugins?$/i, (_, n) => `${n} 个插件`],
    [/^(\d+)\s+skills?$/i, (_, n) => `${n} 个技能`],
    [/^(\d+)\s+selected$/i, (_, n) => `已选择 ${n} 项`],
    [/^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?$/, (_, mon, day, yr) => {
      const m = ENGLISH_MONTHS[mon.toLowerCase()];
      if (!m) return '';
      return yr ? `${yr}年${m}月${day}日` : `${m}月${day}日`;
    }]
  ];

  function lookupTranslation(trimmed) {
    if (!trimmed || trimmed.length > 500) return '';
    if (!/[A-Za-z]/.test(trimmed)) return '';
    if (transCache.has(trimmed)) return transCache.get(trimmed);

    let result = dict[trimmed] || '';

    if (!result) {
      const collapsed = trimmed.replace(/\s+/g, ' ');
      result = dict[collapsed] || lowerDict.get(collapsed.toLowerCase()) || '';

      // Strip trailing punctuation (: / ... / …) and re-match
      if (!result) {
        const pm = collapsed.match(/^(.+?)(\s*(?::|：|\.\.\.|…))$/);
        if (pm) {
          const base = dict[pm[1]] || lowerDict.get(pm[1].toLowerCase());
          if (base) {
            const suffix = pm[2].includes(':') ? '：' : pm[2].includes('...') ? '…' : pm[2];
            result = base + suffix;
          }
        }
      }

      if (!result) {
        const lang = currentState?.settings?.language || 'zh-CN';
        if (lang === 'zh-CN' || lang === 'zh-TW') {
          for (const [re, fmt] of DYNAMIC_ZH_RULES) {
            const m = collapsed.match(re);
            if (m) {
              const out = fmt(...m);
              if (out) {
                result = out;
                break;
              }
            }
          }
        }
      }
    }

    cacheSet(trimmed, result);
    return result;
  }

  function translateTextNode(node) {
    if (shouldSkipNode(node)) return;
    if (!originalTextMap.has(node)) {
      originalTextMap.set(node, node.nodeValue || '');
    }
    const raw = originalTextMap.get(node);
    const trimmed = raw.trim();
    if (!trimmed) return;

    const translated = lookupTranslation(trimmed);
    if (translated) {
      const idx = raw.indexOf(trimmed);
      const next = idx === -1 ? translated : (raw.slice(0, idx) + translated + raw.slice(idx + trimmed.length));
      if (node.nodeValue !== next) node.nodeValue = next;
    } else if (node.nodeValue !== raw) {
      node.nodeValue = raw;
    }
  }

  function translateElementAttributes(el) {
    if (shouldSkipNode(el)) return;
    for (const attr of ['placeholder', 'title', 'aria-label']) {
      const val = el.getAttribute(attr);
      if (!val) continue;
      const origKey = `data-ye-orig-${attr}`;
      if (!el.hasAttribute(origKey)) el.setAttribute(origKey, val);
      const orig = el.getAttribute(origKey);
      const next = lookupTranslation(orig?.trim() || '') || orig;
      if (next && val !== next) el.setAttribute(attr, next);
    }
  }

  function translateTree(root, maxNodes = 3500) {
    if (!root || !currentState?.settings?.enabled) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    let count = 0;
    while ((node = walker.nextNode())) {
      translateTextNode(node);
      if (++count >= maxNodes) break;
    }
    if (root.querySelectorAll) {
      let attrCount = 0;
      for (const el of root.querySelectorAll('[placeholder],[title],[aria-label]')) {
        translateElementAttributes(el);
        if (++attrCount >= 500) break;
      }
    }
  }

  function withObserverPaused(fn) {
    if (observer) observer.disconnect();
    try {
      fn();
    } finally {
      if (observer && document.body && currentState?.settings?.enabled) {
        observer.observe(document.body, { childList: true, subtree: true });
      }
    }
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (!pendingRoots.size || !currentState?.settings?.enabled) {
        pendingRoots.clear();
        return;
      }
      const batch = Array.from(pendingRoots).slice(0, 80);
      pendingRoots.clear();
      withObserverPaused(() => {
        for (const node of batch) {
          if (!node?.isConnected) continue;
          if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
          else if (node.nodeType === Node.ELEMENT_NODE) translateTree(node, 500);
        }
      });
    }, 120);
  }

  function startI18nObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(mutations => {
      if (!currentState?.settings?.enabled) return;
      for (const m of mutations) {
        if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            if (added.nodeType === Node.ELEMENT_NODE || added.nodeType === Node.TEXT_NODE) {
              if (!shouldSkipNode(added)) pendingRoots.add(added);
            }
          }
        }
      }
      if (pendingRoots.size) scheduleFlush();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function ringSvg(percent, color, size = 16) {
    const r = 6;
    const c = 2 * Math.PI * r;
    const pct = Math.max(0, Math.min(100, Number(percent) || 0));
    const offset = c * (1 - pct / 100);
    return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="${r}" fill="none" stroke="rgba(161,161,170,0.28)" stroke-width="2"/>
      <circle cx="8" cy="8" r="${r}" fill="none" stroke="${color}" stroke-width="2"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
        stroke-linecap="round" transform="rotate(-90 8 8)"/>
    </svg>`;
  }

  function dualRingSvg(outerPct, innerPct) {
    const c1 = 2 * Math.PI * 6.5;
    const c2 = 2 * Math.PI * 3.8;
    const o1 = c1 * (1 - Math.max(0, Math.min(100, outerPct)) / 100);
    const o2 = c2 * (1 - Math.max(0, Math.min(100, innerPct)) / 100);
    const col1 = outerPct < 15 ? '#ef4444' : outerPct < 35 ? '#f59e0b' : '#38bdf8';
    const col2 = innerPct < 15 ? '#ef4444' : innerPct < 35 ? '#f59e0b' : '#818cf8';
    return `<svg width="17" height="17" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="rgba(161,161,170,0.25)" stroke-width="1.8"/>
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="${col1}" stroke-width="1.8"
        stroke-dasharray="${c1.toFixed(1)}" stroke-dashoffset="${o1.toFixed(1)}"
        stroke-linecap="round" transform="rotate(-90 8 8)"/>
      <circle cx="8" cy="8" r="3.8" fill="none" stroke="rgba(161,161,170,0.25)" stroke-width="1.8"/>
      <circle cx="8" cy="8" r="3.8" fill="none" stroke="${col2}" stroke-width="1.8"
        stroke-dasharray="${c2.toFixed(1)}" stroke-dashoffset="${o2.toFixed(1)}"
        stroke-linecap="round" transform="rotate(-90 8 8)"/>
    </svg>`;
  }

  function sparklineSvg(series) {
    if (!series?.length) return '<div style="color:#a1a1aa;font-size:11px">暂无生成记录</div>';
    const w = 210, h = 42;
    const values = series.map(s => s.tps);
    const max = Math.max(10, ...values);
    const pts = values.map((v, idx) => {
      const x = values.length === 1 ? w / 2 : (idx / (values.length - 1)) * (w - 8) + 4;
      const y = h - 4 - (v / max) * (h - 10);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;margin:6px 0">
      <polyline fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/>
    </svg>`;
  }

  function renderHud() {
    const settings = currentState?.settings;
    let hud = document.getElementById(HUD_ID);

    if (!currentState.showHud || !settings?.enabled || (!settings.contextRing && !settings.speedStats && !settings.dualQuotaRing)) {
      if (hud) hud.remove();
      return;
    }

    if (!hud) {
      hud = document.createElement('div');
      hud.id = HUD_ID;
      hud.setAttribute('data-yueyan-hud', '1');
      document.body.appendChild(hud);
      document.addEventListener('click', ev => {
        if (hud && !hud.contains(ev.target) && activePopover) {
          activePopover = '';
          renderHud();
        }
      });
    }

    const t = currentState.telemetry || {};
    const ctx = t.context || {};
    const spd = t.speed || {};
    const q = currentState.quota || {};
    const primary = q.primary || { fiveHourRemaining: 1, weeklyRemaining: 1 };

    const ctxColor = ctx.percent > 85 ? '#ef4444' : ctx.percent > 65 ? '#f59e0b' : '#22c55e';
    const fiveH = Math.round((primary.fiveHourRemaining ?? 1) * 100);
    const weekH = Math.round((primary.weeklyRemaining ?? 1) * 100);

    const parts = [];

    if (settings.contextRing) {
      const pop = activePopover === 'ctx' ? `
        <div class="ye-pop">
          <div class="ye-pop-title"><span>上下文窗口</span><span>${ctx.percent || 0}%</span></div>
          <div class="ye-row"><span>当前占用</span><strong>${formatTokens(ctx.used)} / ${formatTokens(ctx.limit)}</strong></div>
          <div class="ye-row"><span>新增输入</span><strong>${formatTokens(ctx.freshInput)}</strong></div>
          <div class="ye-row"><span>缓存命中</span><strong>${formatTokens(ctx.cacheRead)} (${ctx.cacheHitRate || 0}%)</strong></div>
          <div class="ye-row"><span>模型输出</span><strong>${formatTokens(ctx.output)}</strong></div>
          <div class="ye-row"><span>压缩次数</span><strong>${ctx.compactions || 0}</strong></div>
        </div>` : '';
      parts.push(`<button class="ye-chip" data-ye-toggle="ctx" title="上下文占用">${ringSvg(ctx.percent, ctxColor)}<span>${ctx.percent || 0}%</span>${pop}</button>`);
    }

    if (settings.speedStats) {
      const pop = activePopover === 'spd' ? `
        <div class="ye-pop">
          <div class="ye-pop-title"><span>生成速度</span><span>${spd.currentTps || 0} tok/s</span></div>
          ${sparklineSvg(spd.series)}
          <div class="ye-row"><span>平均速度</span><strong>${spd.avgTps || 0} tok/s</strong></div>
          <div class="ye-row"><span>累计输出</span><strong>${formatTokens(spd.totalOutputTokens)}</strong></div>
          <div class="ye-row"><span>统计步数</span><strong>${spd.totalSteps || 0}</strong></div>
        </div>` : '';
      parts.push(`<button class="ye-chip" data-ye-toggle="spd" title="生成速度"><span>⚡ ${spd.currentTps || 0} t/s</span>${pop}</button>`);
    }

    if (settings.dualQuotaRing) {
      const bucketRows = (q.buckets || []).map(b => `
        <div class="ye-row">
          <span>${b.label} (5h / 周)</span>
          <strong>${Math.round(b.fiveHourRemaining * 100)}% / ${Math.round(b.weeklyRemaining * 100)}%</strong>
        </div>
        <div class="ye-row"><span>重置倒计时</span><strong>${formatResetTime(b.resetTime)}</strong></div>
      `).join('') || '<div class="ye-row"><span>状态</span><strong>已连接本地配额</strong></div>';

      const pop = activePopover === 'quota' ? `
        <div class="ye-pop">
          <div class="ye-pop-title"><span>双环额度 (5h / 周)</span><span>${fiveH}% / ${weekH}%</span></div>
          ${bucketRows}
        </div>` : '';
      parts.push(`<button class="ye-chip" data-ye-toggle="quota" title="5小时 + 周限额">${dualRingSvg(fiveH, weekH)}<span>${fiveH}%</span>${pop}</button>`);
    }

    hud.innerHTML = parts.join('<span class="ye-sep"></span>');
    hud.querySelectorAll('[data-ye-toggle]').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        const key = btn.getAttribute('data-ye-toggle');
        activePopover = activePopover === key ? '' : key;
        renderHud();
      });
    });
  }

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    currentState.settings = cfg.settings;
    currentState.customCss = cfg.customCss || '';
    currentState.showHud = cfg.showHud !== false;
    rebuildDictionary(cfg.dictionary);
    applyAppearance(cfg.settings, cfg.customCss);
    if (cfg.settings?.enabled) {
      startI18nObserver();
      withObserverPaused(() => translateTree(document.body, 4000));
    } else if (observer) {
      observer.disconnect();
    }
    renderHud();
  }

  function applyMetrics(metrics) {
    if (!metrics || typeof metrics !== 'object') return;
    currentState.telemetry = metrics.telemetry || {};
    currentState.quota = metrics.quota || {};
    renderHud();
  }

  function dispose() {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    if (observer) { observer.disconnect(); observer = null; }
    pendingRoots.clear();
  }

  window.__YUEYAN_ENHANCE__ = { version: '1.4.0', applyConfig, applyMetrics, dispose };
})();
