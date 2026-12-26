import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type Finding,
  type FindingFacets,
  type Impact,
  type ImpactQuery,
  impactQuerySchema,
  type ListFindingsQuery,
  listFindingsQuerySchema,
  type ListObjectsQuery,
  listObjectsQuerySchema,
  type ListScansQuery,
  listScansQuerySchema,
  type Scan,
  type ScanObjectDetail,
  type StartScan,
  startScanSchema,
  type StatusCounts,
  type Upload,
  type UploadLimits,
} from '@migrax/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../../common/zod';
import { CurrentUser } from '../identity/auth.decorators';
import type { SessionUser } from '../identity/sessions.service';
import { FindingsService } from './findings.service';
import { ScansService } from './scans.service';
import { UploadsService } from './uploads.service';

const facetsQuerySchema = z.object({
  includeInfo: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

@ApiTags('scans')
@Controller({ version: '1' })
export class ScansController {
  constructor(
    private readonly scans: ScansService,
    private readonly uploads: UploadsService,
    private readonly findings: FindingsService,
  ) {}

  @Get('system/upload-limits')
  @ApiOperation({ summary: 'Upload size limits enforced by the server' })
  limits(): UploadLimits {
    return this.uploads.limits();
  }

  @Post('projects/:projectId/uploads')
  @ApiOperation({
    summary: 'Upload an export for inspection (role developer or higher)',
    description:
      'multipart/form-data with file field "export" (abapGit offline ZIP) and optional file field "extract" (extract.json). Returns 202; poll the upload until its status is "ready", then start a scan with a scope.',
  })
  @ApiConsumes('multipart/form-data')
  async upload(
    @CurrentUser() user: SessionUser,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Upload> {
    const upload = await this.uploads.create(user.userId, projectId, request);
    void reply.status(202).header('Location', `/api/v1/uploads/${upload.id}`);
    return upload;
  }

  @Get('uploads/:id')
  @ApiOperation({ summary: 'An upload with its inspection: pre-checks, packages and object types' })
  getUpload(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<Upload> {
    return this.uploads.get(user.userId, id);
  }

  @Post('projects/:projectId/scans')
  @ApiOperation({
    summary: 'Start a scan of an inspected upload with a scope (role developer or higher)',
    description:
      'Returns 202 with the queued scan. 409 SCAN_ALREADY_ACTIVE, UPLOAD_NOT_READY or PRECHECKS_NOT_ACKNOWLEDGED; 422 SCOPE_EMPTY.',
  })
  @ApiZodBody(startScanSchema)
  async create(
    @CurrentUser() user: SessionUser,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Body(new ZodPipe(startScanSchema)) body: StartScan,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Scan> {
    const scan = await this.scans.start(user.userId, projectId, body);
    void reply.status(202).header('Location', `/api/v1/scans/${scan.id}`);
    return scan;
  }

  @Get('projects/:projectId/scans')
  @ApiOperation({ summary: 'List scans of a project, newest first' })
  @ApiZodQuery(listScansQuerySchema)
  list(
    @CurrentUser() user: SessionUser,
    @Param('projectId', new ParseUUIDPipe()) projectId: string,
    @Query(new ZodPipe(listScansQuerySchema)) query: ListScansQuery,
  ) {
    return this.scans.list(user.userId, projectId, query);
  }

  @Get('scans/:id')
  @ApiOperation({ summary: 'Scan status, progress and summary' })
  get(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<Scan> {
    return this.scans.get(user.userId, id);
  }

  @Post('scans/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a queued or running scan (role developer or higher)' })
  cancel(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<Scan> {
    return this.scans.cancel(user.userId, id);
  }

  @Get('scans/:id/findings')
  @ApiOperation({ summary: 'Findings of a scan: filters, sort and keyset pagination' })
  @ApiZodQuery(listFindingsQuerySchema)
  listFindings(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(listFindingsQuerySchema)) query: ListFindingsQuery,
  ) {
    return this.findings.list(user.userId, id, query);
  }

  @Get('scans/:id/findings/facets')
  @ApiOperation({ summary: 'Finding counts per filter value' })
  @ApiZodQuery(facetsQuerySchema)
  facets(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(facetsQuerySchema)) query: z.output<typeof facetsQuerySchema>,
  ): Promise<FindingFacets> {
    return this.findings.facets(user.userId, id, query.includeInfo);
  }

  @Get('scans/:id/status-counts')
  @ApiOperation({ summary: 'How many findings of the scan are in each workflow status' })
  statusCounts(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<StatusCounts> {
    return this.findings.statusCounts(user.userId, id);
  }

  @Get('scans/:id/impact')
  @ApiOperation({ summary: 'Impact map of one rule: affected objects and everything that depends on them' })
  @ApiZodQuery(impactQuerySchema)
  impact(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(impactQuerySchema)) query: ImpactQuery,
  ): Promise<Impact> {
    return this.findings.impact(user.userId, id, query.ruleId);
  }

  @Get('findings/:id')
  @ApiOperation({ summary: 'One finding with occurrences, fix and source' })
  finding(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<Finding> {
    return this.findings.get(user.userId, id);
  }

  @Get('scans/:id/objects')
  @ApiOperation({ summary: 'Custom objects found in a scan' })
  @ApiZodQuery(listObjectsQuerySchema)
  objects(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(listObjectsQuerySchema)) query: ListObjectsQuery,
  ) {
    return this.findings.listObjects(user.userId, id, query);
  }

  @Get('scan-objects/:id')
  @ApiOperation({ summary: 'One object with fields, dependencies and findings' })
  object(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ScanObjectDetail> {
    return this.findings.getObject(user.userId, id);
  }
}
