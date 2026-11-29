/**
 * 表单（结构化字段）→ 会话状态
 * 让 API 既能吃「一句话」，也能吃「一张表单」。
 */
import { PROCS, ACTIVES, SYMS, REDS } from './knowledge.js';
import { stageFromDays } from './nlp.js';

const TREND_MAP = {
  worsening_rapid: 'worse3',
  worse3: 'worse3',
  worsening_slow: 'worse1',
  worse1: 'worse1',
  stable: 'stable',
  improving: 'better',
  better: 'better'
};

const PROC_ALIAS = {
  ipl: ['光子嫩肤', '光子', '强脉冲光', 'ipl'],
  abl: ['点阵激光', '剥脱性点阵激光', '点阵', 'co2'],
  nonabl: ['皮秒', '超皮秒', '非剥脱激光', '非剥脱'],
  needle: ['微针', '滚针'],
  boost: ['水光针', '水光', '中胚层'],
  peel: ['刷酸', '果酸焕肤', '水杨酸焕肤', '果酸', '水杨酸焕肤'],
  rf: ['热玛吉', '超声炮', '热拉提', '射频'],
  clean: ['小气泡', '深层清洁', '海菲秀'],
  none: ['未做项目', '暂未做项目']
};

const ACTIVE_ALIAS = {
  retinol: ['维a醇', '视黄醇', 'a醇', '维a醇（视黄醇）'],
  vc: ['高浓度vc', '高浓度维c', 'vc'],
  whiten: ['美白精华', '美白', '氢醌'],
  aha: ['果酸', 'aha', '果酸/水杨酸'],
  bha: ['水杨酸', 'bha'],
  scrub: ['去角质', '去角质产品', '磨砂'],
  niacin: ['烟酰胺', '高浓度烟酰胺'],
  growth: ['修复精华', '生长因子', 'b5'],
  dress: ['医用敷料', '修复面膜'],
  oint: ['抗生素软膏'],
  basic: ['基础清洁保湿防晒', '基础护肤'],
  none2: ['未使用功效产品']
};

const SYM_ALIAS = {
  redness: ['泛红'],
  warmth: ['灼热感', '灼热'],
  tight: ['干燥紧绷', '紧绷', '干燥'],
  flake: ['脱皮', '脱屑', '脱皮/脱屑'],
  itch: ['微痒', '痒'],
  sting: ['刺痛'],
  swell: ['肿胀', '轻度肿胀'],
  bruise: ['淤青'],
  crust: ['结痂'],
  dark: ['色素沉着', '色沉'],
  acne: ['爆痘', '闭口', '痘痘'],
  papule: ['丘疹', '小疙瘩']
};

const RED_ALIAS = {
  pain: ['剧痛', '剧烈疼痛'],
  pus: ['化脓', '脓疱', '化脓/脓疱'],
  oozing: ['明显渗液', '渗液', '流水', '明显渗液/流水'],
  fever: ['发热', '全身不适', '发热/全身不适'],
  blister: ['水疱', '水泡'],
  eye: ['眼周红肿', '影响视力'],
  bleed: ['皮肤溃烂', '溃烂', '破溃', '出血']
};

function toIndex(aliases, canon) {
  const idx = new Map();
  for (const [id, list] of Object.entries(aliases)) {
    idx.set(id, id);
    for (const a of list) idx.set(String(a).toLowerCase().replace(/\s/g, ''), id);
  }
  for (const [id, def] of Object.entries(canon)) {
    idx.set(String(def.label).toLowerCase().replace(/\s/g, ''), id);
  }
  return idx;
}

const PROC_INDEX = toIndex(PROC_ALIAS, PROCS);
const ACTIVE_INDEX = toIndex(ACTIVE_ALIAS, ACTIVES);
const SYM_INDEX = toIndex(SYM_ALIAS, SYMS);
const RED_INDEX = toIndex(RED_ALIAS, REDS);

export function mapIds(list, index) {
  if (!list) return [];
  const arr = Array.isArray(list) ? list : String(list).split(/[,，、\s]+/);
  const out = [];
  for (const raw of arr) {
    if (!raw) continue;
    const key = String(raw).trim().toLowerCase().replace(/\s/g, '');
    if (index.has(key)) out.push(index.get(key));
  }
  return Array.from(new Set(out));
}

/** 结构化请求体 → 状态 */
export function stateFromForm(body = {}) {
  const S = {
    stage: null, procs: [], actives: [], syms: [], reds: [],
    trend: 'stable', negSym: false, asked: 0, stageAssumed: false, resultShown: false
  };

  const stage = String(body.stage || '').toLowerCase();
  const stageRaw = String(body.stage || '');
  if (stage === 'pre_op' || stage === 'pre' || stage === 'preop' || stageRaw === '术前规划') {
    S.stage = 'pre';
  } else if (stage.startsWith('post') || /术后/.test(stageRaw)) {
    const days = Number(body.daysSinceProcedure);
    const byStageField = /^d\d+$/.test(stageRaw) ? stageRaw : null;
    S.stage = days > 0 ? stageFromDays(days) : (byStageField || 'd7');
    if (!(days > 0) && !byStageField) S.stageAssumed = true;
  } else if (/^d\d+$/.test(stageRaw)) {
    S.stage = stageRaw;
  }

  S.procs = mapIds(body.procedures, PROC_INDEX);
  S.actives = mapIds(body.products, ACTIVE_INDEX);
  S.syms = mapIds(body.symptoms, SYM_INDEX);
  S.reds = mapIds(body.redSymptoms, RED_INDEX);

  // 表单里症状是一个大列表，红线症状混在里面时自动拆出来
  const extra = mapIds(body.symptoms, RED_INDEX);
  if (extra.length) {
    S.reds = Array.from(new Set(S.reds.concat(extra)));
    S.syms = S.syms.filter(id => !extra.includes(id));
  }

  // 严重度：剧痛需要中度以上，轻度则只按普通症状处理
  if (S.reds.includes('pain') && String(body.symptomSeverity) === 'mild') {
    S.reds = S.reds.filter(id => id !== 'pain');
    S.syms = Array.from(new Set(S.syms.concat('sting')));
  }

  const t = TREND_MAP[String(body.symptomTrend || body.trend || '').toLowerCase()];
  if (t) S.trend = t;

  return S;
}
