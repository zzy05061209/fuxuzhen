/**
 * 判定引擎：评分 / 分层 / 文案 / 结构化输出
 * 纯函数，确定性，不依赖 LLM，同样的输入永远得到同样的输出。
 */
import { STAGES, PROCS, ACTIVES, SYMS, TRENDS, REDS, HARSH_IDS } from './knowledge.js';

const DISCLAIMER = '本结果仅供皮肤护理与术后随访参考，不替代线下医生诊断与面诊方案。如症状持续加重或出现新的异常表现，请及时线下就诊。';

export const LEVEL_MAP = {
  normal:  { riskLevel: 'normal',  badgeClass: 'b-normal',  badgeText: '偏正常波动' },
  barrier: { riskLevel: 'caution', badgeClass: 'b-barrier', badgeText: '屏障受损，需加强修护' },
  offline: { riskLevel: 'caution', badgeClass: 'b-offline', badgeText: '建议线下确认' },
  high:    { riskLevel: 'high',    badgeClass: 'b-offline', badgeText: '高风险，建议就医' }
};

export function joinCN(arr) {
  const a = arr.filter(Boolean);
  if (!a.length) return '';
  return a.length <= 2 ? a.join('、') : a.slice(0, -1).join('、') + ' 与 ' + a.slice(-1);
}

/* ---------- 评分分层 ---------- */
export function assess(S) {
  const st = STAGES.find(s => s.id === S.stage) || STAGES[3];
  const tr = TRENDS[S.trend] || TRENDS.stable;
  const procs   = S.procs.map(id => ({ id, ...PROCS[id] })).filter(p => p.label);
  const actives = S.actives.map(id => ({ id, ...ACTIVES[id] })).filter(a => a.label);
  const syms    = S.syms.map(id => ({ id, ...SYMS[id] })).filter(s => s.label);

  const reasons = [];
  let score = tr.score;

  if (st.day !== null) {
    syms.forEach(s => {
      score += s.w;
      if (!s.exp.includes(st.id)) score += 1.2;
    });
    if ((st.id === 'd14' || st.id === 'd30') && (S.syms.includes('redness') || S.syms.includes('sting'))) score += 1.5;
    if ((st.id === 'd14' || st.id === 'd30') && S.syms.includes('crust')) score += 2.0;
  } else {
    syms.forEach(s => { score += s.w * 0.9; });
    const preHarsh = actives.filter(a => ['active', 'acid', 'exfoliate'].includes(a.type));
    score += preHarsh.length * 1.6;
    if (preHarsh.length >= 2) { score += 1.0; reasons.push('仍在使用多种功效成分，需先走完停药窗口'); }
  }

  const harsh = actives.filter(a => ['active', 'acid', 'exfoliate'].includes(a.type));
  if (st.id !== 'pre') {
    if (['d1', 'd3', 'd7'].includes(st.id)) {
      score += harsh.length * 2.2;
      if (harsh.length) reasons.push('术后早期叠加刺激型成分');
    } else if (st.id === 'd14') score += harsh.length * 1.2;
    else score += harsh.length * 0.6;
    if (harsh.length >= 2) { score += 1.0; reasons.push('多种功效成分叠加使用'); }
    if (procs.some(p => ['injured', 'laser_abl'].includes(p.type)) && S.actives.includes('scrub') && ['d1', 'd3', 'd7'].includes(st.id)) {
      score += 1.5; reasons.push('破皮类项目恢复期仍在使用去角质产品');
    }
  }

  if (procs.filter(p => !['none', 'care'].includes(p.type)).length >= 2) { score += 1.0; reasons.push('同期叠加多个治疗类项目'); }
  if (tr.score >= 3 && syms.length >= 3) reasons.push('多项症状同时明显加重');

  let level;
  if (st.id === 'pre') level = score >= 5.0 ? 'offline' : (score >= 2.8 ? 'barrier' : 'normal');
  else level = score >= 5.5 ? 'offline' : (score >= 2.5 ? 'barrier' : 'normal');

  return { branch: 'normal', level, score, st, tr, procs, actives, syms, reasons, assumed: !!S.stageAssumed };
}

