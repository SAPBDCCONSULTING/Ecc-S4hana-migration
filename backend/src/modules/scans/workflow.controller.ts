import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type Activity,
  type Assignee,
  type BulkResult,
  type BulkUpdate,
  bulkUpdateSchema,
  type Changes,
  type ChangesQuery,
  changesQuerySchema,
  type CommentInput,
  commentSchema,
  type UpdateWorkflow,
  updateWorkflowSchema,
  type Workflow,
} from '@migrax/contracts';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../../common/zod';
import { CurrentUser } from '../identity/auth.decorators';
import type { SessionUser } from '../identity/sessions.service';
import { FindingsService } from './findings.service';
import { WorkflowService } from './workflow.service';

@ApiTags('workflow')
@Controller({ version: '1' })
export class WorkflowController {
  constructor(
    private readonly workflow: WorkflowService,
    private readonly findings: FindingsService,
  ) {}

  @Patch('findings/:id/workflow')
  @ApiOperation({
    summary: 'Change the status or owner of a finding (role developer or higher)',
    description:
      'The decision applies to the finding in every scan of the project. Send expectedVersion to detect concurrent edits. 409 WORKFLOW_CHANGED, TRANSITION_NOT_ALLOWED or NO_WORKFLOW; 422 INVALID_ASSIGNEE.',
  })
  @ApiZodBody(updateWorkflowSchema)
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateWorkflowSchema)) body: UpdateWorkflow,
  ): Promise<Workflow> {
    return this.workflow.update(user.userId, id, body);
  }

  @Post('findings/:id/comments')
  @ApiOperation({ summary: 'Comment on a finding (role developer or higher)' })
  @ApiZodBody(commentSchema)
  comment(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(commentSchema)) body: CommentInput,
  ): Promise<Activity> {
    return this.workflow.comment(user.userId, id, body);
  }

  @Get('findings/:id/activity')
  @ApiOperation({ summary: 'Status changes, owner changes and comments of a finding, oldest first' })
  async activity(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ items: Activity[] }> {
    return { items: await this.workflow.activity(user.userId, id) };
  }

  @Post('scans/:id/findings/bulk')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Change the status or owner of many findings of a scan (role developer or higher)',
    description: 'At most 500 findings per call. Findings that cannot change are skipped with the reason.',
  })
  @ApiZodBody(bulkUpdateSchema)
  bulk(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(bulkUpdateSchema)) body: BulkUpdate,
  ): Promise<BulkResult> {
    return this.workflow.bulk(user.userId, id, body);
  }

  @Get('scans/:id/changes')
  @ApiOperation({ summary: 'New and resolved findings compared with the previous successful scan' })
  @ApiZodQuery(changesQuerySchema)
  changes(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(changesQuerySchema)) query: ChangesQuery,
  ): Promise<Changes> {
    return this.findings.changes(user.userId, id, query);
  }

  @Get('projects/:projectId/assignees')
  @ApiOperation({ summary: 'People who can own findings in the project (developers, leads and admins)' })
  async assignees(
    @CurrentUser() user: SessionUser,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
  ): Promise<{ items: Assignee[] }> {
    return { items: await this.workflow.assignees(user.userId, projectId) };
  }
}
