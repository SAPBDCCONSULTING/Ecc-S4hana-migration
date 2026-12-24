import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type CurrentUser as CurrentUserDto, type LoginRequest, loginRequestSchema } from '@migrax/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiZodBody, ZodPipe } from '../../common/zod';
import { CurrentUser, Public } from './auth.decorators';
import { AuthService } from './auth.service';
import { SESSION_COOKIE, type SessionUser, SessionsService } from './sessions.service';

@ApiTags('auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with email and password; sets the session cookie' })
  @ApiZodBody(loginRequestSchema)
  async login(
    @Body(new ZodPipe(loginRequestSchema)) body: LoginRequest,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<CurrentUserDto> {
    const session = await this.auth.login(body, { ip: request.ip, userAgent: request.headers['user-agent'] });
    void reply.setCookie(SESSION_COOKIE, session.token, this.sessions.cookieOptions(session.expiresAt));
    return this.auth.currentUser(session.userId);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign out; revokes the session and clears the cookie' })
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await this.sessions.revoke(token);
    void reply.clearCookie(SESSION_COOKIE, this.sessions.cookieOptions());
  }

  @Get('me')
  @ApiOperation({ summary: 'The signed-in user and their organisation memberships' })
  me(@CurrentUser() user: SessionUser): Promise<CurrentUserDto> {
    return this.auth.currentUser(user.userId);
  }
}