/* ---------- 01 分诊判断 ---------- */
export function triageText(r) {
  const { level, st, tr, syms, procs, actives, reasons } = r;
  const symTxt = syms.length ? joinCN(syms.map(s => s.label)) : '暂无明显症状';
  const procTxt = procs.length ? joinCN(procs.map(p => p.label)) : '未记录项目';
  const actIds = actives.filter(a => !['none', 'none2', 'basic'].includes(a.id));
  const actTxt = actIds.length ? joinCN(actIds.map(a => a.label)) : '';

  if (st.id === 'pre') {
    const v = level === 'offline'
      ? '现在不建议直接排下一个治疗：屏障还没稳，先做项目容易叠加刺激、拉长恢复期，甚至影响最终效果。建议先线下确认皮肤状态，再决定排期。'
      : level === 'barrier'
        ? '这属于"带伤状态"，可以先把项目往后放。按皮肤节奏，通常需要连续 2–4 周没有泛红、刺痛、脱皮，才算具备再次治疗的基础。'
        : '目前的皮肤状态基本具备进入治疗的条件，可以按计划排；术前准备的重点是把刺激源提前停掉，并把需要告知医生的信息说清楚（见 04）。';
    return {
      badge: 'b-' + level,
      badgeText: level === 'offline' ? '先确认状态' : (level === 'barrier' ? '建议先修护' : '可以进入规划'),
      desc: `术前规划阶段，你提到的是：${symTxt}${actTxt ? `；日常在用${actTxt}` : ''}。${v}`,
      meta: `判断依据：术前状态 · 现用成分 · 趋势（${tr.label}）`
    };
  }

  const verdict = {
    normal: '综合这个阶段、做过的项目和成分来看，这些表现大体落在该阶段的常见波动里，更偏向正常恢复，不需要额外加产品、加项目去"抢修"。今天真正要做的是减法。',
    barrier: '更像是屏障受损叠加了刺激：症状集中在紧绷、干燥、刺痛、泛红这类"屏障信号"上，恢复节奏也比这个阶段应有的水平慢。今天做"减法修护"——先停刺激，再谈恢复。',
    offline: `症状的强度或持续时间已经超出这个阶段的常见范围${reasons.length ? `（${reasons.join('；')}）` : ''}，居家护理很难判断到底是正常反应还是需要处理的问题。建议尽快到线下皮肤科或原操作机构复诊确认。`
  }[level];

  const meta = `判断依据：${st.label} · ${procTxt}${actTxt ? ` · ${actTxt}` : ''} · 趋势${tr.label}`;
  return {
    badge: 'b-' + level,
    badgeText: level === 'normal' ? '偏正常波动' : (level === 'barrier' ? '屏障受损，需加强修护' : '建议线下确认'),
    desc: `你提到的是：${symTxt}，趋势"${tr.label}"。${verdict}`,
    meta: meta + (r.assumed ? '（未明确天数，按术后一周内保守评估）' : '')
  };
}

