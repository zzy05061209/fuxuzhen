/**
 * 对话状态机：决定"再问一句 / 出结果 / 走就医分支"
 */
import { STAGES, PROCS, ACTIVES, SYMS, TRENDS } from './knowledge.js';
import { applyExtract, extract } from './nlp.js';
import { assess, buildResult, redPayload, toSpec, joinCN } from './engine.js';

export const CHIPS = {
  start: ['术后第3天，做的是光子嫩肤', '刚做完水光针，今天有点红', '术后两周，还是泛红', '术前规划，想排光子'],
  stage: ['术后第1天', '术后第3天', '术后第7天', '术后两周', '术前规划'],
  sym:   ['泛红、有点痒', '紧绷脱皮', '刺痛明显', '有结痂', '长了几个小疙瘩'],
  trend: ['比昨天更红了', '好一点了', '差不多，没变化'],
  after: ['更红了', '已经第7天了', '红退了', '重新开始']
};

export function newState() {
  return {
    stage: null, procs: [], actives: [], syms: [], reds: [],
    trend: 'stable', negSym: false, asked: 0,
    stageAssumed: false, resultShown: false
  };
}

export function decide(S) {
  if (S.reds.length) return { action: 'red' };
  if (S.procs.length || S.actives.length || S.syms.length || S.negSym) {
    if (!S.stage && S.asked < 2) return { action: 'ask_stage' };
    if (!S.stage) { S.stage = 'd7'; S.stageAssumed = true; }
  } else {
    return { action: 'ask_sym' };
  }
  return { action: 'result' };
}

function understoodText(S) {
  const bits = [];
  if (S.stage) bits.push((STAGES.find(s => s.id === S.stage) || {}).label);
  if (S.procs.length) bits.push(joinCN(S.procs.map(id => PROCS[id].label)));
  if (S.actives.length) bits.push('在用 ' + joinCN(S.actives.map(id => ACTIVES[id].label)));
  if (S.syms.length) bits.push(joinCN(S.syms.map(id => SYMS[id].label)));
  if (S.trend && S.trend !== 'stable') bits.push(TRENDS[S.trend].label);
  return bits.length ? bits.join('，') : '';
}

/**
 * 一轮对话
 * @param {object} S 会话状态（会被就地更新）
 * @param {string} text 用户输入
 */
export function turn(S, text) {
  const ex = extract(text);
  applyExtract(S, ex);

  // 第一层：红线拦截，直接返回，不进入常规分析
  if (S.reds.length) {
    const p = redPayload(S.reds);
    S.resultShown = true;
    return {
      action: 'red',
      reply: `你提到"<span class="em">${p.warning.hits.join('、')}</span>"，这种情况我不再往下问护理细节了。<br>先把最重要的一句给你：<b>停止自行处理，今天就去正规医院皮肤科面诊</b>。`,
      chips: ['重新开始'],
      card: { type: 'red', data: p }
    };
  }

  const d = decide(S);

  if (d.action === 'ask_sym') {
    S.asked++;
    return {
      action: 'ask_sym',
      reply: '先问一句就够了：现在皮肤具体是什么表现？比如泛红、发烫、紧绷干燥、脱皮、痒、刺痛、肿胀、结痂，或者长了小疙瘩。',
      chips: CHIPS.sym
    };
  }

  if (d.action === 'ask_stage') {
    S.asked++;
    const got = understoodText(S);
    return {
      action: 'ask_stage',
      reply: `${got ? '我记下：' + got + '。' : ''}还差一个时间点——现在大概在术后第几天？如果还没做、正在计划，就告诉我"术前规划"。`,
      chips: CHIPS.stage
    };
  }

  const r = assess(S);
  S.resultShown = true;
  return {
    action: 'result',
    reply: `好，我按这个来判断：<span class="em">${understoodText(S)}</span>。${S.trend === 'stable' ? '趋势按"基本稳定"处理，如果其实在加重，补一句我再调。' : ''}`,
    chips: CHIPS.after,
    card: { type: 'result', data: buildResult(r) },
    spec: toSpec(r)
  };
}
