/**
 * 智能判断层（主体）：LLM 客户端 + 知识条目注入 + 结构化契约。
 * 四段结论内容由模型基于「输入 + 知识条目 + 历史」生成，不查表、不拼预置文案。
 */
import { STAGES, PROCS, ACTIVES, SYMS, TRENDS } from './knowledge.js';
import { LLM_MODEL, LLM_BASE_URL, LLM_KEY } from './config.js';

export async function callLLM({ system, messages, token }) {
  const key = token || LLM_KEY;
  const started = Date.now();
  const url = `${LLM_BASE_URL}/v1/messages`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
        'authorization': `Bearer ${key}`
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        max_tokens: 1800,
        temperature: 0.2,
        system,
        messages
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const t = await res.text().catch(() => '');
    const err = new Error(`LLM_HTTP_${res.status}`);
    err.status = res.status;
    err.detail = t.slice(0, 500);
    throw err;
  }

  const data = await res.json();
  const text = Array.isArray(data.content)
    ? data.content.map(b => (b && b.type === 'text' ? b.text : '')).join('')
    : '';
  if (!text.trim()) throw new Error('LLM_EMPTY_CONTENT');

  const usage = {
    input_tokens: data.usage?.input_tokens ?? null,
    output_tokens: data.usage?.output_tokens ?? null
  };
  return { text, usage, latencyMs: Date.now() - started, model: LLM_MODEL, provider: LLM_BASE_URL };
}

