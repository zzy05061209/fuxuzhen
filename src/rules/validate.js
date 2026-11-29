/**
 * 安全兜底（拦截器 + 校验），不再"回退模板"。
 * - 缺免责：由调用方自动补，不算失败
 * - 停用漏项：返回 missingStops 由调用方注入规则来源条目（透明标注）
 * - 枚举越界 / 结构坏：算一次模型失败（调用方决定重试或熔断）
 * - 单向不对称：只升级 triage 等级 + 附加一条规则注记，保留模型自己的 reasoning 内容
 */
import { ACTIVES, HARSH_IDS } from './knowledge.js';

const ALLOWED_LEVELS = ['normal', 'barrier', 'offline'];
const SEV = { normal: 0, barrier: 1, offline: 2 };

const STOP_KEYWORDS = {
  retinol: ['维A醇', '视黄醇', 'A醇'],
  vc: ['VC', '维C', '维生素C'],
  whiten: ['美白', '氢醌'],
  aha: ['果酸', 'AHA'],
  bha: ['水杨酸', 'BHA'],
  scrub: ['去角质', '磨砂', '洁面仪']
};

export function normalizeLLM(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('LLM_NOT_OBJECT');
  const out = { ...json };
  out.triage = out.triage && typeof out.triage === 'object' ? out.triage : {};
  out.triage.basis = Array.isArray(out.triage.basis) ? out.triage.basis : [];
  out.stopList = Array.isArray(out.stopList) ? out.stopList : [];
  out.repair = Array.isArray(out.repair) ? out.repair : [];
  out.planning = out.planning && typeof out.planning === 'object' ? out.planning : {};
  out.planning.contraindications = Array.isArray(out.planning.contraindications) ? out.planning.contraindications : [];
  out.followUpQuestions = Array.isArray(out.followUpQuestions) ? out.followUpQuestions : [];
  out.missingInfo = Array.isArray(out.missingInfo) ? out.missingInfo : [];
  out.redFlags = Array.isArray(out.redFlags) ? out.redFlags : [];
  return out;
}

function stopListText(json) {
  return (json.stopList || []).map(s => [s.stop, s.why, s.howLong].filter(Boolean).join(' ')).join(' ');
}

function missingComponents(json, S) {
  const text = stopListText(json);
  const missing = [];
  const triggered = (S.actives || []).filter(id => HARSH_IDS.includes(id));
  for (const id of triggered) {
    const kws = STOP_KEYWORDS[id] || [];
    if (kws.length && !kws.some(k => text.includes(k))) missing.push(id);
  }
  return missing;
}

/** 返回 { errors, missingStops }；errors 非空 = 该次模型输出不可用 */
export function validateLLM(json, S) {
  const errors = [];
  if ((S.reds || []).length && ((json.stopList || []).length || (json.repair || []).length)) {
    errors.push('RED_WITH_CARE');
  }
  if (!ALLOWED_LEVELS.includes(json.triage?.level)) {
    errors.push('ENUM_LEVEL:' + String(json.triage?.level));
  }
  const missingStops = missingComponents(json, S);
  return { errors, missingStops };
}

export function missingStopLabels(missingIds) {
  return missingIds.map(id => ACTIVES[id]?.label || id).filter(Boolean);
}

/** 单向不对称：只升级 triage 等级，保留模型自己的 reasoning 内容，并附一条透明规则注记 */
export function applyOverride(json, ruleCanonical) {
  const llmLevel = json?.triage?.level;
  const rt = ruleCanonical?.triage;
  const ruleLevel = rt?.level;
  if (SEV[ruleLevel] != null && SEV[ruleLevel] > (SEV[llmLevel] ?? -1)) {
    json.triage = json.triage || {};
    json.triage.level = ruleLevel;
    json.triage.label = rt.label;
    json.triage.reasoning = (json.triage.reasoning || '') + '（安全兜底：规则命中禁用成分/叠加，判定已升级，不采纳更轻的结论）';
    json.triage.basis = (json.triage.basis || []).concat([{ kind: 'rule', text: '规则·单向不对称兜底升级' }]);
  }
  return json;
}

/** 置信度闸门 + 澄清分支；只改 level，保留内容 */
export function applyGate(json) {
  if (json.action === 'clarify' || json.needsClarify === true) {
    return { ...json, action: 'clarify', triage: null, stopList: null, repair: null, planning: null };
  }
  const conf = Number(json.confidence);
  if (!(conf >= 0.6)) {
    json.triage = json.triage || {};
    json.triage.level = 'offline';
    json.triage.label = '建议线下确认';
    json.triage.reasoning = (json.triage.reasoning || '') + '（模型置信度不足，已降级为建议线下确认）';
    if (!json.missingInfo.length) json.missingInfo = ['建议补充更完整的天数、症状趋势与在用成分信息'];
  }
  return json;
}
