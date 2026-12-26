import { EventEmitter } from 'events';
import { randomBytes } from 'crypto';
import { RoleEnum } from '@lenne.tech/nest-server';
import { execa } from 'execa';
import { TerminalGateway } from '../src/terminal.gateway';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Exec = require('dockerode/lib/exec');

/**
 * Closing the web terminal left its shell running in the container until the container restarted: with a TTY, Docker
 * does not pass the end of the input on to the process.
 *
 * Runs against the real Docker with a throwaway container. mongo:7 brings a bash and is already there on CI.
 */
describe('Terminal gateway ends the shell with the connection (e2e)', () => {
  const containerId = '0123456789abcdef01234567';
  const name = `deploy-party-terminal-test-${randomBytes(4).toString('hex')}`;
  let gateway: TerminalGateway;

  class Client extends EventEmitter {
    id = 'terminal-test';
    data: any = {};
    disconnected = false;
    handshake = { headers: { authorization: 'Bearer test' } };
    output = '';
    sent: string[] = [];

    /** The gateway sends with emit, the events of the browser come in through receive. */
    override emit(event: string, data?: any) {
      this.sent.push(event);
      if (event === 'terminalOutput') {
        this.output += data;
      }
      return true;
    }

    receive(event: string, data?: any) {
      return super.emit(event, data);
    }

    disconnect() {
      if (!this.disconnected) {
        this.disconnected = true;
        this.receive('disconnect');
      }
    }
  }

  /** Command lines of all processes in the container, without the sleep that keeps it running. */
  async function processes(): Promise<string[]> {
    const { stdout } = await execa('docker', ['top', name, '-eo', 'pid,args']);
    return stdout
      .split('\n')
      .slice(1)
      .map((line) => line.trim().replace(/^\d+\s+/, ''))
      .filter((args) => args !== 'sleep infinity');
  }

  async function waitFor(check: () => Promise<boolean> | boolean, what: string) {
    for (let i = 0; i < 60; i++) {
      if (await check()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timeout: ${what}. Processes: ${JSON.stringify(await processes())}`);
  }

  async function openTerminal(): Promise<Client> {
    const client = new Client();
    await gateway.handleStartTerminal(client as any, { containerId });
    expect(client.sent).toContain('terminalStarted');
    await type(client, 'echo ready-$((40+2))', 'ready-42');
    return client;
  }

  async function type(client: Client, command: string, expected: string) {
    client.receive('terminalInput', `${command}\n`);
    await waitFor(() => client.output.includes(expected), `output ${expected}`);
  }

  const noProcessLeft = () => waitFor(async () => !(await processes()).length, 'no process left');

  beforeAll(async () => {
    await execa('docker', ['run', '-d', '--rm', '--name', name, '--entrypoint', 'sleep', 'mongo:7', 'infinity']);
    const dockerService: any = { getId: async () => name };
    const authService: any = { getUserFromAccessToken: async () => ({ id: 'admin', roles: [RoleEnum.ADMIN] }) };
    gateway = new TerminalGateway(dockerService, authService);
  }, 180000);

  afterEach(async () => {
    jest.restoreAllMocks();
    // Whatever a failed test left behind must not fail the next one
    await execa('docker', ['restart', '-t', '0', name]);
  });

  afterAll(async () => {
    await execa('docker', ['rm', '-f', name], { reject: false });
  });

  it('ends an idle shell when the client disconnects', async () => {
    const client = await openTerminal();
    client.disconnect();
    await noProcessLeft();
  });

  it('ends a shell with a program in the foreground, and the program', async () => {
    const client = await openTerminal();
    client.receive('terminalInput', 'sleep 1234\n');
    await waitFor(async () => (await processes()).includes('sleep 1234'), 'sleep 1234 runs');
    client.disconnect();
    await noProcessLeft();
  });

  it('ends a shell that ignores the hangup', async () => {
    const client = await openTerminal();
    await type(client, `trap '' HUP; echo ignoring-$((40+2))`, 'ignoring-42');
    client.disconnect();
    await noProcessLeft();
  });

  it('ends the shell when the client disconnects while it starts', async () => {
    const client = new Client();
    const start = Exec.prototype.start;
    jest.spyOn(Exec.prototype, 'start').mockImplementationOnce(async function (this: any, options: any) {
      const stream = await start.call(this, options);
      client.disconnect();
      return stream;
    });
    await gateway.handleStartTerminal(client as any, { containerId });
    expect(client.sent).not.toContain('terminalStarted');
    await noProcessLeft();
  });

  it('ends the shell when the connection to it fails', async () => {
    const client = new Client();
    const start = Exec.prototype.start;
    let stream: any;
    jest.spyOn(Exec.prototype, 'start').mockImplementationOnce(async function (this: any, options: any) {
      stream = await start.call(this, options);
      return stream;
    });
    await gateway.handleStartTerminal(client as any, { containerId });
    await waitFor(async () => (await processes()).length === 1, 'shell runs');
    stream.destroy(new Error('connection lost'));
    await noProcessLeft();
    expect(client.sent).toContain('terminalError');
  });

  it('leaves another terminal and detached programs in the same container alone', async () => {
    const other = await openTerminal();
    const client = await openTerminal();
    await type(client, 'setsid sleep 4321 & sleep 0.5; echo detached-$((40+2))', 'detached-42');
    client.disconnect();
    await waitFor(async () => (await processes()).length === 2, 'only the other shell and the detached program left');
    // Longer than the grace period before the kill
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(await processes()).toContain('sleep 4321');
    await type(other, 'echo still-$((40+2))', 'still-42');
    other.disconnect();
    await waitFor(async () => (await processes()).length === 1, 'only the detached program left');
  });

  it('leaves no connection to Docker open', async () => {
    const start = Exec.prototype.start;
    const streams: any[] = [];
    jest.spyOn(Exec.prototype, 'start').mockImplementation(async function (this: any, options: any) {
      const stream = await start.call(this, options);
      streams.push(stream);
      return stream;
    });
    const client = await openTerminal();
    client.disconnect();
    await noProcessLeft();
    // The shell and the signal to it
    await waitFor(() => streams.length === 2 && streams.every((stream) => stream.destroyed), 'connections closed');
  });

  it('still closes the terminal when the user leaves the shell', async () => {
    const client = await openTerminal();
    client.receive('terminalInput', 'exit\n');
    await waitFor(() => client.disconnected, 'client disconnected');
    expect(client.sent).toContain('terminalClosed');
    await noProcessLeft();
  });
});
