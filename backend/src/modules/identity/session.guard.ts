import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { Errors } from '../../common/errors';
import { ENV, type Env } from '../../config/config.module';
import { IS_PUBLIC } from './auth.decorators';
import { SESSION_COOKIE, SessionsService } from './sessions.service';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Global guard:
 * 1. rejects state-changing requests whose Origin is not the web app (CSRF defence in addition to SameSite=Lax);
 * 2. requires a valid session unless the route is marked @Public().
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();

    if (UNSAFE_METHODS.has(request.method)) {
      const origin = request.headers.origin;
      if (origin && origin !== this.env.WEB_ORIGIN) throw Errors.forbidden();
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const token = request.cookies[SESSION_COOKIE];
    const user = token ? await this.sessions.resolve(token) : null;
    if (!user) throw Errors.unauthenticated();
    request.user = user;
    return true;
  }
}
