# 肤序诊 · 本地版（前端 + 确定性规则引擎后端）

把你原来那个「纯前端单文件」拆成了两层：**界面归界面，判定归后端**。
一句话进去，规则引擎出结果，不再把医学判定逻辑散落在浏览器里。

- 前端：`web/index.html`（保留你原来的视觉与交互，样式一行没改，只把判定改成调接口）
- 后端：Express + 纯函数规则引擎（不接大模型、不联网，同样输入永远同样输出）
- 原来的单文件版完整保留在 `web/原版-纯前端.html`，可对照行为

## 跑起来

```bash
npm install
npm start
# 浏览器打开 http://localhost:5000
```

其他命令：

```bash
npm test          # 14 条规则回归测试
npm run dev       # 改了代码自动重启
```

## 目录

```
server.js                 服务入口：静态前端 + /api/v1 + 照片签名访问
src/rules/
  knowledge.js            知识库：阶段/项目/成分/症状/红线/趋势 + 关键词规则表
  nlp.js                  一句话 → 结构化（天数解析、否定词、症状抽取）
  engine.js               评分分层 + 四段文案 + 结构化输出
  dialogue.js             对话状态机：追问 / 出结果 / 就医分支
  mapping.js              表单字段 → 状态（结构化 API 用）
src/routes/assessments.js API 路由、会话存储、照片签名
test/rules.test.js        回归测试
web/index.html            前端（调接口版）
web/原版-纯前端.html       你原来的版本
uploads/                  上传的照片（仅本地，带签名才能访问）
```

## 判定链路（和你的方案一致）

```
请求 → 第一层 红线拦截（命中即返回就医卡，屏蔽常规建议）
     → 第二层 确定性规则引擎（阶段 × 项目 × 成分 × 症状 × 趋势 → 评分分层）
     → 第三层 四段式输出（分诊判断 / 今日停用 / 今明修护 / 术前顺序与禁忌）
```

评分是加权累加：趋势分 + 各症状权重（不在本阶段常见期内额外 +1.2）+ 刺激成分叠加 +
破皮期用去角质 + 多项目叠加。
`pre` 分支阈值 2.8 / 5.0，术后分支 2.5 / 5.5，≥上限即转"建议线下确认"。

## API

### 1. 对话式（前端在用）

`POST /api/v1/assessments/turn`

```json
{ "sessionId": "可选，首次不传", "text": "做完光子第三天，脸红有点痒，好一点了" }
```

返回：

```json
{
  "ok": true,
  "sessionId": "uuid（后续轮次带上以保留上下文）",
  "action": "ask_sym | ask_stage | result | red | reset",
  "reply": "带简单 HTML 的回复文案",
  "chips": ["快捷回复建议"],
  "card": { "type": "result | red", "data": { ... } },
  "state": { "stage": "d7", "procs": [], "actives": [], "syms": [], ... }
}
```

### 2. 表单式（结构化，可带照片）

`POST /api/v1/assessments`，`application/json` 或 `multipart/form-data`

| 字段 | 说明 |
| --- | --- |
| `stage` | `pre_op` / `post_op` |
| `daysSinceProcedure` | 术后天数，术前填 0 |
| `procedures` | 项目数组，如 `["光子嫩肤", "微针"]` |
| `products` | 在用成分数组，如 `["维A醇（视黄醇）", "果酸"]` |
| `symptoms` | 症状数组（红线症状混在里面会自动拆出来） |
| `symptomTrend` | `worsening_rapid` / `worsening_slow` / `stable` / `improving` |
| `symptomSeverity` | `mild` / `moderate` / `severe`（剧痛需中度以上才判红线） |
| `photos` | 0–3 张图片（multipart），存 `uploads/`，返回带签名 URL |

返回 `riskLevel` + `triage` + `stopList` + `carePlan` + `planning` + `disclaimer`，
高风险时返回 `warning`（含 hits / actionGuide / avoidList），且 `sections: null`。

### 3. 其他

- `GET /api/v1/options`：前端选项数据
- `GET /api/v1/assessments/recent`：最近 10 次记录
- `GET /health`：健康检查
- `GET /uploads/:name?expires=&sig=`：签名照片（篡改或过期返回 403）

## 已验证的行为

| 场景 | 期望 | 实际 |
| --- | --- | --- |
| 术后 2 天 + 化脓 + 发热 | 就医分支，不输出修护清单 | ✅ `high`，命中 2 项 |
| 光子第 3 天 + 泛红微痒 + 缓解 | 正常波动 | ✅ `normal` |
| 微针第 3 天 + 刺痛灼热 + 在用 A 醇 | 非正常，停用清单点名 A 醇 | ✅ 停用条目含「维A醇」 |
| 术前 + 想排点阵 + 在用 A 醇 | 先修护后治疗 + 停药窗口 | ✅ 6 条术前禁忌 |
| 只说"有点不舒服" | 先追问症状 | ✅ `ask_sym` |
| 照片签名访问 | 正常 200 / 篡改 403 | ✅ |

## 几个约束

- 照片只落本地 `uploads/`，用在"自己前后对比"，**不参与判定**，也没接任何图像识别。
- 高风险分支只给就医指引，不给居家护理方案——避免"自己还能处理"的错觉。
- 文案里不出现「诊断 / 治疗 / 处方 / 治愈」，只用「评估 / 参考 / 护理建议」。
- 规则是纯函数，改 `knowledge.js` 里的权重和规则表就能调，不需要动业务代码。

## 部署

云服务器（pm2 + Nginx）、免费 PaaS、Docker 三条路线，含安全组、备案、持久化等注意事项，见 [DEPLOY.md](DEPLOY.md)。
配套文件：`deploy/Dockerfile`、`deploy/nginx.conf`、`deploy/ecosystem.config.cjs`。
