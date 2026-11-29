/**
 * /api/v1 路由
 * - POST /assessments        LLM 主体 + 本地红线拦截（支持访客自带 token）
 * - POST /assessments/turn   一句话对话（保留，确定性）
 * - GET  /options            前端选项
 * 引擎：每次请求按「访客 token > 服务器环境 key」解析；无 key 才降级 local，且绝不静默。
 */
import { Router } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { turn, newState } from '../rules/dialogue.js';
import { redPayload, rulesCanonical, DISCLAIMER } from '../rules/engine.js';
import { stateFromForm } from '../rules/mapping.js';
import { OPTIONS, REDS } from '../rules/knowledge.js';
import { extract, uniq } from '../rules/nlp.js';
import { assessWithLLM } from '../rules/llm.js';
import { normalizeLLM, validateLLM, applyOverride, applyGate, missingStopLabels } from '../rules/validate.js';
import { LLM_MODEL, LLM_BASE_URL, keyLoaded, LLM_KEY } from '../rules/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.resolve(__dirname, '../../uploads');
const SECRET = process.env.UPLOAD_SECRET || 'fuxuzhen-local-secret';

const sessions = new Map();
const MEMORY = new Map();
const HISTORY = [];
const MAX_HISTORY = 50;

export function getEngineStatus() {
  return {
    engine: keyLoaded ? 'llm' : 'local',
    model: LLM_MODEL,
    keyLoaded,
    baseUrl: LLM_BASE_URL,
    byok: true,
    reason: keyLoaded ? null : 'NO_KEY'
  };
}

function resolveToken(body) {
  const t = String(body.token || '').trim();
  if (t && !/你的真实key|YOUR_KEY|placeholder|xxx/i.test(t)) return t;
  return keyLoaded ? LLM_KEY : '';
}

function summarizeConclusion(final) {
  if (final.action === 'red') return '红线预警：' + ((final.warning && final.warning.hits) || []).join('、');
  if (final.action === 'clarify') return '上一轮需澄清信息，未出结论';
  const t = final.triage || {};
  return '分诊：' + (t.label || t.level) + '；规则分 ' + (final.score ?? '—');
}

function summarizeErr(err) {
  const status = err.status ? `HTTP ${err.status}` : '';
  const msg = err.message || String(err);
  const detail = err.detail ? ` | ${err.detail}` : '';
  return `${status} ${msg}${detail}`.trim();
}

function logReq(req, model, latencyMs, status, usage, extra) {
  const inT = usage?.input_tokens ?? 0;
  const outT = usage?.output_tokens ?? 0;
  console.log(`[assess] ${new Date().toISOString()} ${req.method} ${req.originalUrl} model=${model} status=${status} latency=${latencyMs}ms in=${inT} out=${outT}${extra ? ' ' + extra : ''}`);
}

function commit(record) {
  HISTORY.unshift(record);
  if (HISTORY.length > MAX_HISTORY) HISTORY.pop();
  const sid = record.input && record.input.sessionId;
  if (sid) MEMORY.set(sid, { lastConclusion: summarizeConclusion(record) });
  return record;
}

function signFileName(name) {
  const expires = Date.now() + 60 * 60 * 1000;
  const sig = crypto.createHmac('sha256', SECRET).update(`${name}:${expires}`).digest('hex').slice(0, 16);
  return `/uploads/${name}?expires=${expires}&sig=${sig}`;
}

const router = Router();

router.get('/options', (req, res) => {
  res.json({ ok: true, data: OPTIONS });
});

/** 一句话对话（保留） */
router.post('/assessments/turn', (req, res) => {
  const { sessionId, text } = req.body || {};
  const content = String(text || '').trim();
  if (!content) return res.status(400).json({ ok: false, error: 'EMPTY_TEXT', message: '请输入内容' });

  if (/^(重新开始|重新问|重来|重置)$/.test(content)) {
    const id = sessionId || crypto.randomUUID();
    sessions.set(id, newState());
    return res.json({ ok: true, sessionId: id, state: sessions.get(id), action: 'reset', reply: '好，重新开始。' });
  }

  const id = sessionId || crypto.randomUUID();
  const S = sessions.get(id) || newState();
  sessions.set(id, S);
  const out = turn(S, content);
  res.json({ ok: true, sessionId: id, state: S, ...out });
});

