import type { CurrentUser, Project, Role } from '@migrax/contracts';

/** The caller's role in the project's organisation (the server enforces it; this only shapes the UI). */
export function roleIn(user: CurrentUser, project: Project): Role | undefined {
  return user.memberships.find((m) => m.organizationId === project.organizationId)?.role;
}

export const canRunScans = (role: Role | undefined) => role !== undefined && role !== 'viewer';