/* ---------- 02 今日停用清单 ---------- */
export function stopList(r) {
  const { level, st, syms, actives, procs } = r;
  const out = [];
  const harshInUse = actives.filter(a => HARSH_IDS.includes(a.id)).map(a => a.label);

  if (st.id === 'pre') {
    out.push(`<b>暂停刺激性功效成分</b>：${harshInUse.length ? '正在用的' + joinCN(harshInUse) + '要停' : '维A醇、果酸/水杨酸、高浓度 VC、美白猛药'}，常规建议术前停 3–7 天；排剥脱性激光、微针或刷酸时，常需提前 1–2 周（以机构医嘱为准）。`);
    out.push(`<b>停掉去角质与清洁面膜</b>：磨砂、洁面仪、撕拉面膜、清洁泥膜，术前 1 周都不做。`);
    out.push(`<b>不做新的尝试</b>：术前 2 周不换新护肤品、不首次尝试新项目，避免出反应时分不清是哪一环。`);
    out.push(`<b>避免暴晒与晒黑</b>：术前 2 周严格防晒，晒黑或晒伤后多数光电项目需要顺延。`);
    out.push(`<b>术前 24–48 小时不饮酒、不熬夜</b>，减少术中出血与术后淤青。`);
    if (level !== 'normal') out.push(`<b>先处理当前症状再排期</b>：${joinCN(syms.map(s => s.label)) || '现有不适'}稳定前，不建议进入治疗。`);
    return out;
  }

  const early = ['d1', 'd3', 'd7'].includes(st.id);
  const injured = procs.some(p => ['injured', 'laser_abl'].includes(p.type));

  if (harshInUse.length) out.push(`<b>今天立刻停用：${joinCN(harshInUse)}</b>。恢复期叠这类成分，会把"正常泛红"变成持续刺激，恢复明显拉长。`);
  else out.push(`<b>今天不加任何功效型产品</b>：酸类、维A醇、高浓度 VC、美白猛药、含酒精香精的爽肤水，这一阶段都不进流程。`);

  out.push(`<b>停掉去角质类</b>：磨砂、洁面仪、清洁面膜、撕拉面膜、棉片擦拭${injured ? '，破皮类项目后尤其要避开' : ''}，停到泛红完全消退。`);
  out.push(`<b>不叠加、不试错</b>：不同时上两套精华，不为"快点好"加敷面膜、加喷雾，产品越多越难判断是谁引起的反应。`);
  out.push(`<b>避开高温与摩擦</b>：不热敷、不桑拿、不蒸汽、不做面部按摩；${early ? '一周内' : '恢复期内'}避免剧烈运动后大量出汗不清洁。`);
  out.push(`<b>不抓、不抠、不撕</b>：结痂和脱皮让它自己掉，抠掉容易留色沉。`);
  out.push(`<b>减少彩妆与物理刺激</b>：${early ? '术后一周尽量不化底妆，' : ''}卸妆摩擦、口罩久闷都要少${injured ? '；破皮/针眼部位按医嘱避水 24–48 小时' : ''}。`);
  if (early) out.push(`<b>不要"闷敷"</b>：面膜单次不超过 15–20 分钟，不天天敷，敷完不搓不拍。`);
  if (level === 'offline') out.push(`<b>不要自行用药</b>：不擅自涂激素药膏、抗生素或"消炎"产品，等面诊后按医嘱处理。`);
  return out;
}

/* ---------- 03 今明两天怎么修护 ---------- */
export function repairList(r) {
  const { level, st, procs } = r;
  const injured = procs.some(p => ['injured', 'laser_abl'].includes(p.type));
  const out = [];
  out.push(`<b>清洁</b>：每天 1–2 次，温水或氨基酸洁面，指腹轻带 15 秒，不用洁面仪、不用毛巾搓。${injured ? '破皮/针眼部位按医嘱避水 24–48 小时，之后用生理盐水或温和洁面轻带。' : '结痂处不主动搓洗、不泡水。'}`);
  out.push(`<b>舒缓保湿</b>：洁面后 3 分钟内涂成分简单的保湿（神经酰胺、泛醇 B5、透明质酸、角鲨烷），选乳或霜，避开酒精、香精和成分表很长的产品。`);
  out.push(`<b>屏障修护</b>：流程压到"清洁—保湿—防晒"三步；医用敷料按医嘱 15–20 分钟、每周 2–3 次，不当日常补水用。室内可加湿，避免空调直吹。`);
  out.push(`<b>防晒</b>：${['d1', 'd3'].includes(st.id) ? '术后早期以硬防晒为主——帽子、口罩、遮阳伞，避开 10:00–16:00 直晒。' : '外出用 SPF30+、PA+++ 的温和防晒，每 2–3 小时补一次，回家温和洗净。'}`);
  out.push(`<b>作息与饮食</b>：保证睡眠，少高糖高油和酒精，不需要额外补剂，也不靠"排毒"类产品。`);
  if (level === 'barrier') out.push(`<b>观察节奏</b>：以 48–72 小时为一个窗口。修护 2–3 天后泛红、刺痛没减轻或范围在扩大，按 01 切换为线下确认。`);
  if (level === 'offline') out.push(`<b>就诊前过渡</b>：只用清水或温和洁面 + 基础保湿，不涂功效产品、不做面膜；把用过的项目和成分记下来带给医生。`);
  return out;
}