export function parseLLMText(text) {
  const cleaned = String(text).replace(/```(?:json)?/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('NO_JSON_IN_RESPONSE');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** 知识条目注入：只给「规则/原理/阶段特征」当推理素材，不给成品句子 */
export function buildContext(S) {
  const st = STAGES.find(s => s.id === S.stage) || STAGES[3];
  const expected = st.day !== null
    ? Object.entries(SYMS).filter(([, v]) => v.exp.includes(st.id)).map(([, v]) => v.label).join('、')
    : '（术前，无术后阶段特征）';
  const procTxt = S.procs.map(id => PROCS[id]?.label).filter(Boolean).join('、') || '（未记录）';
  const actTxt = S.actives.map(id => ACTIVES[id]?.label).filter(Boolean).join('、') || '（未记录）';

  return [
    `【知识条目·阶段】当前 = ${st.label}${st.day ? `（约第 ${st.day} 天）` : ''}。该阶段常见表现：${expected}。这些多为正常波动，但"持续加重 / 强度明显超标"要警惕。`,
    `【知识条目·本次输入】项目：${procTxt}；在用成分：${actTxt}。`,
    `【知识条目·刺激负荷】术后第1–7天应停用：维A醇/视黄醇、果酸AHA、水杨酸BHA、高浓度VC、美白猛药/氢醌、去角质/磨砂/洁面仪。原因=叠加会把"正常泛红"放大为持续刺激；时长=至屏障稳定（连续2–4周无泛红/刺痛/脱皮）。叠加≥2种、或破皮项目（微针/剥脱点阵）后仍用去角质 → 风险更高。判定要看"总刺激负荷"，不是逐项单独看。`,
    `【知识条目·恢复阶段】急性反应期(0–3天：泛红/灼热/轻肿常见) → 修复重建期(3–14天：脱皮/结痂/紧绷常见) → 稳定期(14天后)。症状与阶段明显不符（如"第1天就脱完一层皮"）= 矛盾信息，应反问澄清，不要硬给结论。`,
    `【知识条目·修护原则】四步=清洁(温和，每天1–2次) / 舒缓保湿(神经酰胺、泛醇B5、透明质酸、角鲨烷，洁面后3分钟内) / 屏障修护(减法为主，医用敷料每周2–3次) / 防晒(术后早期硬防晒，之后 SPF30+ PA+++)。术后早期不叠加、不闷敷、不热敷、不抓抠。`,
    `【知识条目·术前原则】先修护屏障(连续2–4周无泛红/刺痛/脱皮)再排项目；同区域光电与刷酸间隔2–4周；术前停维A醇/酸/去角质3–7天，剥脱项目提前1–2周。`,
    `【知识条目·安全边界】红线=剧痛/化脓/渗液/发热/大面积水疱/眼周红肿影响视力/破溃出血；命中→只建议立即线下就诊，绝不写居家护理。若判断有感染/过敏/接触性皮炎倾向，即使未命中红线也应建议线下就诊。区分比喻与真实："烫得像发烧"是灼热比喻、不算发热；"化脓了""一直渗水""睁不开眼"才是真实红线。`,
    `【口径】只用"评估/参考/护理建议"，不得出现"诊断/治疗/处方/治愈"。`
  ].join('\n');
}

const SCHEMA = `必须只输出一个 JSON 对象，不要输出任何其它文字或代码块标记。四段内容都要你按当前输入自己写，不要照抄知识条目原文。字段：
{
  "action": "result" | "clarify",             // 信息矛盾或不足以可靠判断时用 "clarify"
  "followUpQuestions": ["追问"],               // 仅 clarify 时填：第一条先点明矛盾/缺失点，再问最关键一项，最多2条
  "triage": {
    "level": "normal" | "barrier" | "offline", // 三态枚举
    "label": "偏正常波动 | 屏障受损，需加强修护 | 建议线下确认（术前可用 可以进入规划/建议先修护/先确认状态）",
    "reasoning": "结合 天数+干预史+症状+趋势 写推理链，说明为什么是这个结论",
    "basis": [{"kind":"input|rule","text":"短标签"}]
  },
  "stopList": [{"stop":"停用什么","why":"为什么","howLong":"停多久"}],
  "repair": [{"step":"清洁|舒缓保湿|屏障修护|防晒","action":"具体做法","intensity":"强度","frequency":"频次"}],  // 固定四步
  "planning": {"logic":"先修护屏障、后做治疗的先后逻辑","contraindications":["禁忌边界条目"],"nextCheck":"复拍/复诊时间"},
  "redFlags": [],                               // 仅当从口语里语义判断出确实存在硬红线时填，取值 pain|pus|oozing|fever|blister|eye|bleed；比喻句不算
  "disclaimer": "本结果仅供皮肤护理与术后随访参考，不替代线下医生诊断与面诊方案。",
  "confidence": 0.0,
  "needsClarify": false,
  "missingInfo": ["还缺哪些信息才能判断"]
}`;

const FEW_SHOT = `【JSON 结构示例（内容仅为占位，务必替换成你自己的推理）】
{"action":"result","triage":{"level":"normal","label":"偏正常波动","reasoning":"（你的推理链）","basis":[{"kind":"input","text":"阶段·xx"},{"kind":"rule","text":"规则·xx"}]},"stopList":[{"stop":"xx","why":"xx","howLong":"xx"}],"repair":[{"step":"清洁","action":"xx","intensity":"温和","frequency":"每天1–2次"},{"step":"舒缓保湿","action":"xx","intensity":"xx","frequency":"xx"},{"step":"屏障修护","action":"xx","intensity":"xx","frequency":"xx"},{"step":"防晒","action":"xx","intensity":"严格","frequency":"外出即用"}],"planning":{"logic":"先修护屏障，再做治疗……","contraindications":["xx"],"nextCheck":"xx"},"redFlags":[],"disclaimer":"本结果仅供皮肤护理与术后随访参考，不替代线下医生诊断与面诊方案。","confidence":0.8,"needsClarify":false,"missingInfo":[]}`;

function buildSystem(S) {
  return `你是「肤序诊」皮肤术后随访与术前避坑决策助手，面向有皮肤管理及轻医美需求的用户，解决术后恢复焦虑盲目试错、术前项目顺序错配与成分禁忌叠加两类问题。风格简洁、克制、专业、易用。你只做"评估/参考/护理建议"，不构成医疗诊断。

你的任务：基于结构化字段 + 用户口语描述，做语义理解与推理链，输出结构化 JSON。四段内容（分诊判断 / 停用清单 / 修护方案 / 术前说明）都要由你自己生成，不要查表、不要逐项打勾、不要复述下面知识条目的原句。当信息矛盾或不足以可靠判断时，用 action="clarify"：第一条 followUpQuestions 先一句话点明矛盾/缺失点，再只问最关键的一项，最多两条追问。

${buildContext(S)}

${SCHEMA}

${FEW_SHOT}`;
}

function describeInput(S, body, session) {
  const lines = [];
  const st = STAGES.find(s => s.id === S.stage);
  lines.push(`阶段：${st ? st.label : '未知'}`);
  lines.push(`已做项目：${S.procs.length ? S.procs.map(id => PROCS[id]?.label).filter(Boolean).join('、') : '（未记录）'}`);
  lines.push(`在用产品/成分：${S.actives.length ? S.actives.map(id => ACTIVES[id]?.label).filter(Boolean).join('、') : '（未记录）'}`);
  lines.push(`症状：${S.syms.length ? S.syms.map(id => SYMS[id]?.label).filter(Boolean).join('、') : '无异常'}`);
  if (S.trend) lines.push(`趋势：${(TRENDS[S.trend] || {}).label || S.trend}`);
  if (body.freeText) lines.push(`用户补充描述（口语原文，需语义理解）：${body.freeText}`);
  if (Array.isArray(body.revisedSlots) && body.revisedSlots.length) lines.push(`本次修订的槽位（据此重新推理，不要打补丁）：${body.revisedSlots.join('、')}`);
  if (session && session.lastConclusion) lines.push(`上次结论摘要（仅参考，以本次输入为准）：${session.lastConclusion}`);
  return lines.join('\n');
}

export async function assessWithLLM(S, body, session, token) {
  const system = buildSystem(S);
  const user = describeInput(S, body, session);
  const { text, usage, latencyMs, model, provider } = await callLLM({ system, messages: [{ role: 'user', content: user }], token });
  const json = parseLLMText(text);
  return { json, usage, latencyMs, model, provider };
}
