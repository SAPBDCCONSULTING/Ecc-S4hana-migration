import { Controller, Get, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { type ExportFindingsQuery, exportFindingsQuerySchema } from '@migrax/contracts';
import type { FastifyReply } from 'fastify';
import { ApiZodQuery, ZodPipe } from '../../common/zod';
import { CurrentUser } from '../identity/auth.decorators';
import type { SessionUser } from '../identity/sessions.service';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@Controller({ version: '1' })
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('scans/:id/report')
  @ApiOperation({
    summary: 'Download the findings of a finished scan as CSV or Excel',
    description:
      'Takes the same filters as the findings list. Excel adds Summary and Pre-checks sheets. 409 SCAN_NOT_FINISHED.',
  })
  @ApiProduces('text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiZodQuery(exportFindingsQuerySchema)
  async report(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new ZodPipe(exportFindingsQuerySchema)) query: ExportFindingsQuery,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.reports.findingsReport(user.userId, id, query);
    await reply
      .header('Content-Type', file.contentType)
      .header('Content-Disposition', `attachment; filename="${file.fileName}"`)
      .header('Cache-Control', 'no-store')
      .send(file.stream);
  }
}
