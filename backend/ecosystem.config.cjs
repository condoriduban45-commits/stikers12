module.exports = {
  apps: [
    {
      name: 'sticker-pro-api',
      script: 'server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '700M',
      env_production: {
        NODE_ENV: 'production'
      }
    }
  ]
};
