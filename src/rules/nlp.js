/**
 * 自然语言解析层：把用户的一句话拆成结构化字段
 * 纯函数，无 IO，方便单元测试。
 */
import { RULE_PROC, RULE_ACTIVE, RULE_SYM, RULE_RED, RULE_TREND } from './knowledge.js';

const CN_NUM = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

export function cn2num(s) {
  s = String(s).replace(/\s/g, '');
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === '十') return 10;
  if (s.length === 1) return CN_NUM[s] ?? NaN;
  if (s.startsWith('十')) return 10 + (CN_NUM[s[1]] ?? 0);
  if (s.includes('十')) {
    const p = s.split('十');
    return (CN_NUM[p[0]] ?? 0) * 10 + (p[1] ? (CN_NUM[p[1]] ?? 0) : 0);
  }
  return NaN;
}

/** 文本 → {pre:true} 或 {days:n}，识别不出返回 null */
export function parseDays(text) {
  if (/术前|还没做|(准备|打算|计划|想|预约|下周|过几天|隔几天)[^，。]{0,8}(做|打|刷|安排|排)/.test(text)) return { pre: true };

  let m = text.match(/(\d+|[一二两三四五六七八九十]+)\s*个?月/);
  if (m) { const n = cn2num(m[1]); if (!isNaN(n)) return { days: Math.max(n * 30, 31) }; }

  m = text.match(/(\d+|[一二两三四五六七八九十]+)\s*个?周|半个月|半月/);
  if (m) {
    if (/半个月|半月/.test(text)) return { days: 14 };
    const n = cn2num(m[1]);
    if (!isNaN(n)) return { days: n * 7 };
  }

  m = text.match(/(?:第|术后|做完|做完后|已经|过了)\s*(\d+|[一二两三四五六七八九十]+)\s*天/) ||
      text.match(/(\d+|[一二两三四五六七八九十]+)\s*天(?:前|了)?/);
  if (m) { const n = cn2num(m[1]); if (!isNaN(n)) return { days: Math.max(n, 1) }; }

  if (/刚刚|刚做完|刚做|今天刚|今天做|今天打|今天刷|几小时|几十分钟|这会儿/.test(text)) return { days: 1 };
  if (/当天/.test(text) && /(做|打|刷)/.test(text)) return { days: 1 };
  if (/昨天[^，。]{0,4}(做|打|刷|去)|(做完|做了)[^，。]{0,3}昨天/.test(text)) return { days: 2 };
  if (/前天[^，。]{0,4}(做|打|刷|去)/.test(text)) return { days: 3 };
  if (/第二天|第三天/.test(text) && /(做|打|刷|术后)/.test(text)) return { days: /第三天/.test(text) ? 3 : 2 };
  if (/上周|一周|七天/.test(text)) return { days: 7 };
  if (/两周|十四天/.test(text)) return { days: 14 };
  if (/一个月|30天|一个多月/.test(text)) return { days: 31 };
  return null;
}

export function stageFromDays(days) {
  if (days <= 1) return 'd1';
  if (days <= 3) return 'd3';
  if (days <= 7) return 'd7';
  if (days <= 14) return 'd14';
  return 'd30';
}

/** 只看紧邻的否定词，避免「受不了…」这种远处的「不」误判 */
export function negAt(text, idx) {
  const pre = text.slice(Math.max(0, idx - 4), idx);
  return /(没有|没|无|不是|未|别|不)(怎么|太|再|会|要|觉得)?$/.test(pre);
}

export function scan(text, rules) {
  const pos = [], neg = [];
  rules.forEach(r => {
    const m = text.match(r.re);
    if (!m) return;
    if (r.id === 'stage' || r.id === 'trend') { pos.push(r.id); return; }
    (negAt(text, m.index) ? neg : pos).push(r.id);
  });
  return { pos, neg };
}

export function uniq(a) { return Array.from(new Set(a)); }

/** 一句话 → 结构化抽取结果 */
export function extract(text) {
  const out = {
    stage: null, procs: [], actives: [], syms: [], reds: [], trend: null,
    procNeg: [], activeNeg: [], symNeg: [], redNeg: []
  };

  const d = parseDays(text);
  if (d && d.pre) out.stage = 'pre';
  else if (d && d.days) out.stage = stageFromDays(d.days);

  // 刷酸歧义：在家自己刷 → 视为在用酸
  const homeAcid = /在家|自己刷|自己用/.test(text);

  const p = scan(text, RULE_PROC);
  if (p.pos.includes('nonabl')) p.pos = p.pos.filter(id => id !== 'abl'); // 「非剥脱点阵」优先判为非剥脱
  p.pos.forEach(id => {
    if (id === 'peel' && homeAcid) { out.actives.push('aha'); return; }
    out.procs.push(id);
  });
  p.neg.forEach(id => out.procNeg.push(id));

  const a = scan(text, RULE_ACTIVE);
  a.pos.forEach(id => {
    if (id === 'aha' && out.procs.includes('peel')) return; // 已计入项目
    out.actives.push(id);
  });
  a.neg.forEach(id => out.activeNeg.push(id));

  const s = scan(text, RULE_SYM);
  out.syms = s.pos;
  out.symNeg = s.neg;

  const r = scan(text, RULE_RED);
  out.reds = r.pos;
  out.redNeg = r.neg;

  for (const rule of RULE_TREND) {
    if (rule.re.test(text)) { out.trend = rule.id; break; }
  }
  return out;
}

/** 把抽取结果合并进会话状态（否定词会从已有状态里移除） */
export function applyExtract(S, ex) {
  if (ex.stage) S.stage = ex.stage;
  S.procs   = uniq(S.procs.concat(ex.procs).filter(id => !ex.procNeg.includes(id)));
  S.actives = uniq(S.actives.concat(ex.actives).filter(id => !ex.activeNeg.includes(id)));
  S.syms    = uniq(S.syms.concat(ex.syms).filter(id => !ex.symNeg.includes(id)));
  S.reds    = uniq(S.reds.concat(ex.reds).filter(id => !ex.redNeg.includes(id)));
  if (ex.symNeg.length) S.negSym = true;
  if (ex.trend) S.trend = ex.trend;
  return S;
}
