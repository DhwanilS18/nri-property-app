import type { UserRole } from './types';

export type AppName = 'owner' | 'tenant' | 'field' | 'office';

/** Which roles may sign in to each app. Admins can use the office app. */
export const APP_ROLES: Record<AppName, readonly UserRole[]> = {
  owner: ['owner'],
  tenant: ['tenant'],
  field: ['field'],
  office: ['office', 'admin'],
};

export function canUseApp(app: AppName, role: UserRole | null | undefined): boolean {
  return role != null && APP_ROLES[app].includes(role);
}
