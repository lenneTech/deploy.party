import { ConfigService, CoreAuthService, EmailService, RoleEnum, Roles, ServiceOptions } from '@lenne.tech/nest-server';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User } from '../user/user.model';
import { UserService } from '../user/user.service';
import { Auth } from './auth.model';
import { AuthSignInInput } from './inputs/auth-sign-in.input';
import { AuthSignUpInput } from './inputs/auth-sign-up.input';

@Injectable()
@Roles(RoleEnum.ADMIN)
export class AuthService extends CoreAuthService {
  constructor(
    protected override readonly configService: ConfigService,
    protected readonly emailService: EmailService,
    protected override readonly jwtService: JwtService,
    protected override readonly userService: UserService
  ) {
    super(userService, jwtService, configService);
  }

  /**
   * Resolve the user of an access token for connections outside the HTTP guards (terminal WebSocket).
   *
   * Checks the signature and the expiry like the JWT strategy of the HTTP routes, then validateUser checks that the
   * token belongs to a session that is still active (deviceId and tokenId). Returns null for every invalid token,
   * never throws.
   */
  async getUserFromAccessToken(authorization?: string): Promise<User | null> {
    const token = typeof authorization === 'string' ? authorization.replace(/^Bearer\s+/i, '').trim() : '';
    if (!token) {
      return null;
    }
    try {
      const secret = this.getSecretFromConfig(false);
      const payload = secret ? this.jwtService.verify(token, { secret }) : this.jwtService.verify(token);
      if (!payload?.id) {
        return null;
      }
      return (await this.validateUser(payload)) || null;
    } catch {
      return null;
    }
  }

  /**
   * Sign in for user
   */
  @Roles(RoleEnum.S_EVERYONE)
  override async signIn(input: AuthSignInInput, serviceOptions?: ServiceOptions): Promise<Auth> {
    return Auth.map(await super.signIn(input, serviceOptions));
  }

  /**
   * Register a new user Account
   */
  @Roles(RoleEnum.S_EVERYONE)
  override async signUp(input: AuthSignUpInput, serviceOptions?: ServiceOptions): Promise<Auth> {
    const result = await super.signUp(input, serviceOptions);
    const { user } = result;

    // Send email
    await this.emailService.sendMail(user.email, 'Welcome', {
      htmlTemplate: 'welcome',
      templateData: {
        name: user.username,
        link: this.configService.configFastButReadOnly.email.verificationLink + '/' + user.verificationToken,
      },
    });

    // Return mapped result
    return Auth.map(result);
  }
}
