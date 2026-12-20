import { RoleEnum } from '@lenne.tech/nest-server';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {Server, Socket} from 'socket.io';
import {DockerService} from "./server/common/services/docker.service";
import {AuthService} from "./server/modules/auth/auth.service";
import {User} from "./server/modules/user/user.model";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Docker = require('dockerode');

/** IDs of deploy.party containers are MongoDB ObjectIds; the docker label deploy.party.id carries the same value. */
const CONTAINER_ID = /^[a-f0-9]{24}$/i;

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

    try {
      const dockerId = (await this.dockerService.getId(containerId))?.trim();
      if (!dockerId) {
        client.emit('terminalError', 'Container not found');
        return;
      }
      client.data.terminalStarted = true;
      const container = this.docker.getContainer(dockerId);

      const execOptions = {
        AttachStdin: true,
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: ['/bin/bash'],
        Env: ['TERM=xterm'],
      };

      const exec = await container.exec(execOptions);
      const stream = await exec.start({ hijack: true, stdin: true });

      client.on('terminalInput', (data: string) => {
        stream.write(data);
      });

      client.on('disconnect', () => {
        stream.end();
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
      });

      client.emit('terminalStarted');
    } catch (error) {
      client.data.terminalStarted = false;
      client.emit('terminalError', error.message);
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