/** 结构化/对话评估：LLM 主体 + 本地红线拦截 + 访客自带 token */
router.post('/assessments', async (req, res) => {
  const body = req.body || {};
  const files = (req.files || []).map(f => ({ name: f.filename, url: signFileName(f.filename), size: f.size }));

  const S = stateFromForm(body);
  if (body.freeText) {
    try {
      const ex = extract(String(body.freeText));
      S.procs = uniq(S.procs.concat(ex.procs));
      S.actives = uniq(S.actives.concat(ex.actives));
      S.syms = uniq(S.syms.concat(ex.syms));
      if (ex.trend && (!body.symptomTrend || String(body.symptomTrend) === 'stable')) S.trend = ex.trend;
    } catch (_) { /* 解析失败不影响主流程 */ }
  }

  const token = resolveToken(body);
  const tokenSource = (body.token && String(body.token).trim()) ? 'user' : 'server';

  // Layer 0：硬红线（本地拦截器，最先 & 最终）
  if (S.reds.length) {
    const payload = redPayload(S.reds);
    const record = commit({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), photos: files,
      source: 'rules', action: 'red', warning: payload.warning, disclaimer: payload.disclaimer,
      engine: token ? 'llm' : 'local', model: LLM_MODEL, provider: LLM_BASE_URL,
      tokenSource, latencyMs: 0, usage: null, input: body
    });
    logReq(req, LLM_MODEL, 0, 'red', null);
    return res.json({ ok: true, ...record });
  }

  const ruleCanonical = rulesCanonical(S);

  // 用户手动离线
  if (body.offline === true) {
    const record = commit({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), photos: files,
      source: 'rules', action: 'result', ...ruleCanonical,
      engine: 'local', model: LLM_MODEL, provider: LLM_BASE_URL,
      fallbackReason: 'USER_OFFLINE', rawError: null, latencyMs: 0, usage: null, input: body
    });
    logReq(req, LLM_MODEL, 0, 'local', null, 'reason=USER_OFFLINE');
    return res.json({ ok: true, ...record });
  }

  // 无可用 key → 本地
  if (!token) {
    const reason = (body.token && String(body.token).trim()) ? 'INVALID_TOKEN' : 'NO_KEY';
    const record = commit({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), photos: files,
      source: 'rules', action: 'result', ...ruleCanonical,
      engine: 'local', model: LLM_MODEL, provider: LLM_BASE_URL,
      fallbackReason: reason, rawError: null, latencyMs: 0, usage: null, input: body
    });
    logReq(req, LLM_MODEL, 0, 'local', null, 'reason=' + reason);
    return res.json({ ok: true, ...record });
  }

  // LLM
  try {
    const session = body.sessionId ? MEMORY.get(body.sessionId) : undefined;
    const { json, usage, latencyMs, model, provider } = await assessWithLLM(S, body, session, token);
    const llm = normalizeLLM(json);

    const redFlags = (llm.redFlags || []).filter(f => REDS[f]);
    if (redFlags.length) {
      const p = redPayload(redFlags);
      const record = commit({
        id: crypto.randomUUID(), createdAt: new Date().toISOString(), photos: files,
        source: 'llm', action: 'red', warning: p.warning, disclaimer: p.disclaimer,
        engine: 'llm', model, provider, tokenSource, latencyMs, usage, input: body
      });
      logReq(req, model, latencyMs, 200, usage, 'redFlags=' + redFlags.join(','));
      return res.json({ ok: true, ...record });
    }

    const { errors, missingStops } = validateLLM(llm, S);
    if (errors.length) {
      logReq(req, model, latencyMs, 'ERR', usage, 'errors=' + errors.join(';'));
      return res.status(502).json({ ok: false, engine: 'llm', model, provider, tokenSource, error: 'LLM_INVALID_OUTPUT', rawError: errors.join(';'), retryable: true });
    }

    llm.disclaimer = llm.disclaimer || DISCLAIMER;
    if (missingStops.length) {
      const labels = missingStopLabels(missingStops);
      llm.stopList = (llm.stopList || []).concat([{ stop: '（规则兜底补充）' + labels.join('、'), why: '确定性规则命中本次输入已触发的刺激成分，补充进停用清单', howLong: '停到屏障稳定' }]);
      llm.triage.basis = (llm.triage.basis || []).concat([{ kind: 'rule', text: '规则·停用清单补充 ' + labels.join('、') }]);
    }

    let out = applyOverride(llm, ruleCanonical);
    out = applyGate(out);
    out.source = 'llm';
    out.engine = 'llm';
    out.model = model;
    out.provider = provider;
    out.tokenSource = tokenSource;
    out.latencyMs = latencyMs;
    out.usage = usage;
    out.score = ruleCanonical.score;

    const record = commit({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), photos: files,
      ...out, input: body
    });
    logReq(req, model, latencyMs, 200, usage);
    return res.json({ ok: true, ...record });
  } catch (err) {
    const rawError = summarizeErr(err);
    logReq(req, LLM_MODEL, 0, 'ERR', null, 'rawError=' + rawError);
    return res.status(502).json({ ok: false, engine: 'llm', model: LLM_MODEL, provider: LLM_BASE_URL, tokenSource, error: 'LLM_FAILED', rawError, retryable: true });
  }
});

router.get('/assessments/recent', (req, res) => {
  res.json({ ok: true, data: HISTORY.slice(0, 10) });
});

router.get('/sessions/:id', (req, res) => {
  const S = sessions.get(req.params.id);
  if (!S) return res.status(404).json({ ok: false, error: 'SESSION_NOT_FOUND' });
  res.json({ ok: true, state: S });
});

export { UPLOAD_DIR };
export default router;
