module.exports = {
  apps: [{
    name: 'fuxuzhen',
    script: 'server.js',
    cwd: '/opt/fuxuzhen',
    instances: 1,
    autorestart: true,
    max_memory_restart: '300M',
    env: {
      NODE_ENV: 'production',
      PORT: 5000,
      UPLOAD_SECRET: '请改成你自己的随机字符串'
    },
    out_file: 'logs/out.log',
    error_file: 'logs/err.log',
    time: true
  }]
};
