import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteFile, getDataDir } from './config.mjs';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function poolKeyFromLabel(label = '') {
  if (/claude|gpt/i.test(label)) return 'claude';
  if (/gemini/i.test(label)) return 'gemini';
  return 'other';
}

export function createQuotaService(dataDir = getDataDir()) {
  const historyPath = join(dataDir, 'quota-history.json');
  let state = { samples: [], lastQuota: null, lastFetchedAt: 0 };

  try {
    if (existsSync(historyPath)) {
      const parsed = JSON.parse(readFileSync(historyPath, 'utf8'));
      if (Array.isArray(parsed?.samples)) state.samples = parsed.samples;
    }
  } catch {}

  function saveSamples() {
    const cutoff = Date.now() - SEVEN_DAYS_MS;
    state.samples = state.samples.filter(s => Number.isFinite(s.at) && s.at >= cutoff).slice(-400);
    atomicWriteFile(historyPath, JSON.stringify({ samples: state.samples }, null, 2) + '\n');
  }

  function recordPoolSample(pool, fraction, resetTime) {
    if (!Number.isFinite(fraction)) return;
    const now = Date.now();
    const prev = [...state.samples].reverse().find(s => s.pool === pool);
    if (!prev || Math.abs(prev.fraction - fraction) >= 0.0005 || prev.resetTime !== resetTime) {
      const deltaUsed = prev && prev.resetTime === resetTime && prev.fraction > fraction
        ? Number((prev.fraction - fraction).toFixed(6))
        : 0;
      state.samples.push({ at: now, pool, fraction, resetTime, deltaUsed });
      saveSamples();
    }
  }

  function estimateWeeklyRemaining(pool, currentFiveHourFraction) {
    const cutoff = Date.now() - SEVEN_DAYS_MS;
    const poolSamples = state.samples.filter(s => s.pool === pool && s.at >= cutoff);
    const totalConsumedCycles = poolSamples.reduce((acc, s) => acc + (Number(s.deltaUsed) || 0), 0);
    // Assume ~7 five-hour cycles per week as a baseline heuristic when the API only exposes 5h window
    const estimatedWeeklyUsed = Math.min(1, totalConsumedCycles / 7);
    const remaining = Math.max(0, Math.min(1, 1 - estimatedWeeklyUsed));
    return Number(Math.min(remaining, Math.max(0.01, currentFiveHourFraction)).toFixed(4));
  }

  async function fetchFromLanguageServer() {
    const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS || 'localhost:5387';
    const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
    const url = `http://${lsAddr}/exa.language_server_pb.LanguageServerService/GetUserStatus`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'x-codeium-csrf-token': csrf } : {})
      },
      body: '{}',
      signal: AbortSignal.timeout(4000)
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const userStatus = data?.userStatus || {};
    const configs = userStatus?.cascadeModelConfigData?.clientModelConfigs || [];

    const pools = new Map();
    for (const cfg of configs) {
      const q = cfg?.quotaInfo;
      if (!q || typeof q.remainingFraction !== 'number') continue;
      const pool = poolKeyFromLabel(cfg.label || '');
      if (!pools.has(pool)) {
        pools.set(pool, {
          pool,
          label: pool === 'gemini' ? 'Gemini' : pool === 'claude' ? 'Claude / 3P' : 'Other',
          fiveHourRemaining: Number(q.remainingFraction.toFixed(4)),
          resetTime: q.resetTime || '',
          models: []
        });
      }
      pools.get(pool).models.push(cfg.label);
    }

    const bucketList = [];
    for (const entry of pools.values()) {
      recordPoolSample(entry.pool, entry.fiveHourRemaining, entry.resetTime);
      bucketList.push({
        ...entry,
        weeklyRemaining: estimateWeeklyRemaining(entry.pool, entry.fiveHourRemaining)
      });
    }

    const primary = bucketList.find(b => b.pool === 'gemini') || bucketList[0] || null;

    return {
      ok: true,
      email: userStatus.email || '',
      tier: userStatus.userTier?.name || userStatus.planStatus?.planInfo?.planName || '',
      primary: primary || {
        pool: 'gemini',
        label: 'Gemini',
        fiveHourRemaining: 1,
        weeklyRemaining: 1,
        resetTime: ''
      },
      buckets: bucketList,
      updatedAt: Date.now()
    };
  }

  return {
    async getQuota(force = false) {
      if (!force && state.lastQuota && Date.now() - state.lastFetchedAt < 15_000) {
        return state.lastQuota;
      }
      try {
        const quota = await fetchFromLanguageServer();
        state.lastQuota = quota;
        state.lastFetchedAt = Date.now();
        return quota;
      } catch (error) {
        return state.lastQuota || {
          ok: false,
          error: error.message,
          primary: { pool: 'gemini', label: 'Gemini', fiveHourRemaining: 1, weeklyRemaining: 1, resetTime: '' },
          buckets: [],
          updatedAt: Date.now()
        };
      }
    }
  };
}
