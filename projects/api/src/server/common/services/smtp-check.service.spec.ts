import { ConfigService } from '@lenne.tech/nest-server';
import { spawnSync } from 'child_process';
import { AddressInfo, createServer, Server, Socket } from 'net';
import { join } from 'path';
import { createSecureContext, TLSSocket } from 'tls';
import { SmtpCheckService } from './smtp-check.service';

const USER = 'mailer-account@example.test';
const PASS = 'correct-horse-battery-staple';
const DAY = 24 * 60 * 60 * 1000;
const OK = 'mail-check v1 host=127.0.0.1 login=ok from=ok code=-';

/** Encrypted without a certificate, so the test needs no private key */
const ANONYMOUS_TLS = { ciphers: 'AECDH-AES256-SHA:@SECLEVEL=0', maxVersion: 'TLSv1.2' as const };

/** Every sign-in goes to a server on 127.0.0.1 with a free port. No test contacts a real mail server. */
describe('SmtpCheckService', () => {
  const cleanups: (() => unknown)[] = [];
  let lines: string[];
  let stdout: jest.SpyInstance;

  beforeEach(() => {
    lines = [];
    for (const method of ['debug', 'error', 'info', 'log', 'warn'] as const) {
      jest
        .spyOn(console, method)
        .mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    }
    stdout = jest.spyOn(process.stdout, 'write');
  });

  afterEach(async () => {
    jest.useRealTimers();
    while (cleanups.length) {
      await cleanups.pop()();
    }
    jest.restoreAllMocks();
  });

  async function listen(onConnection: (socket: Socket) => void) {
    const sockets: Socket[] = [];
    const seen = { closed: 0, connections: 0 };
    const server: Server = createServer((socket) => {
      sockets.push(socket);
      seen.connections++;
      socket.on('error', () => undefined);
      socket.on('close', () => seen.closed++);
      onConnection(socket);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => {
      sockets.forEach((socket) => socket.destroy());
      return new Promise((resolve) => server.close(resolve));
    });
    return { port: (server.address() as AddressInfo).port, seen };
  }

  /** A small mail server. It keeps the commands it reads, apart by whether they arrived encrypted. */
  async function smtpServer(options: { auth?: boolean; implicitTls?: boolean; startTls?: boolean } = {}) {
    const { auth = true, implicitTls = false, startTls = true } = options;
    const encrypted: string[] = [];
    const plain: string[] = [];
    const secureContext = createSecureContext(ANONYMOUS_TLS);

    const talk = (stream: Socket, commands: string[], secure: boolean) => {
      stream.on('data', (chunk) => {
        const command = chunk.toString('latin1');
        commands.push(command);
        if (/^EHLO/i.test(command)) {
          const answer = ['mail.test', 'SIZE 1000'];
          if (!secure && startTls) {
            answer.push('STARTTLS');
          }
          if (auth) {
            answer.push('AUTH PLAIN');
          }
          stream.write(answer.map((line, i) => `250${i < answer.length - 1 ? '-' : ' '}${line}\r\n`).join(''));
        } else if (/^STARTTLS/i.test(command) && !secure && startTls) {
          stream.removeAllListeners('data');
          stream.write('220 go ahead\r\n');
          encrypt(stream);
        } else if (/^AUTH PLAIN/i.test(command)) {
          const [, user, pass] = Buffer.from(command.split(' ')[2], 'base64').toString().split('\0');
          stream.write(user === USER && pass === PASS ? '235 welcome\r\n' : `535 no ${user} with ${pass}\r\n`);
        } else if (/^QUIT/i.test(command)) {
          stream.end('221 bye\r\n');
        } else {
          stream.write('502 not implemented\r\n');
        }
      });
    };
    const encrypt = (socket: Socket) => {
      const secured = new TLSSocket(socket, { isServer: true, secureContext });
      secured.on('error', () => undefined);
      talk(secured, encrypted, true);
      return secured;
    };

    const server = await listen((socket) => {
      if (implicitTls) {
        encrypt(socket).write('220 mail.test ESMTP\r\n');
      } else {
        socket.write('220 mail.test ESMTP\r\n');
        talk(socket, plain, false);
      }
    });
    return { ...server, encrypted, plain };
  }

  function smtp(port: number, overrides: Record<string, unknown> = {}) {
    return {
      auth: { pass: PASS, user: USER },
      host: '127.0.0.1',
      port,
      secure: false,
      tls: { ...ANONYMOUS_TLS, rejectUnauthorized: false },
      ...overrides,
    };
  }

  /** `email` is laid over a complete configuration; the check knows 127.0.0.1 */
  function service(email: Record<string, unknown>): SmtpCheckService {
    const config = {
      email: {
        defaultSender: { email: 'noreply@example.test', name: 'Tests' },
        passwordResetLink: 'https://example.test/auth/password-set?token=',
        smtpCheck: { enabled: true, hosts: '127.0.0.1' },
        ...email,
      },
    };
    const get = (key: string) => key.split('.').reduce((value, part) => value?.[part], config as any);
    const check = new SmtpCheckService({ get, getFastButReadOnly: get } as unknown as ConfigService);
    cleanups.push(() => check.onModuleDestroy());
    return check;
  }

  function secretsIn(text: string): string[] {
    const secrets = [USER, PASS, 'wrong-secret'];
    const encoded = [...secrets, `\0${USER}\0${PASS}`].map((secret) => Buffer.from(secret).toString('base64'));
    return [...secrets, ...encoded.map((secret) => secret.replace(/=+$/, ''))].filter((secret) =>
      text.includes(secret),
    );
  }

  describe('sign-in', () => {
    it.each([
      ['STARTTLS', {}, {}],
      ['TLS from the start', { implicitTls: true }, { secure: true }],
    ])('signs in over %s, sends no mail and closes the connection', async (_what, options, overrides) => {
      const { encrypted, plain, port, seen } = await smtpServer(options);

      await service({ smtp: smtp(port, overrides) }).check();

      expect(lines).toEqual([OK]);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen).toEqual({ closed: 1, connections: 1 });
      expect(encrypted.map((command) => command.slice(0, 4))).toEqual(['EHLO', 'AUTH', 'QUIT']);
      expect(secretsIn(plain.join(''))).toEqual([]);
    });

    it('takes a connection URL, a pool and logging switched on without logging anything else', async () => {
      const { port } = await smtpServer();
      await service({ smtp: smtp(port, { debug: true, logger: true, pool: true, transactionLog: true }) }).check();
      expect(lines).toEqual([OK]);

      await service({ smtp: `smtp://${encodeURIComponent(USER)}:${PASS}@127.0.0.1:${port}` }).check();
      // The anonymous test server has no certificate, so the URL without TLS options is refused
      expect(lines[1]).toBe('mail-check v1 host=127.0.0.1 login=fail from=ok code=ESOCKET');
      expect(secretsIn(lines.join('') + stdout.mock.calls.join(''))).toEqual([]);
    });

    it('reports a refused sign-in without the credentials the server quotes', async () => {
      const { encrypted, port } = await smtpServer();
      await service({ smtp: smtp(port, { auth: { pass: 'wrong-secret', user: USER } }) }).check();
      expect(encrypted.join('')).toContain('AUTH PLAIN');
      expect(lines).toEqual(['mail-check v1 host=127.0.0.1 login=fail from=ok code=EAUTH']);
      expect(secretsIn(stdout.mock.calls.join(''))).toEqual([]);
    });

    it.each([
      ['no account', { auth: undefined }, 'ENOAUTH'],
      ['an empty password', { auth: { pass: 0, user: USER } }, 'EAUTH'],
    ])('does not count a connection with %s as a sign-in', async (_what, overrides, code) => {
      const { port } = await smtpServer();
      await service({ smtp: smtp(port, overrides) }).check();
      expect(lines).toEqual([`mail-check v1 host=127.0.0.1 login=fail from=ok code=${code}`]);
    });

    it.each([
      ['without AUTH', false, {}],
      ['with AUTH', true, {}],
      ['with AUTH, unencrypted by configuration', true, { ignoreTLS: true, requireTLS: false }],
      ['with AUTH, encryption optional', true, { opportunisticTLS: true }],
      ['with AUTH, claimed to be secured', true, { secure: true, secured: true }],
    ])('sends no credentials to a server without encryption, %s', async (_what, auth, overrides) => {
      const { encrypted, plain, port } = await smtpServer({ auth, startTls: false });
      await service({ smtp: smtp(port, overrides) }).check();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^mail-check v1 host=127\.0\.0\.1 login=fail from=ok code=(ETLS|ESOCKET)$/);
      expect(encrypted).toEqual([]);
      expect(plain.join('')).not.toMatch(/^AUTH/im);
      expect(secretsIn(plain.join(''))).toEqual([]);
    });

    it('reports a server nobody listens on', async () => {
      const { port } = await listen(() => undefined);
      await cleanups.pop()();
      await service({ smtp: smtp(port) }).check();
      expect(lines).toEqual(['mail-check v1 host=127.0.0.1 login=fail from=ok code=ESOCKET']);
    });

    it.each([
      ['says nothing', () => undefined],
      [
        'keeps the connection busy',
        (socket: Socket) => {
          const drip = setInterval(() => socket.write('220-wait\r\n'), 50);
          socket.on('close', () => clearInterval(drip));
        },
      ],
    ])('gives up on a server that %s and closes the connection', async (_what, onConnection) => {
      const { port, seen } = await listen(onConnection);
      const check = service({ smtp: smtp(port) });
      (check as any).timeoutMs = 300;
      await check.check();
      expect(lines).toEqual(['mail-check v1 host=127.0.0.1 login=fail from=ok code=ETIMEDOUT']);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen).toEqual({ closed: 1, connections: 1 });
    });

    it('never runs twice at the same time', async () => {
      const { port, seen } = await smtpServer();
      const check = service({ smtp: smtp(port) });
      await Promise.all([check.check(), check.check()]);
      expect(seen.connections).toBe(1);
      expect(lines).toEqual([OK]);
    });
  });

  describe('the line', () => {
    it.each([
      ['EAUTH', 'EAUTH'],
      ['A'.repeat(32), 'A'.repeat(32)],
      ['A'.repeat(33), '-'],
      ['eauth', '-'],
      ['EAUTH user@example.test', '-'],
      [535, '-'],
      [undefined, '-'],
    ])('writes the error code %p as %p', async (code, expected) => {
      const check = service({ smtp: smtp(1) });
      jest.spyOn(check as any, 'signIn').mockRejectedValue(Object.assign(new Error(PASS), { code }));
      await check.check();
      expect(lines).toEqual([`mail-check v1 host=127.0.0.1 login=fail from=ok code=${expected}`]);
    });

    it('contacts only known servers, by default the one of Brevo', async () => {
      const { port, seen } = await smtpServer();
      await service({ smtp: smtp(port), smtpCheck: undefined }).check();
      expect(seen.connections).toBe(0);
      expect(lines).toEqual(['mail-check v1 host=127.0.0.1 login=skipped from=ok code=-']);

      const signIn = jest.fn().mockResolvedValue(undefined);
      for (const host of [' SMTP-Relay.Brevo.com. ', 'evil.smtp-relay.brevo.com', 'smtp-relay.brevo.com.evil.test']) {
        const check = service({ smtp: { host }, smtpCheck: undefined });
        jest.spyOn(check as any, 'signIn').mockImplementation(signIn);
        await check.check();
      }
      expect(signIn).toHaveBeenCalledTimes(1);
      expect(lines[1]).toBe('mail-check v1 host=smtp-relay.brevo.com login=ok from=ok code=-');
    });

    it('takes several servers from the environment', async () => {
      const { port } = await smtpServer();
      await service({ smtp: smtp(port), smtpCheck: { hosts: 'smtp.example.test, 127.0.0.1' } }).check();
      expect(lines).toEqual([OK]);
    });

    it.each([
      // An empty variable of the .env arrives as 0
      ['an empty host', { host: 0 }],
      ['no configuration', undefined],
      ['another transport', { host: 'smtp.example.test', jsonTransport: true }],
      ['a host with a space', { host: 'smtp example.test' }],
      ['a host with credentials', { host: 'user:secret@smtp.example.test' }],
      ['a host over 100 characters', { host: `${'a'.repeat(97)}.com` }],
      ['a host with a word log collectors filter by', { host: 'mail.shipping.example.test' }],
    ])('writes nothing for %s', async (_what, config) => {
      await service({ smtp: config }).check();
      expect(lines).toEqual([]);
    });

    it.each([
      ['no sender address', { defaultSender: { email: 0, name: 'Tests' } }],
      ['no sender name', { defaultSender: { email: 'noreply@example.test', name: 0 } }],
      ['no link address', { passwordResetLink: undefined }],
      ['a link without a host', { passwordResetLink: 'https:///auth/password-set?token=' }],
    ])('says from=missing with %s', async (_what, email) => {
      await service({ smtp: { host: 'smtp.example.test' }, ...email }).check();
      expect(lines).toEqual(['mail-check v1 host=smtp.example.test login=skipped from=missing code=-']);
    });

    it('reads the configuration again for every check', async () => {
      const email = { smtp: { host: 'one.example.test' } };
      const check = service(email);
      await check.check();
      (check as any).configService = (service({ smtp: { host: 'two.example.test' } }) as any).configService;
      await check.check();
      expect(lines.map((line) => line.split(' ')[2])).toEqual(['host=one.example.test', 'host=two.example.test']);
    });

    it('reaches the standard output unchanged although the internal server limits the Nest logger', () => {
      // A process of its own: Jest replaces the console
      const script = `
        const { Logger } = require('@nestjs/common');
        const { SmtpCheckService } = require('./src/server/common/services/smtp-check.service');
        Logger.overrideLogger(['error', 'warn']);
        const config = { 'email.smtp': { host: 'smtp.example.test' } };
        const get = (key) => config[key];
        new SmtpCheckService({ get, getFastButReadOnly: get }).check();
      `;
      const result = spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', script], {
        cwd: join(__dirname, '../../../..'),
        encoding: 'utf8',
      });
      expect(result.stdout).toBe('mail-check v1 host=smtp.example.test login=skipped from=missing code=-\n');
    }, 30000);
  });

  describe('schedule', () => {
    const access = { host: 'smtp.example.test' };

    /** Whether the start of the application schedules a check */
    function scheduled(smtpCheck: unknown, env: NodeJS.ProcessEnv, config: unknown = access): boolean {
      const check = service({ smtp: config, smtpCheck });
      jest.spyOn(check as any, 'processEnv').mockReturnValue(env);
      check.onApplicationBootstrap();
      return (check as any).timer !== undefined;
    }

    it('is on by default on a server', () => {
      expect(scheduled(undefined, { NODE_ENV: 'production' })).toBe(true);
      expect(scheduled({ enabled: 0 }, { NODE_ENV: 'production' })).toBe(true);
    });

    it.each([
      {},
      { NODE_ENV: 'local' },
      { NODE_ENV: 'ci' },
      { NODE_ENV: 'e2e' },
      { JEST_WORKER_ID: '1', NODE_ENV: 'production' },
    ])('is off by default with %p, unless switched on', (env: NodeJS.ProcessEnv) => {
      expect(scheduled(undefined, env)).toBe(false);
      expect(scheduled({ hosts: 'smtp.example.test' }, env)).toBe(false);
      expect(scheduled({ enabled: true }, env)).toBe(true);
    });

    it('is switched off by the configuration and without a mail server', () => {
      expect(scheduled(false, { NODE_ENV: 'production' })).toBe(false);
      expect(scheduled({ enabled: false }, { NODE_ENV: 'production' })).toBe(false);
      expect(scheduled(undefined, { NODE_ENV: 'production' }, { host: 0 })).toBe(false);
    });

    it('checks 10 to 70 seconds after the start and then every 24 hours, without keeping the process alive', () => {
      jest.useFakeTimers();
      jest.spyOn(Math, 'random').mockReturnValue(0.999999);
      const check = service({ smtp: access });
      const run = jest.spyOn(check, 'check').mockResolvedValue(undefined);
      check.onApplicationBootstrap();
      expect((check as any).timer.hasRef()).toBe(false);
      jest.advanceTimersByTime(10_000 - 1);
      expect(run).not.toHaveBeenCalled();
      jest.advanceTimersByTime(60_000);
      expect(run).toHaveBeenCalledTimes(1);
      expect((check as any).timer.hasRef()).toBe(false);
      jest.advanceTimersByTime(DAY - 1);
      expect(run).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(1);
      expect(run).toHaveBeenCalledTimes(2);
    });

    it('never throws', async () => {
      const check = service({ smtp: access });
      jest.spyOn(check as any, 'smtpAccess').mockImplementation(() => {
        throw new Error(PASS);
      });
      expect(() => check.onApplicationBootstrap()).not.toThrow();
      await expect(check.check()).resolves.toBeUndefined();
      expect(lines).toEqual([]);
    });

    it('ends the timer and a running check at the shutdown, without a line', async () => {
      const { port, seen } = await listen(() => undefined);
      const check = service({ smtp: smtp(port) });
      check.onApplicationBootstrap();
      const running = check.check();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen.connections).toBe(1);

      await check.onModuleDestroy();
      await running;
      expect((check as any).timer).toBeUndefined();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen.closed).toBe(1);

      await check.check();
      expect(seen.connections).toBe(1);
      expect(lines).toEqual([]);
    });
  });
});
