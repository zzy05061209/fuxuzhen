/**
 * 知识库：阶段 / 项目 / 成分 / 症状 / 红线 / 趋势 的定义与关键词规则
 * 所有判定都基于这里的确定性规则，不调用任何大模型。
 */

export const STAGES = [
  { id: 'pre', label: '术前规划',       day: null },
  { id: 'd1',  label: '术后 24 小时内', day: 1 },
  { id: 'd3',  label: '术后第 2–3 天',  day: 3 },
  { id: 'd7',  label: '术后第 4–7 天',  day: 7 },
  { id: 'd14', label: '术后第 8–14 天', day: 14 },
  { id: 'd30', label: '术后 15 天以上', day: 30 }
];

export const PROCS = {
  ipl:    { label: '光子嫩肤 / 强脉冲光', type: 'energy' },
  abl:    { label: '剥脱性点阵激光',     type: 'laser_abl' },
  nonabl: { label: '非剥脱激光 / 皮秒',  type: 'laser_non' },
  needle: { label: '微针 / 滚针',        type: 'injured' },
  boost:  { label: '水光针 / 中胚层',    type: 'injured' },
  peel:   { label: '果酸 / 水杨酸焕肤',  type: 'peel' },
  rf:     { label: '热玛吉 / 超声炮',    type: 'energy' },
  clean:  { label: '小气泡 / 深层清洁',  type: 'care' },
  none:   { label: '暂未做项目',         type: 'none' }
};

export const ACTIVES = {
  retinol: { label: '维A醇 / 视黄醇',           type: 'active' },
  vc:      { label: '高浓度 VC',                type: 'active' },
  whiten:  { label: '美白猛药 / 氢醌',          type: 'active' },
  aha:     { label: '果酸（AHA）',              type: 'acid' },
  bha:     { label: '水杨酸（BHA）',            type: 'acid' },
  scrub:   { label: '去角质 / 磨砂 / 清洁面膜', type: 'exfoliate' },
  niacin:  { label: '烟酰胺',                   type: 'mild' },
  growth:  { label: '修复精华 / 生长因子',      type: 'repair' },
  dress:   { label: '医用敷料 / 修复面膜',      type: 'repair' },
  oint:    { label: '抗生素软膏（遵医嘱）',     type: 'repair' },
  basic:   { label: '基础清洁保湿防晒',         type: 'basic' },
  none2:   { label: '未使用功效产品',           type: 'none' }
};

export const SYMS = {
  redness: { label: '泛红',         w: 1.0, exp: ['d1', 'd3', 'd7', 'd14'] },
  warmth:  { label: '灼热感',       w: 1.0, exp: ['d1', 'd3'] },
  tight:   { label: '紧绷 / 干燥',  w: 1.0, exp: ['d1', 'd3', 'd7'] },
  flake:   { label: '脱皮 / 起屑',  w: 1.0, exp: ['d3', 'd7', 'd14'] },
  itch:    { label: '微痒',         w: 0.8, exp: ['d3', 'd7', 'd14'] },
  sting:   { label: '刺痛',         w: 2.0, exp: ['d1', 'd3'] },
  swell:   { label: '轻度肿胀',     w: 1.0, exp: ['d1', 'd3'] },
  bruise:  { label: '淤青',         w: 0.5, exp: ['d1', 'd3', 'd7'] },
  crust:   { label: '结痂',         w: 0.6, exp: ['d1', 'd3', 'd7'] },
  dark:    { label: '色沉 / 变深',  w: 0.8, exp: ['d14', 'd30'] },
  acne:    { label: '爆痘 / 闭口',  w: 0.6, exp: ['d7', 'd14', 'd30'] },
  papule:  { label: '丘疹 / 小疙瘩', w: 0.8, exp: ['d14', 'd30'] }
};

/** 红线症状：命中即走就医分支，不再输出常规护理建议 */
export const REDS = {
  pain:    '剧烈疼痛 / 疼痛持续加重',
  pus:     '化脓 / 黄色分泌物',
  oozing:  '明显渗液 / 流水',
  fever:   '发热',
  blister: '大面积水疱',
  eye:     '眼周严重红肿、影响视力',
  bleed:   '破溃 / 出血不止'
};

export const TRENDS = {
  worse3: { label: '明显加重', score: 3.0 },
  worse1: { label: '略有加重', score: 1.5 },
  stable: { label: '基本稳定', score: 0.3 },
  better: { label: '正在缓解', score: -1.5 }
};

/** 刺激型成分（术后需要停用的一类） */
export const HARSH_IDS = ['retinol', 'aha', 'bha', 'vc', 'whiten', 'scrub'];

/* ---------- 关键词规则表（顺序有意义，先匹配先命中） ---------- */

