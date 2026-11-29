# 部署到云服务器

项目只有两样东西：Express 服务 + 静态页面，没有数据库、没有外部 API。所以部署很轻。

## 方案 A：自己有云服务器（推荐，可控）

机器：Ubuntu 22.04 / 24.04，1 核 2G 最低配就够（学生机、轻量应用服务器都行）。

### 1. 装 Node

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v
```

国内机器换源：

```bash
npm config set registry https://registry.npmmirror.com
```

### 2. 上传代码

在**你自己电脑**上执行（不要传 node_modules）：

```bash
rsync -avz --exclude node_modules --exclude uploads --exclude logs --exclude 截图 \
  ./  root@你的服务器IP:/opt/fuxuzhen/
```

或者服务器上 `git clone`，二选一。

### 3. 装依赖并试跑

```bash
cd /opt/fuxuzhen
npm install --omit=dev
PORT=5000 node server.js
```

浏览器访问 `http://服务器IP:5000`，能出页面就对了。`Ctrl+C` 停掉，下面用 pm2 常驻。

### 4. pm2 常驻 + 开机自启

```bash
sudo npm i -g pm2
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup            # 按提示复制它输出的那行命令执行
```

常用：`pm2 status` / `pm2 logs fuxuzhen` / `pm2 restart fuxuzhen`

### 5. 安全组开端口

云厂商控制台 → 安全组/防火墙 → 放行 `5000`（或只放行 80，见下一步）。

### 6. Nginx 反代到 80（可选但建议）

```bash
sudo apt install -y nginx
sudo cp deploy/nginx.conf /etc/nginx/sites-available/fuxuzhen
sudo ln -s /etc/nginx/sites-available/fuxuzhen /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

之后访问 `http://服务器IP` 就行，不用带端口。上域名 + HTTPS：

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d 你的域名
```

> 国内服务器：**用 IP 访问不需要备案**；一旦绑域名走 80/443，未备案会被拦，需要先备案。

### 7. 更新代码

```bash
rsync -avz --exclude node_modules --exclude uploads --exclude logs ./ root@IP:/opt/fuxuzhen/
ssh root@IP "cd /opt/fuxuzhen && npm install --omit=dev && pm2 restart fuxuzhen"
```

## 方案 B：没有服务器，用免费 PaaS

- **Render**：新建 Web Service，连 GitHub 仓库，Build `npm install`，Start `npm start`，免费层够个人用。缺点是免费实例会休眠，访问要等十几秒唤醒；且**文件系统不持久**，`uploads/` 里的照片重启会丢（判定不依赖照片，影响不大）。
- **Fly.io**：支持 Docker，直接用 `deploy/Dockerfile`，有免费额度。
- **Vercel**：能跑 Express，但同样是临时文件系统，且照片上传体验差，不太适合这个项目。

## 方案 C：Docker（服务器上更干净）

```bash
docker build -f deploy/Dockerfile -t fuxuzhen .
docker run -d --name fuxuzhen -p 5000:5000 \
  -v /opt/fuxuzhen/uploads:/app/uploads \
  --restart unless-stopped fuxuzhen
```

## 三个容易踩的坑

1. **别把 node_modules 传上去**：平台架构不同（你 Mac 是 arm64，服务器是 x86），传上去会报 `Invalid ELF header`，必须在服务器上重新 `npm install`。
2. **uploads 要做持久化**：Docker 用 `-v` 挂载，PaaS 用对象存储（如 Supabase Storage / 阿里云 OSS）。否则重启丢照片。
3. **会话在内存里**：`src/routes/assessments.js` 用 Map 存对话状态，重启就清空。做演示没影响；要真上线就换 Redis 或前端把 state 一起带上来。

## 上线前的自检

```bash
curl http://你的地址/health                  # 应返回 ok:true
curl -X POST http://你的地址/api/v1/assessments/turn \
  -H 'Content-Type: application/json' \
  -d '{"text":"做完光子第三天，脸红有点痒，好一点了"}'
```

第二条应返回 `action: "result"` 和 `normal`。返回 502 就是 Nginx 没连上后端，检查 `pm2 status` 和端口。
