import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Errors } from '../../common/errors';
import type { SessionUser } from './sessions.service';

export const IS_PUBLIC = 'isPublic';
/** Marks a route as reachable without a session. Everything else requires one (deny by default). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

/** Injects the signed-in user. Only usable on routes protected by the session guard. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): SessionUser => {
  const user = ctx.switchToHttp().getRequest<FastifyRequest>().user;
  if (!user) throw Errors.unauthenticated();
  return user;
});