export const RULE_PROC = [
  { id: 'ipl',     re: /光子|强脉冲|彩光|OPT|IPL|M22/i },
  { id: 'abl',     re: /剥脱性|剥脱点阵|点阵激光|点阵|二氧化碳|CO2|CO₂/i },
  { id: 'nonabl',  re: /非剥脱|皮秒|超皮秒|调Q|调q|白瓷娃娃|净肤激光/ },
  { id: 'needle',  re: /微针|滚针|黄金微针/ },
  { id: 'boost',   re: /水光|中胚层|婴儿针/ },
  { id: 'peel',    re: /焕肤|刷[^，。]{0,2}酸|果酸焕肤|水杨酸焕肤/ },
  { id: 'rf',      re: /热玛吉|超声炮|热拉提|射频|超声刀/ },
  { id: 'clean',   re: /小气泡|海菲秀|清洁毛孔/ }
];

export const RULE_ACTIVE = [
  { id: 'retinol', re: /维\s*A醇|维A|视黄醇|A醇|A酸|早C晚A|早c晚a|视黄醛/i },
  { id: 'vc',      re: /高浓度\s*VC|高浓度维C|左旋C|VC精华|维C精华/i },
  { id: 'whiten',  re: /美白|氢醌|377|熊果苷|传明酸|淡斑|祛斑/ },
  { id: 'aha',     re: /果酸|AHA|杏仁酸|甘醇酸|乳酸/i },
  { id: 'bha',     re: /水杨酸|BHA|辛酰水杨酸/i },
  { id: 'scrub',   re: /去角质|磨砂|清洁面膜|泥膜|洁面仪|撕拉|磨砂膏/ },
  { id: 'niacin',  re: /烟酰胺|B3/ },
  { id: 'growth',  re: /修复精华|生长因子|EGF|表皮生长因子|B5|泛醇|神经酰胺|积雪草/ },
  { id: 'dress',   re: /医用敷料|修复面膜|面膜|敷料/ },
  { id: 'oint',    re: /抗生素软膏|百多邦|夫西地酸|红霉素软膏|莫匹罗星/ },
  { id: 'basic',   re: /洗面奶|洁面|面霜|保湿霜|只涂防晒|基础护肤/ }
];

export const RULE_SYM = [
  { id: 'redness', re: /泛红|发红|红红的|很红|有点红|红斑|红/ },
  { id: 'warmth',  re: /灼热|发烫|火辣|烫/ },
  { id: 'tight',   re: /紧绷|干燥|很干|有点干|缺水|干得/ },
  { id: 'flake',   re: /脱皮|起皮|掉皮|脱屑|起屑|皮屑/ },
  { id: 'itch',    re: /痒|瘙痒/ },
  { id: 'sting',   re: /刺痛|刺疼|蛰/ },
  { id: 'swell',   re: /水肿|肿了|有点肿|肿胀/ },
  { id: 'bruise',  re: /淤青|发青|青紫/ },
  { id: 'crust',   re: /结痂|痂|结疤/ },
  { id: 'dark',    re: /色沉|变黑|反黑|颜色变深|变深|色素/ },
  { id: 'acne',    re: /爆痘|长痘|闭口|痘痘|粉刺/ },
  { id: 'papule',  re: /丘疹|小疙瘩|颗粒|凸起/ }
];

export const RULE_RED = [
  { id: 'pain',    re: /剧痛|很痛|特别痛|疼得|痛得|疼的厉害|越来越疼|疼痛加剧|痛到|痛醒/ },
  { id: 'pus',     re: /化脓|有脓|脓/ },
  { id: 'oozing',  re: /渗液|渗出|流水|渗水|一直湿/ },
  { id: 'fever',   re: /发热|发烧|低烧|体温/ },
  { id: 'blister', re: /水疱|水泡|大水泡/ },
  { id: 'eye',     re: /眼周|眼睛|视力|睁不开/ },
  { id: 'bleed',   re: /破溃|出血|流血/ }
];

export const RULE_TREND = [
  { id: 'worse3',  re: /越来越|加重|更严重|严重了|厉害了|恶化|更红|更疼|不退|没好转|没好|严重/ },
  { id: 'worse1',  re: /有点加重|稍微加重|比昨天明显/ },
  { id: 'better',  re: /好转|好一点|好些|好多了|退了|减轻|缓解|消了|不红了|不痒了|淡了|舒服多了|恢复得不错/ },
  { id: 'stable',  re: /差不多|没变化|稳定|还是那样/ }
];

/** 前端选项（/api/v1/options 返回，前端不再硬编码） */
export const OPTIONS = {
  stages: STAGES.map(s => ({ id: s.id, label: s.label, day: s.day })),
  procedures: Object.entries(PROCS).map(([id, v]) => ({ id, label: v.label })),
  products: Object.entries(ACTIVES).map(([id, v]) => ({ id, label: v.label })),
  symptoms: Object.entries(SYMS).map(([id, v]) => ({ id, label: v.label })),
  highRiskSymptoms: Object.entries(REDS).map(([id, label]) => ({ id, label })),
  trends: Object.entries(TRENDS).map(([id, v]) => ({ id, label: v.label }))
};