/* ---------- 04 术前顺序与禁忌 ---------- */
export function planCard(r) {
  const { level, st } = r;
  const steps = [
    { s: '先修护屏障',   d: '连续 2–4 周无泛红、刺痛、脱皮' },
    { s: '再排下一项目', d: '同类项目间隔 2–4 周（按机构医嘱）' },
    { s: '术后复拍复盘', d: '48–72h / 第7天 / 第14天' }
  ];
  const items = [];
  items.push(`<b>顺序逻辑：先修屏障，再做治疗。</b>屏障是地基——地基不稳时做光电、刷酸、破皮类项目，刺激都会被放大，恢复期拉长，效果也打折。"修护完成"的标准不是看起来不红，而是连续 2–4 周无泛红、无刺痛、无脱皮，日常护肤耐受正常。`);
  items.push(`<b>项目间隔边界</b>：同区域光电与刷酸建议间隔 2–4 周，剥脱性激光、微针更长；不要同一天做"刷酸+光电"或"微针+酸"，也别在恢复未完成时叠第二个项目赶进度。`);
  items.push(`<b>成分禁忌边界</b>：术前通常需停维A醇、果酸/水杨酸、去角质类 3–7 天，剥脱性激光、微针常建议提前 1–2 周；术后到屏障稳定前功效成分不回归，回归时从低浓度、低频率重建耐受。`);
  items.push(`<b>要提前告知医生</b>：口周或面部疱疹史、瘢痕体质、正在口服异维A酸（需按医嘱停药足够时间）、近期用激素或免疫抑制剂、孕期哺乳期、正在服用影响凝血的药物。`);
  items.push(`<b>复拍观察时间</b>：${st.id === 'pre' ? '排期前拍一次基线照；项目后 48–72 小时、第 7 天、第 14 天各一次' : '本次之后 48–72 小时、第 7 天、第 14 天各一次'}，固定角度、光源、距离，看趋势而不是单张。`);
  if (level === 'offline') items.push(`<b>这个节点先别排新项目</b>：等线下复诊明确问题性质、处理稳定后，再重新走"先修护后治疗"。`);
  return { steps, items };
}

/* ---------- 组装 ---------- */
const strip = (html) => html.replace(/<[^>]+>/g, '').trim();

export function buildResult(r) {
  const t = triageText(r);
  const stops = stopList(r);
  const repairs = repairList(r);
  const plan = planCard(r);
  const tags = [r.st.label];
  if (r.procs.length) tags.push(r.procs.map(p => p.label).join(' · '));
  if (r.syms.length) tags.push(`${r.syms.length} 项表现`);

  return {
    level: r.level,
    score: Number(r.score.toFixed(2)),
    badgeClass: t.badge,
    badgeText: t.badgeText,
    desc: t.desc,
    meta: t.meta,
    tags,
    stops,
    repairs,
    plan,
    disclaimer: DISCLAIMER
  };
}

/** 按最早那版 API 文档的字段规范输出（给外部/其他前端用） */
export function toSpec(r, extra = {}) {
  const t = triageText(r);
  const stops = stopList(r);
  const plan = planCard(r);
  const map = LEVEL_MAP[r.level];
  return {
    id: extra.id || null,
    riskLevel: map.riskLevel,
    triage: { level: r.level, label: t.badgeText, reason: t.desc },
    stopList: stops.map(strip),
    carePlan: {
      cleanser: strip(repairList(r)[0]),
      moisturizing: strip(repairList(r)[1]),
      sunProtection: strip(repairList(r)[3]),
      avoidList: stops.map(strip)
    },
    planning: {
      orderLogic: strip(plan.items[0]),
      contraindications: plan.items.slice(1).map(strip),
      nextCheckDate: r.st.id === 'pre' ? '排期前拍基线照，项目后 48–72h / 第7天 / 第14天' : '建议 48–72 小时后同一角度复拍'
    },
    stage: r.st.id,
    stageLabel: r.st.label,
    trend: r.tr.label,
    disclaimer: DISCLAIMER
  };
}

export function redPayload(hitIds) {
  const hits = hitIds.map(id => REDS[id]).filter(Boolean);
  return {
    riskLevel: 'high',
    warning: {
      title: '建议立即停止自行护理，前往正规医院皮肤科就诊',
      description: '你提到的情况里有需要当面处理的表现。这一类反应不能靠调整护肤品、敷面膜或继续观察解决，越早面诊越能减少后续问题。',
      hits,
      actionGuide: [
        '暂停所有功效型产品和家用仪器，只用清水或温水轻柔清洁，其余不要再加。',
        '不要自行涂药膏，不要挤压，不要挑破水疱，不要热敷或冷敷处理。',
        '尽快到正规医院皮肤科（或原操作机构）面诊；出现发热、视力受影响、肿胀快速加重请当日就诊。',
        '带上：做过的项目与日期、在用的产品清单、症状时间线，必要时带上术前术后照片。'
      ],
      avoidList: [
        '不要再叠加任何新项目、新护肤品，也不要同一天跑多家机构"补救"。',
        '不要自行使用激素类、抗生素类药膏，也不要服用他人剩下的药物。',
        '不要用遮瑕或厚底妆遮盖，避免二次刺激并掩盖病情变化。'
      ]
    },
    sections: null,
    disclaimer: DISCLAIMER
  };
}

