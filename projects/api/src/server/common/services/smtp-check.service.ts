import { ConfigService } from '@lenne.tech/nest-server';
import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { once } from 'events';
import { connect, Socket } from 'net';
import { createTransport } from 'nodemailer';

/** The mail servers the check signs in to unless `email.smtpCheck.hosts` names others */
const DEFAULT_HOSTS = 'smtp-relay.brevo.com';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** How long a finished connection may take to say goodbye before it is cut */
const CLOSE_GRACE_MS = 2000;
const LOCAL_ENVIRONMENTS = ['ci', 'e2e', 'local'];
const REPORTABLE_HOST = /^[a-z0-9](?:[a-z0-9.-]{0,98}[a-z0-9])?$/;
/** Log collectors drop lines with these words as noise of probes, so a line containing one would only look reported */
const FILTERED_WORDS = /health|ping|favicon/;
const REPORTABLE_CODE = /^[A-Z0-9_]{1,32}$/;

/**
 * Signs in to the configured mail server shortly after the start and then every 24 hours, without sending a mail.
 * Invitations are rare, so an expired SMTP access would otherwise only show when somebody waits for one, and some
 * providers disable an access nobody uses.
 *
 * Every check writes one line in a fixed format for monitoring:
 *
 * `mail-check v1 host=smtp-relay.brevo.com login=ok from=ok code=-`
 *
 * - `login`: `ok`, `fail`, or `skipped` for a server that is not in `email.smtpCheck.hosts` (it is not contacted)
 * - `from`: `missing` without address or name of the sender or without the address for the links in mails
 * - `code`: error code of a failed sign-in, else `-`
 *
 * Neither the account nor the text of an error is ever logged: a mail server may quote the user name in its answer.
 */
@Injectable()
export class SmtpCheckService implements OnApplicationBootstrap, OnModuleDestroy {
  /** Upper limit of one sign-in, from the name lookup to the answer */
  protected timeoutMs = 30_000;
  protected running?: Promise<void>;
  protected timer?: NodeJS.Timeout;
  protected readonly shutdown = new AbortController();

  constructor(protected readonly configService: ConfigService) {}

  onApplicationBootstrap(): void {
    try {
      if (this.isEnabled() && this.smtpAccess()) {
        // 10 to 70 seconds, so servers that restart together do not sign in at the same moment
        this.schedule(10_000 + Math.floor(Math.random() * 60_000));
      }
    } catch {
      // The check must never stop the start
    }
  }

  async onModuleDestroy(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.shutdown.abort();
    await this.running;
  }

