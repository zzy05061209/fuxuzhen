/**
 * 规则引擎回归测试：node --test test/
 * 覆盖：红线拦截 / 正常恢复 / 屏障受损 / 术前规划 / 信息不足追问 / 否定词 / 天数解析
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, parseDays, stageFromDays } from '../src/rules/nlp.js';
import { assess, buildResult, redPayload, toSpec } from '../src/rules/engine.js';
import { turn, newState } from '../src/rules/dialogue.js';
import { stateFromForm } from '../src/rules/mapping.js';

test('天数解析：中文/数字/周/月/口头表达', () => {
  assert.equal(parseDays('做完光子第三天').days, 3);
  assert.equal(parseDays('术后两周').days, 14);
  assert.equal(parseDays('一个月了').days, 31);
  assert.equal(parseDays('刚做完水光').days, 1);
  assert.equal(parseDays('术前规划，想排光子').pre, true);
  assert.equal(stageFromDays(2), 'd3');
  assert.equal(stageFromDays(10), 'd14');
});

test('红线：化脓 + 发热 → 直接就医分支，不追问', () => {
  const S = newState();
  const r = turn(S, '做完水光针第二天，有点化脓，还有点发烧');
  assert.equal(r.action, 'red');
  assert.equal(r.card.type, 'red');
  assert.equal(r.card.data.sections, null, '高风险分支不输出常规建议');
  assert.ok(r.card.data.warning.hits.includes('化脓 / 黄色分泌物'));
  assert.ok(r.card.data.warning.hits.includes('发热'));
});

test('红线：剧痛单独命中', () => {
  const r = turn(newState(), '术后第五天，疼得睡不着，越来越疼');
  assert.equal(r.action, 'red');
});

test('否定词不误判：没有化脓', () => {
  const ex = extract('术后第三天，有点红，但没化脓');
  assert.equal(ex.reds.includes('pus'), false);
  assert.ok(ex.syms.includes('redness'));
});

test('正常恢复：光子第三天泛红微痒且在缓解 → normal', () => {
  const r = turn(newState(), '做完光子第三天，脸红有点痒，好一点了');
  assert.equal(r.action, 'result');
  assert.equal(r.card.data.level, 'normal');
  assert.ok(r.card.data.stops.length >= 5);
  assert.ok(r.card.data.repairs.length >= 4);
  assert.ok(r.card.data.plan.items.length >= 5);
});

test('屏障受损：术后早期叠加 A 醇 → caution 且停用清单点名该成分', () => {
  const r = turn(newState(), '微针第三天，刺痛灼热，我还在用A醇');
  const d = r.card.data;
  assert.notEqual(d.level, 'normal');
  assert.match(d.stops.join(''), /维A醇/, '停用清单必须点名正在用的刺激成分');
});

test('术前规划：给出顺序逻辑与项目间隔', () => {
  const r = turn(newState(), '术前规划，想排点阵激光，我在用A醇');
  assert.equal(r.action, 'result');
  const spec = toSpec(assess(Object.assign(newState(), {
    stage: 'pre', procs: ['abl'], actives: ['retinol'], syms: []
  })));
  assert.equal(spec.stage, 'pre');
  assert.match(spec.planning.orderLogic, /先修屏障|先修护/);
  assert.ok(spec.planning.contraindications.length >= 4);
});

test('信息不足：先追问症状再出结果', () => {
  const r = turn(newState(), '有点不舒服');
  assert.equal(r.action, 'ask_sym');
  assert.equal(r.card, undefined);
});

test('缺阶段：先追问时间点', () => {
  const r = turn(newState(), '脸红有点痒');
  assert.equal(r.action, 'ask_stage');
});

test('两轮追问后仍没阶段 → 默认 d7 并标注保守评估', () => {
  const S = newState();
  turn(S, '脸红');
  turn(S, '有点痒');
  const r = turn(S, '还是差不多');
  assert.equal(r.action, 'result');
  assert.match(r.card.data.meta, /未明确天数/);
});

test('表单映射：结构化字段等价于一句话', () => {
  const S = stateFromForm({
    stage: 'post_op', daysSinceProcedure: 2, procedures: ['水光针'],
    products: ['维A醇（视黄醇）'], symptoms: ['泛红', '化脓/脓疱'],
    symptomTrend: 'worsening_rapid', symptomSeverity: 'moderate'
  });
  assert.equal(S.stage, 'd3');
  assert.ok(S.reds.includes('pus'));
  assert.equal(S.reds.includes('redness'), false, '红线症状要从普通症状里剥离');
  const payload = redPayload(S.reds);
  assert.equal(payload.riskLevel, 'high');
});

test('轻度剧痛降级为普通症状（对齐规格：中度以上才判定红线）', () => {
  const S = stateFromForm({ stage: 'post_op', daysSinceProcedure: 4, symptoms: ['剧痛'], symptomSeverity: 'mild' });
  assert.equal(S.reds.length, 0);
  assert.ok(S.syms.includes('sting'));
});

test('确定性：相同输入评分一致', () => {
  const build = () => Object.assign(newState(), { stage: 'd7', procs: ['peel'], actives: ['retinol'], syms: ['sting', 'warmth'], trend: 'worse1' });
  const a = assess(build()), b = assess(build());
  assert.equal(a.score, b.score);
  assert.equal(a.level, b.level);
});

test('文案合规：不出现诊断/治疗类措辞', () => {
  const r = assess(Object.assign(newState(), { stage: 'd7', procs: ['ipl'], syms: ['redness'], trend: 'stable' }));
  const text = JSON.stringify(buildResult(r));
  for (const bad of ['确诊', '诊断你', '处方药', '开药', '治愈', '根治']) {
    assert.equal(text.includes(bad), false, `命中了不该出现的词：${bad}`);
  }
});