export { DISCLAIMER };

/* =========================================================
   结构化输出（LLM 契约 + 规则兜底共用）
   与纯前端版《肤序诊-表单版.html》保持一致
   ========================================================= */

/** 依据短标签（输入事实 + 命中规则） */
export function basisFor(r) {
  const b = [];
  b.push({ kind: 'input', text: '阶段·' + r.st.label });
  if (r.procs.length) r.procs.forEach(p => b.push({ kind: 'input', text: '项目·' + p.label }));
  else b.push({ kind: 'input', text: '未记录项目' });
  const act = r.actives.filter(a => !['none', 'none2', 'basic'].includes(a.id));
  if (act.length) act.forEach(a => b.push({ kind: 'input', text: '在用·' + a.label }));
  if (r.syms.length) r.syms.forEach(s => b.push({ kind: 'input', text: '症状·' + s.label }));
  else b.push({ kind: 'input', text: '症状·无异常' });
  b.push({ kind: 'input', text: '趋势·' + r.tr.label });

  if (r.st.day !== null) {
    r.syms.forEach(s => { if (!s.exp.includes(r.st.id)) b.push({ kind: 'rule', text: '规则·' + s.label + '超出该阶段常见期' }); });
  }
  const harsh = r.actives.filter(a => ['active', 'acid', 'exfoliate'].includes(a.type));
  if (r.st.id !== 'pre') {
    if (['d1', 'd3', 'd7'].includes(r.st.id) && harsh.length) b.push({ kind: 'rule', text: '规则·术后早期叠加刺激成分' });
    if (harsh.length >= 2) b.push({ kind: 'rule', text: '规则·多种功效成分叠加' });
    if (r.procs.some(p => ['injured', 'laser_abl'].includes(p.type)) && r.actives.some(a => a.id === 'scrub') && ['d1', 'd3', 'd7'].includes(r.st.id)) b.push({ kind: 'rule', text: '规则·破皮期仍用去角质' });
    if ((r.st.id === 'd14' || r.st.id === 'd30') && r.syms.some(s => ['redness', 'sting'].includes(s.id))) b.push({ kind: 'rule', text: '规则·晚期仍泛红/刺痛' });
    if ((r.st.id === 'd14' || r.st.id === 'd30') && r.syms.some(s => s.id === 'crust')) b.push({ kind: 'rule', text: '规则·晚期仍结痂' });
  } else {
    if (harsh.length >= 2) b.push({ kind: 'rule', text: '规则·术前仍叠加多种功效成分' });
  }
  if (r.procs.filter(p => !['none', 'care'].includes(p.type)).length >= 2) b.push({ kind: 'rule', text: '规则·同期多治疗项目' });
  if (r.tr.score >= 3 && r.syms.length >= 3) b.push({ kind: 'rule', text: '规则·多项症状同时加重' });
  return b;
}