  /** One check now; joins the one that is running. Never rejects. */
  check(): Promise<void> {
    this.running ??= this.runCheck().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  protected schedule(delayMs: number): void {
    this.timer = setTimeout(() => {
      this.schedule(CHECK_INTERVAL_MS);
      void this.check();
    }, delayMs);
    this.timer.unref();
  }

  protected processEnv(): NodeJS.ProcessEnv {
    return process.env;
  }

  /** `email.smtpCheck.enabled` decides. An empty variable arrives as 0 and counts as not set. */
  protected isEnabled(): boolean {
    const config = this.configService.getFastButReadOnly('email.smtpCheck');
    const enabled = typeof config === 'object' ? config?.enabled : config;
    if (typeof enabled === 'boolean') {
      return enabled;
    }
    const { JEST_WORKER_ID, NODE_ENV } = this.processEnv();
    return !JEST_WORKER_ID && !!NODE_ENV && !LOCAL_ENVIRONMENTS.includes(NODE_ENV.trim().toLowerCase());
  }

  /** The access mails are sent with, or `undefined` without one or with a host that cannot be written into the line */
  protected smtpAccess(): { host: string; options: Record<string, any> } | undefined {
    const smtp = this.configService.get('email.smtp');
    if (!smtp) {
      return undefined;
    }
    // nodemailer resolves a connection URL and the name of a service; this opens no connection
    const quiet = typeof smtp === 'object' ? { ...smtp, logger: false } : smtp;
    const { name, options } = createTransport(quiet).transporter as unknown as {
      name: string;
      options: Record<string, any>;
    };
    if ((name !== 'SMTP' && name !== 'SMTP (pool)') || typeof options.host !== 'string') {
      return undefined;
    }
    const host = normalizeHost(options.host);
    return REPORTABLE_HOST.test(host) && !FILTERED_WORDS.test(host) ? { host, options } : undefined;
  }

  protected isKnownHost(host: string): boolean {
    const hosts = this.configService.getFastButReadOnly('email.smtpCheck.hosts') || DEFAULT_HOSTS;
    const list: unknown[] = Array.isArray(hosts) ? hosts : String(hosts).split(',');
    return list.some((known) => normalizeHost(String(known)) === host);
  }

  /** Whether a mail would have a sender and its link an address to point to */
  protected hasSenderAndLink(): boolean {
    const isSet = (key: string) => {
      const value = this.configService.getFastButReadOnly(key);
      return typeof value === 'string' && !!value.trim();
    };
    return (
      isSet('email.defaultSender.email') &&
      isSet('email.defaultSender.name') &&
      /^\s*https?:\/\/[^/\s]/i.test(String(this.configService.getFastButReadOnly('email.passwordResetLink')))
    );
  }

  protected async runCheck(): Promise<void> {
    try {
      const access = this.shutdown.signal.aborted ? undefined : this.smtpAccess();
      if (!access) {
        return;
      }
      let login = 'skipped';
      let code = '-';
      if (this.isKnownHost(access.host)) {
        try {
          await this.signIn(access.options);
          login = 'ok';
        } catch (error) {
          login = 'fail';
          code = typeof error?.code === 'string' && REPORTABLE_CODE.test(error.code) ? error.code : '-';
        }
      }
      // A sign-in the shutdown cut off says nothing about the access
      if (!this.shutdown.signal.aborted) {
        const from = this.hasSenderAndLink() ? 'ok' : 'missing';
        // Not the Nest logger: the internal server in main.ts limits it to errors and warnings for the whole process
        console.info(`mail-check v1 host=${access.host} login=${login} from=${from} code=${code}`);
      }
    } catch {
      // Never the error itself: it may quote the configuration
    }
  }

  /** Signs in and leaves again. Rejects with an error code, at the latest after `timeoutMs` or at the shutdown. */
  protected async signIn(options: Record<string, any>): Promise<void> {
    // A connection of our own, so a server that never finishes can be cut off. It is handed over open: nodemailer 6
    // skips the encryption of `secure` on a socket it has to connect itself.
    const socket = connect({
      autoSelectFamilyAttemptTimeout: 2500,
      host: options.host.trim(),
      port: Number(options.port) || (options.secure ? 465 : 587),
    });
    socket.on('error', () => undefined);

    let deadline: NodeJS.Timeout;
    let giveUp: () => void;
    let signedIn = false;
    try {
      await Promise.race([
        this.verify(socket, options),
        new Promise<never>((_resolve, reject) => {
          giveUp = () => reject(codedError('ETIMEDOUT'));
          deadline = setTimeout(giveUp, this.timeoutMs);
          this.shutdown.signal.addEventListener('abort', giveUp, { once: true });
        }),
      ]);
      signedIn = true;
    } finally {
      clearTimeout(deadline);
      this.shutdown.signal.removeEventListener('abort', giveUp);
      if (signedIn) {
        // verify() has sent QUIT; let the server answer it
        const cut = setTimeout(() => socket.destroy(), CLOSE_GRACE_MS);
        cut.unref();
        socket.unref();
        socket.once('close', () => clearTimeout(cut));
      } else {
        // With an error: on a plain close nodemailer 6 leaves its greeting timer running
        socket.destroy(codedError('ESOCKET'));
      }
    }
  }

  protected async verify(socket: Socket, options: Record<string, any>): Promise<void> {
    try {
      await once(socket, 'connect');
    } catch (error) {
      throw codedError(error?.syscall === 'getaddrinfo' ? 'EDNS' : 'ESOCKET');
    }
    const stepTimeout = Math.min(10_000, this.timeoutMs);
    const transporter = createTransport({
      ...options,
      connection: socket,
      connectionTimeout: stepTimeout,
      // Protocol logging of nodemailer would write the account into the log
      debug: false,
      // Without it a server that offers no sign-in, or a configuration without an account, counts as signed in
      forceAuth: true,
      greetingTimeout: stepTimeout,
      // Encrypted or not at all, whatever the configuration says: this sign-in repeats every day on its own. A server
      // without STARTTLS fails before the credentials are sent; `secure` connections are encrypted from the start.
      ignoreTLS: false,
      logger: false,
      opportunisticTLS: false,
      pool: false,
      requireTLS: true,
      secured: undefined,
      service: undefined,
      socketTimeout: stepTimeout,
      transactionLog: false,
      url: undefined,
    } as Parameters<typeof createTransport>[0]);
    // An error event without a listener would end the process
    transporter.on('error', () => undefined);
    try {
      await transporter.verify();
    } catch (error) {
      // nodemailer 6 calls a missing account `NoAuth`
      throw error?.code === 'NoAuth' ? codedError('ENOAUTH') : error;
    }
  }
}

function codedError(code: string): Error {
  return Object.assign(new Error('SMTP check failed'), { code });
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '');
}
