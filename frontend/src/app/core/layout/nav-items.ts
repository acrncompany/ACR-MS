export interface NavItem {
  label: string;
  /** Material Symbols (Rounded) ligature name. */
  icon: string;
  route: string;
  /** Sidebar item stays active for every page under this path (defaults to `route`). */
  activePrefix?: string;
  /** Permission(s) needed to see the item ("module.action"); any one is enough. Omitted = everyone. */
  permission?: string | string[];
  /** Sidebar group heading; groups appear in order of first use. */
  section: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    icon: 'dashboard',
    route: '/dashboard',
    permission: 'dashboard.view',
    section: 'Overview',
  },
  {
    label: 'Work Sheets',
    icon: 'assignment',
    route: '/worksheets/list',
    activePrefix: '/worksheets',
    permission: 'worksheet.view',
    section: 'Work Sheets',
  },
  {
    label: 'People',
    icon: 'groups',
    route: '/hr/people',
    activePrefix: '/hr',
    permission: 'hr.view',
    section: 'HR',
  },
  // Attendance ('/hr/attendance') and Leave requests ('/hr/leave') are hidden from the sidebar
  // for now; their routes and pages still exist and the links return here when they are set up.
  {
    label: 'Masters',
    icon: 'database',
    route: '/masters',
    permission: 'clients.view',
    section: 'Masters',
  },
  {
    label: 'Admin',
    icon: 'manage_accounts',
    route: '/admin',
    permission: ['organization.view', 'users.view', 'roles.view'],
    section: 'Administration',
  },
  {
    label: 'Settings',
    icon: 'settings',
    route: '/settings',
    permission: 'settings.view',
    section: 'Administration',
  },
];

/** Whether an item is visible to someone with these permissions (UX only). */
export function canSeeNavItem(item: NavItem, can: (permission: string) => boolean): boolean {
  if (!item.permission) return true;
  return [item.permission].flat().some((p) => can(p));
}
