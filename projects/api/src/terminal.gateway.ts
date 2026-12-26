import { RoleEnum } from '@lenne.tech/nest-server';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { randomUUID } from 'crypto';
import {Server, Socket} from 'socket.io';
import {DockerService} from "./server/common/services/docker.service";
import {AuthService} from "./server/modules/auth/auth.service";
import {User} from "./server/modules/user/user.model";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Docker = require('dockerode');

/** IDs of deploy.party containers are MongoDB ObjectIds; the docker label deploy.party.id carries the same value. */
const CONTAINER_ID = /^[a-f0-9]{24}$/i;

/**
 * Sends signal $2 to the shell started as `/bin/bash -s $1`. Runs inside the container, because Docker has no call to
 * signal an exec and reports only its PID on the host. Bash builtins only: the image may have neither ps nor pkill.
 * Session leaders only: subshells carry the same command line.
 */
const SIGNAL_SHELL = `
for dir in /proc/[0-9]*; do
  pid=\${dir#/proc/}
  { IFS= read -r -d '' && IFS= read -r -d '' option && IFS= read -r -d '' id; } 2>/dev/null <"$dir/cmdline" || continue
  [ "$option $id" = "-s $1" ] || continue
  read -r stat 2>/dev/null <"$dir/stat" || continue
  fields=(\${stat##*) })
  [ "\${fields[3]}" = "$pid" ] && kill -s "$2" "$pid"
done`;

/** Time a shell has to end after the hangup before it is killed */
const HANGUP_GRACE_MS = 2000;

/**
 * Web terminal: a shell in a container of this deploy.party instance, for admins only.
 *
 * Every connection must carry a valid access token: signature and expiry are checked like on the HTTP routes, and
 * the token must belong to a session that is still active. The check runs once per connection; startTerminal waits
 * for its result, because socket.io delivers messages the client sent right after connecting (the app emits
 * startTerminal immediately) while handleConnection may still be running.
 */
@WebSocketGateway(4800, { cors: { origin: '*' } })
export class TerminalGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;
  private docker = new Docker();

  constructor(private dockerService: DockerService, private authService: AuthService) {
  }

  async handleConnection(client: Socket) {
    const user = await this.authorize(client);
    if (!user) {
      client.disconnect(true);
      return;
    }
    console.debug(`Client connected: ${client.id} - ${user.id}`);
  }

  async handleDisconnect(client: Socket) {
    console.debug(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('startTerminal')
  async handleStartTerminal(client: Socket, payload: { containerId: string }) {
    const user = await this.authorize(client);
    if (!user) {
      client.emit('terminalError', 'Unauthorized');
      client.disconnect(true);
      return;
    }

    if (client.data.terminalStarted) {
      client.emit('terminalError', 'Terminal already started');
      return;
    }

    const containerId = payload?.containerId;
    if (typeof containerId !== 'string' || !CONTAINER_ID.test(containerId)) {
      client.emit('terminalError', 'Invalid container');
      return;
    }

    let endShell: (() => Promise<void>) | undefined;
    try {
      const dockerId = (await this.dockerService.getId(containerId))?.trim();
      if (!dockerId) {
        client.emit('terminalError', 'Container not found');
        return;
      }
      client.data.terminalStarted = true;
      const container = this.docker.getContainer(dockerId);

      // The ID makes this shell recognizable among the processes of the container. -s: interactive, read from the terminal
      const shellId = randomUUID();
      const execOptions = {
        AttachStdin: true,
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: ['/bin/bash', '-s', shellId],
        Env: ['TERM=xterm'],
      };

      const exec = await container.exec(execOptions);
      endShell = () => this.endShell(container, exec, shellId);
      const stream = await exec.start({ hijack: true, stdin: true });

      client.on('terminalInput', (data: string) => {
        stream.write(data);
      });

      client.on('disconnect', () => {
        stream.end();
        endShell();
      });

      stream.on('data', (chunk: Buffer) => {
        const data = chunk.toString('utf-8');

        const stripAnsi = (input) =>
          input.replace(
            /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g,
            ''
          );

        const cleanedData = stripAnsi(data);
        client.emit('terminalOutput', cleanedData);
      });

      stream.on('end', () => {
        client.emit('terminalClosed');
        client.disconnect();
      });

      stream.on('error', (error) => {
        client.emit('terminalError', error.message);
        endShell();
      });

      // Gone while the shell was starting: the disconnect event came before the handler above
      if (client.disconnected) {
        stream.end();
        await endShell();
        return;
      }

      client.emit('terminalStarted');
    } catch (error) {
      client.data.terminalStarted = false;
      client.emit('terminalError', error.message);
      await endShell?.();
    }
  }

  /**
   * Ends the shell of a terminal like a closed terminal window: hangup, and kill if it is still there afterwards.
   * Closing the stream is not enough, with a TTY Docker does not pass the end of the input on to the process.
   */
  private async endShell(container: any, exec: any, shellId: string): Promise<void> {
    try {
      for (const signal of ['HUP', 'KILL']) {
        if (!(await exec.inspect()).Running) {
          return;
        }
        const signalExec = await container.exec({ Cmd: ['/bin/bash', '-c', SIGNAL_SHELL, 'bash', shellId, signal] });
        // Read the empty answer, otherwise its connection stays open
        (await signalExec.start({ Detach: true })).resume();
        await new Promise((resolve) => setTimeout(resolve, HANGUP_GRACE_MS));
      }
    } catch (error) {
      // The container may be gone, and its processes with it
      console.debug(`Terminal shell not ended: ${error.message}`);
    }
  }

  /**
   * Checks the access token of the connection once and caches the promise on the socket, so handleConnection and an
   * early startTerminal share one check. Resolves to the user only for a valid token of an admin, otherwise null.
   */
  private authorize(client: Socket): Promise<User | null> {
    if (!client.data.authorization) {
      client.data.authorization = this.authService
        .getUserFromAccessToken(client.handshake?.headers?.authorization)
        .then((user) => (user?.roles?.includes(RoleEnum.ADMIN) ? user : null))
        .catch(() => null);
    }
    return client.data.authorization;
  }
}
