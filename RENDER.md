# 部署到 Render（免费，让朋友通过公网链接用智能版）

这条路线把「肤序诊」智能版（前端 + LLM 后端）放到 Render 免费托管上，朋友打开一个公开链接就能用，**不用你电脑一直开着**。

## 0. 你需要的准备

- 一个 GitHub 账号（放代码）
- 一个 Render 账号（render.com，用 GitHub 账号直接登录即可）
- 你的 DeepSeek key（`sk-...`）

## 1. 把代码推到 GitHub

本地仓库已经初始化好了。只需在你自己的 GitHub 上新建一个**空仓库**（不要勾选 README/gitignore），然后在本机执行：

```bash
cd /Users/zzy/Desktop/fuxuzhen
git remote add origin https://github.com/你的用户名/你的仓库名.git
git branch -M main
git push -u origin main
```

## 2. 在 Render 用 Blueprint 一键建服务

1. Render 控制台 → **New → Blueprint**。
2. 授权并选择你刚推的那个仓库。
3. Render 会自动读取仓库里的 `render.yaml`，识别出一个 web 服务 `fuxuzhen`（Node，免费档）。
4. 它会提示补填密钥变量 `ANTHROPIC_AUTH_TOKEN` —— 这里粘贴你的真实 DeepSeek key（只存在 Render，不进仓库）。
5. 点 **Apply**，等 2–3 分钟构建完成。

## 3. 拿到链接发朋友

构建完成后，Render 会给你一个 `https://fuxuzhen.onrender.com` 这样的链接，直接把链接发给朋友即可。

## 环境变量清单

| 变量 | 值 | 是否必填 |
|---|---|---|
| `ANTHROPIC_BASE_URL` | `https://api.deepseek.com/anthropic` | 是（render.yaml 已预填） |
| `ANTHROPIC_AUTH_TOKEN` | 你的真实 `sk-...` key | 是（密钥，手动填） |
| `LLM_MODEL` | `deepseek-chat` | 否（默认即此） |
| `PORT` | Render 自动注入 | 否 |

## 部署后要知道的三件事

1. **免费档会休眠**：长时间没人访问后实例会休眠，下一个朋友打开要等十几秒唤醒。这是免费的代价；要秒开就升级付费档或换自建服务器。
2. **照片不留存**：Render 免费文件系统不持久，上传的照片重启会丢（判定不依赖照片，不影响核心功能）。
3. **额度安全**：公网链接 = 任何拿到链接的人都能用、都会消耗你的 DeepSeek 额度。朋友试用没问题；正式开放前强烈建议加一层访问口令/限流（见下）。

## 可选：加一个简单访问口令（防额度被刷）

如果担心链接外泄导致额度被刷，可以在 Render 环境变量里加一个 `ACCESS_PASSWORD`，并让服务只对带正确口令的请求出结果。需要的话我可以帮你把这层访问控制加进 `server.js`。
