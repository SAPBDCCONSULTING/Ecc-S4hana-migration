import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CreateProject,
  createProjectSchema,
  type ListProjectsQuery,
  listProjectsQuerySchema,
  type Project,
  type ProjectMember,
  type UpdateProject,
  updateProjectSchema,
} from '@migrax/contracts';
import type { FastifyReply } from 'fastify';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../../common/zod';
import { CurrentUser } from '../identity/auth.decorators';
import type { SessionUser } from '../identity/sessions.service';
import { ProjectsService } from './projects.service';

@ApiTags('projects')
@Controller({ path: 'projects', version: '1' })
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @ApiOperation({ summary: 'List projects visible to the signed-in user' })
  @ApiZodQuery(listProjectsQuerySchema)
  list(
    @CurrentUser() user: SessionUser,
    @Query(new ZodPipe(listProjectsQuerySchema)) query: ListProjectsQuery,
  ) {
    return this.projects.list(user.userId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one project' })
  get(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<Project> {
    return this.projects.get(user.userId, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a project (role lead or admin)' })
  @ApiZodBody(createProjectSchema)
  async create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(createProjectSchema)) body: CreateProject,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Project> {
    const project = await this.projects.create(user.userId, body);
    void reply.status(201).header('Location', `/api/v1/projects/${project.id}`);
    return project;
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change name, description, target release or default scope (role lead or admin)' })
  @ApiZodBody(updateProjectSchema)
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateProjectSchema)) body: UpdateProject,
  ): Promise<Project> {
    return this.projects.update(user.userId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete the project with its scans, findings, decisions and files (role admin)',
    description:
      'Refused with 409 PROJECT_BUSY while a scan is queued or running or an upload is being checked.',
  })
  remove(@CurrentUser() user: SessionUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.projects.remove(user.userId, id);
  }

  @Get(':id/members')
  @ApiOperation({ summary: 'People who can open the project: active members of its organisation' })
  async members(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ items: ProjectMember[] }> {
    return { items: await this.projects.members(user.userId, id) };
  }
}