/** 停用清单（三列：停用什么 / 为什么 / 停多久） */
export function stopListStruct(r) {
  const { level, st, syms, actives, procs } = r;
  const out = [];
  const harshInUse = actives.filter(a => ['active', 'acid'].includes(a.type)).map(a => a.label);

  if (st.id === 'pre') {
    out.push({ stop: harshInUse.length ? ('刺激性功效成分：' + joinCN(harshInUse)) : '刺激性功效成分（维A醇/果酸/水杨酸/高浓度VC/美白猛药）', why: '术前继续用会在治疗时叠加刺激、放大反应，影响效果判断', howLong: '常规术前停 3–7 天；排剥脱激光/微针/刷酸时提前 1–2 周（以医嘱为准）' });
    out.push({ stop: '去角质 / 磨砂 / 洁面仪 / 撕拉面膜 / 清洁泥膜', why: '物理摩擦削弱屏障，术前需保持屏障完整', howLong: '术前 1 周停用' });
    out.push({ stop: '换新护肤品 / 首次尝试新项目', why: '术前保持稳定，避免出反应时分不清是哪一环', howLong: '术前 2 周不换、不试' });
    out.push({ stop: '暴晒 / 晒黑', why: '晒黑或晒伤后多数光电项目需顺延', howLong: '术前 2 周严格防晒' });
    out.push({ stop: '饮酒 / 熬夜', why: '减少术中出血与术后淤青', howLong: '术前 24–48 小时' });
    if (level !== 'normal') out.push({ stop: '进入治疗 / 排期', why: '现有不适未稳定前做项目会叠加刺激', howLong: (syms.length ? joinCN(syms.map(s => s.label)) : '现有不适') + '稳定前不建议进入治疗' });
    return out;
  }

  const early = ['d1', 'd3', 'd7'].includes(st.id);
  const injured = procs.some(p => ['injured', 'laser_abl'].includes(p.type));

  if (harshInUse.length) out.push({ stop: '正在用的 ' + joinCN(harshInUse), why: '恢复期叠这类成分会把"正常泛红"变成持续刺激，明显拉长恢复', howLong: '停到屏障稳定（连续 2–4 周无泛红/刺痛/脱皮），回归从低浓度低频重建' });
  else out.push({ stop: '任何功效型产品（酸类/维A醇/高浓度VC/美白猛药/含酒精香精爽肤水）', why: '恢复期不加功效产品，避免额外刺激', howLong: '本阶段不进流程，屏障稳定后再谈' });

  out.push({ stop: '去角质类（磨砂/洁面仪/清洁面膜/撕拉/棉片擦拭）', why: '物理摩擦加重屏障损伤' + (injured ? '，破皮类项目后尤其要避开' : ''), howLong: '停到泛红完全消退' });
  out.push({ stop: '叠加多套精华 / 加敷面膜 / 喷雾"抢修"', why: '产品越多越难判断是谁引起的反应', howLong: '恢复期内不叠加、不试错' });
  out.push({ stop: '热敷 / 桑拿 / 蒸汽 / 面部按摩 / 剧烈运动大量出汗', why: '高温与摩擦加重炎症、延长恢复', howLong: (early ? '一周内' : '恢复期内') + '避开' });
  out.push({ stop: '抓 / 抠 / 撕结痂与脱皮', why: '抠掉容易留色沉、留疤', howLong: '让它自己掉' });
  out.push({ stop: '底妆 / 卸妆摩擦 / 口罩久闷', why: '物理刺激 + 卸妆摩擦' + (injured ? '；破皮/针眼部位按医嘱避水 24–48 小时' : ''), howLong: (early ? '术后一周尽量不化底妆，' : '') + '恢复期尽量减少' });
  if (early) out.push({ stop: '天天敷 / 超时"闷敷"面膜', why: '过度水合反而削弱屏障', howLong: '单次≤15–20 分钟，不天天敷' });
  if (level === 'offline') out.push({ stop: '自行用药（激素/抗生素/"消炎"产品）', why: '可能掩盖病情、延误判断', howLong: '等面诊后按医嘱处理' });
  return out;
}

