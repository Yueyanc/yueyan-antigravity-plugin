import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getAppDataDir } from './config.mjs';

const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

const MODEL_CONTEXT_LIMITS = [
  [/gemini[-\s]?(?:4|3|2\.5)/i, 1_000_000],
  [/claude.*(?:opus|sonnet)\s*(?:5|4\.5|4)/i, 200_000],
  [/claude/i, 200_000],
  [/gpt-?5|o3|o4/i, 200_000],
  [/gpt-?4/i, 128_000]
];

export function resolveContextLimit(modelName = '') {
  for (const [pattern, limit] of MODEL_CONTEXT_LIMITS) {
    if (pattern.test(modelName)) return limit;
  }
  return 1_000_000;
}

function transcriptFile(conversationId, appDataDir) {
  return join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
}

function findLatestConversationId(appDataDir) {
  const brainDir = join(appDataDir, 'brain');
  if (!existsSync(brainDir)) return '';
  let latestId = '';
  let latestMtime = 0;
  for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !VALID_ID_RE.test(entry.name)) continue;
    const file = transcriptFile(entry.name, appDataDir);
    try {
      const mtime = statSync(file).mtimeMs;
      if (mtime > latestMtime) {
        latestMtime = mtime;
        latestId = entry.name;
      }
    } catch {}
  }
  return latestId;
}

export function readSessionTelemetry(requestedId = '', appDataDir = getAppDataDir()) {
  const conversationId = requestedId && VALID_ID_RE.test(requestedId) && existsSync(transcriptFile(requestedId, appDataDir))
    ? requestedId
    : findLatestConversationId(appDataDir);

  if (!conversationId) {
    return {
      conversationId: '',
      model: '',
      context: { used: 0, limit: 1_000_000, percent: 0, freshInput: 0, cacheRead: 0, output: 0, cacheHitRate: 0, compactions: 0 },
      speed: { currentTps: 0, avgTps: 0, totalOutputTokens: 0, totalSteps: 0, series: [] }
    };
  }

  const file = transcriptFile(conversationId, appDataDir);
  let lines = [];
  try {
    lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => { try { return JSON.parse(line); } catch { return null; } })
      .filter(Boolean);
  } catch {
    lines = [];
  }

  let model = '';
  let latestInput = 0;
  let latestCacheRead = 0;
  let latestOutput = 0;
  let totalOutputTokens = 0;
  let compactions = 0;
  let prevContextUsed = 0;

  const speedPoints = [];
  let sumTimedTokens = 0;
  let sumTimedSec = 0;

  for (let i = 0; i < lines.length; i++) {
    const step = lines[i];

    if (step.type === 'USER_INPUT' && typeof step.content === 'string') {
      const m = step.content.match(/changed setting `Model Selection` from .*? to ([^\n]+?)\./);
      if (m) model = m[1].trim();
      continue;
    }

    if (step.type !== 'PLANNER_RESPONSE') continue;

    if (typeof step.model === 'string' && step.model.trim()) {
      model = step.model.trim();
    }

    const freshInput = Number(step.input_tokens) || 0;
    const cacheRead = Number(step.cache_read_tokens) || 0;
    const outputTokens = Number(step.output_tokens) || 0;
    const used = freshInput + cacheRead + outputTokens;

    if (prevContextUsed > 40_000 && used > 0 && used < prevContextUsed * 0.55) {
      compactions++;
    }
    if (used > 0) prevContextUsed = used;

    latestInput = freshInput;
    latestCacheRead = cacheRead;
    latestOutput = outputTokens;
    totalOutputTokens += outputTokens;

    // Estimate step duration from current step to next step timestamp
    const startMs = Date.parse(step.created_at || '');
    const nextStep = lines[i + 1];
    const endMs = nextStep ? Date.parse(nextStep.created_at || '') : NaN;
    if (outputTokens > 0 && Number.isFinite(startMs) && Number.isFinite(endMs)) {
      const sec = Math.max(0.4, Math.min(180, (endMs - startMs) / 1000));
      const tps = Number((outputTokens / sec).toFixed(1));
      if (tps > 0 && tps < 600) {
        speedPoints.push({ step: step.step_index, tps, outputTokens, durationSec: Number(sec.toFixed(1)) });
        sumTimedTokens += outputTokens;
        sumTimedSec += sec;
      }
    }
  }

  const limit = resolveContextLimit(model);
  const totalInput = latestInput + latestCacheRead;
  const used = totalInput + latestOutput;
  const freshInput = latestInput;
  const cacheHitRate = totalInput > 0 ? Number(((latestCacheRead / totalInput) * 100).toFixed(1)) : 0;
  const percent = limit > 0 ? Number(Math.min(100, (used / limit) * 100).toFixed(1)) : 0;

  const recentSeries = speedPoints.slice(-14);
  const currentTps = recentSeries.length ? recentSeries[recentSeries.length - 1].tps : 0;
  const avgTps = sumTimedSec > 0 ? Number((sumTimedTokens / sumTimedSec).toFixed(1)) : 0;

  return {
    conversationId,
    model,
    context: {
      used,
      limit,
      percent,
      freshInput,
      cacheRead: latestCacheRead,
      output: latestOutput,
      cacheHitRate,
      compactions
    },
    speed: {
      currentTps,
      avgTps,
      totalOutputTokens,
      totalSteps: speedPoints.length,
      series: recentSeries
    }
  };
}
