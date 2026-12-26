import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type AiResult,
  type AiUsage,
  type FindingAi,
  type RequestAi,
  requestAiSchema,
} from '@migrax/contracts';
import type { FastifyReply } from 'fastify';
import { ApiZodBody, ZodPipe } from '../../common/zod';
import { CurrentUser } from '../identity/auth.decorators';
import type { SessionUser } from '../identity/sessions.service';
import { AiService } from './ai.service';

@ApiTags('ai')
@Controller({ version: '1' })
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('findings/:id/ai')
  @ApiOperation({
    summary: 'AI explanation and fix suggestion of a finding, if any (any member)',
    description: 'Poll while a result is queued or running. `available` is false when AI is not set up.',
  })
  forFinding(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<FindingAi> {
    return this.ai.forFinding(user.userId, id);
  }

  @Post('findings/:id/ai')
  @ApiOperation({
    summary: 'Ask AI to explain a finding or suggest a fix (role developer or higher)',
    description:
      '202 with a queued result; 200 with an answer already known for the same rule and code (nothing is sent). ' +
      'Sends the object source code to the AI provider. 409 AI_NOT_CONFIGURED, AI_DISABLED or AI_NO_SOURCE; ' +
      '429 AI_RATE_LIMITED or AI_BUDGET_EXCEEDED.',
  })
  @ApiZodBody(requestAiSchema)
  async request(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(requestAiSchema)) body: RequestAi,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AiResult> {
    const { result } = await this.ai.request(user.userId, id, body.kind);
    void reply.status(result.status === 'queued' || result.status === 'running' ? 202 : 200);
    return result;
  }

  @Get('projects/:id/ai/usage')
  @ApiOperation({ summary: 'AI spend this month and the limits (any member)' })
  usage(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<AiUsage> {
    return this.ai.usage(user.userId, id);
  }
}