/** 修护四步（清洁 / 舒缓保湿 / 屏障修护 / 防晒） */
export function repairStruct(r) {
  const { st, procs } = r;
  const injured = procs.some(p => ['injured', 'laser_abl'].includes(p.type));

  if (st.id === 'pre') {
    return [
      { step: '清洁', action: '温和洁面，不追求"深层清洁"，保持屏障完整', intensity: '温和', frequency: '每天 1–2 次' },
      { step: '舒缓保湿', action: '成分简单的保湿乳/霜（神经酰胺、泛醇B5、透明质酸、角鲨烷）', intensity: '轻薄—中度', frequency: '洁面后 3 分钟内，每天 2 次' },
      { step: '屏障修护', action: '以"稳定"为目标，不引入新猛药；连续 2–4 周无泛红/刺痛/脱皮才算稳定', intensity: '减法为主', frequency: '持续至症状稳定' },
      { step: '防晒', action: 'SPF30+ PA+++ 温和防晒或硬防晒，避免晒黑导致项目顺延', intensity: '严格', frequency: '外出即用，2–3 小时补涂' }
    ];
  }

  const earlyHard = ['d1', 'd3'].includes(st.id);
  return [
    { step: '清洁', action: '温水或氨基酸洁面，指腹轻带约 15 秒，不用洁面仪/毛巾搓；' + (injured ? '破皮/针眼按医嘱避水 24–48 小时后用生理盐水轻带' : '结痂处不主动搓洗、不泡水'), intensity: '温和', frequency: '每天 1–2 次' },
    { step: '舒缓保湿', action: '成分简单的保湿乳/霜（神经酰胺、泛醇B5、透明质酸、角鲨烷），避开酒精香精', intensity: '轻薄—中度', frequency: '洁面后 3 分钟内，每天 2 次' },
    { step: '屏障修护', action: '流程压到「清洁—保湿—防晒」三步；医用敷料 15–20 分钟、每周 2–3 次，不当日常补水；室内加湿', intensity: '减法为主', frequency: '敷料每周 2–3 次' },
    { step: '防晒', action: earlyHard ? '以硬防晒为主——帽子/口罩/遮阳伞，避开 10:00–16:00 直晒' : 'SPF30+ PA+++ 温和防晒，2–3 小时补涂，回家温和洗净', intensity: '严格', frequency: '外出即用' }
  ];
}

/** 术前顺序与禁忌（结构化） */
export function planStruct(r) {
  const { level, st } = r;
  const steps = [
    { s: '先修护屏障', d: '连续 2–4 周无泛红、刺痛、脱皮' },
    { s: '再排下一项目', d: '同类项目间隔 2–4 周（按医嘱）' },
    { s: '术后复拍复盘', d: '48–72h / 第7天 / 第14天' }
  ];
  const items = [
    { title: '顺序逻辑：先修屏障，再做治疗', body: '屏障是地基——地基不稳时做光电、刷酸、破皮类项目，刺激都会被放大，恢复期拉长，效果也打折。"修护完成"的标准不是看起来不红，而是连续 2–4 周无泛红、无刺痛、无脱皮，日常护肤耐受正常。' },
    { title: '项目间隔边界', body: '同区域光电与刷酸建议间隔 2–4 周，剥脱性激光、微针更长；不要同一天做"刷酸+光电"或"微针+酸"，也别在恢复未完成时叠第二个项目赶进度。' },
    { title: '成分禁忌边界', body: '术前通常需停维A醇、果酸/水杨酸、去角质类 3–7 天，剥脱性激光、微针常建议提前 1–2 周；术后到屏障稳定前功效成分不回归，回归时从低浓度、低频率重建耐受。' },
    { title: '要提前告知医生', body: '口周或面部疱疹史、瘢痕体质、正在口服异维A酸（需按医嘱停药足够时间）、近期用激素或免疫抑制剂、孕期哺乳期、正在服用影响凝血的药物。' },
    { title: '复拍观察时间', body: st.id === 'pre' ? '排期前拍一次基线照；项目后 48–72 小时、第 7 天、第 14 天各一次' : '本次之后 48–72 小时、第 7 天、第 14 天各一次，固定角度、光源、距离，看趋势而不是单张。' }
  ];
  if (level === 'offline') items.push({ title: '这个节点先别排新项目', body: '等线下复诊明确问题性质、处理稳定后，再重新走"先修护后治疗"。' });
  const nextCheck = (items.find(it => it.title === '复拍观察时间') || {}).body || '';
  return { steps, logic: `${items[0].title}。${items[0].body}`, contraindications: items.slice(1).filter(it => it.title !== '复拍观察时间').map(it => `${it.title}：${it.body}`), nextCheck };
}

/** 规则兜底模板：与 LLM 契约同构的确定性输出 */
export function rulesCanonical(S) {
  const r = assess(S);
  const t = triageText(r);
  const plan = planStruct(r);
  return {
    source: 'rules',
    action: 'result',
    triage: { level: r.level, label: t.badgeText, reasoning: t.desc, basis: basisFor(r) },
    stopList: stopListStruct(r),
    repair: repairStruct(r),
    planning: { logic: plan.logic, contraindications: plan.contraindications, nextCheck: plan.nextCheck },
    disclaimer: DISCLAIMER,
    confidence: null,
    missingInfo: [],
    followUpQuestions: [],
    score: Number(r.score.toFixed(2)),
    reasons: r.reasons
  };
}
