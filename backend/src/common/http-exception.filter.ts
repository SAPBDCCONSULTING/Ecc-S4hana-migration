import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiError } from '@migrax/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './errors';

/** Turns every thrown error into the single API error format. Internal details never reach the client. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const reply = http.getResponse<FastifyReply>();
    const request = http.getRequest<FastifyRequest>();
    const requestId = String(request.id);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ApiError['error'] = {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Try again, and contact support if it keeps happening.',
      requestId,
    };

    if (exception instanceof AppError) {
      status = exception.status;
      body = { code: exception.code, message: exception.message, details: exception.details, requestId };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      body = {
        code: status === HttpStatus.NOT_FOUND ? 'NOT_FOUND' : `HTTP_${status}`,
        message: status >= 500 ? body.message : exception.message,
        requestId,
      };
    }

    if (status >= 500) {
      this.logger.error({ err: exception, requestId }, 'Unhandled error');
    }
    void reply.status(status).send({ error: body });
  }
}
