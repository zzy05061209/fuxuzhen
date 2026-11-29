/**
 * 肤序诊 · 本地服务
 * 一个进程同时提供：静态前端（web/）+ 规则引擎 API（/api/v1）
 * 启动：npm start   →  http://localhost:5000
 */
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import router, { UPLOAD_DIR, getEngineStatus } from './src/routes/assessments.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5000);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024, files: 3 },
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(jpeg|png|webp|heic)$/.test(file.mimetype);
    cb(ok ? null : new Error('ONLY_IMAGE_ALLOWED'), ok);
  }
});

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// 请求日志
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - t0}ms)`);
  });
  next();
});

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'fuxuzhen-api', version: 'v1', time: new Date().toISOString(), uptime: process.uptime() });
});

// 引擎/模型/密钥状态，前端启动时读取
app.get('/api/health', (req, res) => {
  res.json({ ok: true, ...getEngineStatus(), time: new Date().toISOString() });
});

// multipart 表单 + 可选照片
app.use('/api/v1/assessments', (req, res, next) => {
  if (req.method === 'POST' && req.is('multipart/form-data')) {
    return upload.array('photos', 3)(req, res, next);
  }
  next();
});

app.use('/api/v1', router);

// 照片访问（带签名校验）
app.get('/uploads/:name', (req, res) => {
  const { expires = '0', sig = '' } = req.query;
  const expect = crypto.createHmac('sha256', process.env.UPLOAD_SECRET || 'fuxuzhen-local-secret')
    .update(`${req.params.name}:${expires}`).digest('hex').slice(0, 16);
  if (sig !== expect || Number(expires) < Date.now()) return res.status(403).send('链接已失效');
  res.sendFile(path.join(UPLOAD_DIR, req.params.name));
});

// 静态前端
app.use(express.static(path.join(__dirname, 'web'), { extensions: ['html'] }));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'web', 'index.html')));

app.use((req, res) => res.status(404).json({ ok: false, error: 'NOT_FOUND', path: req.originalUrl }));
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  res.status(400).json({ ok: false, error: err.message || 'BAD_REQUEST' });
});

app.listen(PORT, () => {
  console.log(`肤序诊 已启动：http://localhost:${PORT}`);
  console.log(`健康检查：    http://localhost:${PORT}/health`);
});
