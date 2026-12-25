import { spawnSync } from 'child_process';
import { join } from 'path';

describe('config.env', () => {
  it('stays quiet when the configuration is merged at startup', () => {
    const values = {
      NSC__EMAIL__SMTP__AUTH__PASS: 'made-up-smtp-value',
      NSC__JWT__REFRESH__SECRET: 'made-up-refresh-value',
      NSC__JWT__SECRET: 'made-up-jwt-value',
      NSC__MONGOOSE__URI: 'mongodb://made-up-host/made-up-db',
      NSC__REDIS__HOST: 'made-up-redis-host',
      NSC__REDIS__PASSWORD: 'made-up-redis-value',
    };
    // Both server modules call CoreModule.forRoot, which creates a ConfigService with the whole configuration each time
    const script = `
      const envConfig = require('./src/config.env').default;
      const { ConfigService } = require('@lenne.tech/nest-server');
      new ConfigService(envConfig);
      new ConfigService(envConfig);
      process.exit(ConfigService.get('jwt.secret') === process.env.NSC__JWT__SECRET ? 0 : 1);
    `;

    // A process of its own, as at startup: the ConfigService exists once per process
    const { status, stderr, stdout } = spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', script], {
      cwd: join(__dirname, '..'),
      encoding: 'utf8',
      env: { ...process.env, ...values, NODE_ENV: 'production' },
    });

    expect(status).toBe(0);
    for (const value of Object.values(values)) {
      expect(stdout + stderr).not.toContain(value);
    }
  }, 30000);
});
