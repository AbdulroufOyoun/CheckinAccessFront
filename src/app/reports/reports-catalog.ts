import { AuthService } from '../services/auth.service';

export type ReportSlug =
  | 'door-unlocks'
  | 'bookings'
  | 'deleted-bookings'
  | 'users'
  | 'edu-enrollments'
  | 'edu-summary';

export interface ReportCatalogEntry {
  slug: ReportSlug;
  titleKey: string;
  descKey: string;
  icon: string;
  module?: 'property' | 'education';
  permissions: string[];
  paginated: boolean;
  exportPdf: boolean;
  exportCsv: boolean;
  exportXlsx: boolean;
}

export const REPORT_CATALOG: ReportCatalogEntry[] = [
  {
    slug: 'door-unlocks',
    titleKey: 'RPT_CARD_DOOR_UNLOCKS',
    descKey: 'RPT_CARD_DOOR_UNLOCKS_DESC',
    icon: 'door',
    module: 'property',
    permissions: ['view reports'],
    paginated: true,
    exportPdf: true,
    exportCsv: true,
    exportXlsx: true,
  },
  {
    slug: 'bookings',
    titleKey: 'RPT_CARD_BOOKINGS',
    descKey: 'RPT_CARD_BOOKINGS_DESC',
    icon: 'calendar',
    module: 'property',
    permissions: ['manage bookings'],
    paginated: true,
    exportPdf: false,
    exportCsv: true,
    exportXlsx: true,
  },
  {
    slug: 'deleted-bookings',
    titleKey: 'RPT_CARD_DELETED_BOOKINGS',
    descKey: 'RPT_CARD_DELETED_BOOKINGS_DESC',
    icon: 'trash',
    module: 'property',
    permissions: ['manage bookings'],
    paginated: true,
    exportPdf: false,
    exportCsv: true,
    exportXlsx: true,
  },
  {
    slug: 'users',
    titleKey: 'RPT_CARD_USERS',
    descKey: 'RPT_CARD_USERS_DESC',
    icon: 'users',
    permissions: ['manage users'],
    paginated: true,
    exportPdf: false,
    exportCsv: true,
    exportXlsx: true,
  },
  {
    slug: 'edu-enrollments',
    titleKey: 'RPT_CARD_EDU_ENROLLMENTS',
    descKey: 'RPT_CARD_EDU_ENROLLMENTS_DESC',
    icon: 'edu',
    module: 'education',
    permissions: ['manage enrollments'],
    paginated: true,
    exportPdf: false,
    exportCsv: true,
    exportXlsx: true,
  },
  {
    slug: 'edu-summary',
    titleKey: 'RPT_CARD_EDU_SUMMARY',
    descKey: 'RPT_CARD_EDU_SUMMARY_DESC',
    icon: 'chart',
    module: 'education',
    permissions: ['view education reports'],
    paginated: false,
    exportPdf: true,
    exportCsv: true,
    exportXlsx: true,
  },
];

export function getReportBySlug(slug: string): ReportCatalogEntry | undefined {
  return REPORT_CATALOG.find((r) => r.slug === slug);
}

export function canSeeReport(entry: ReportCatalogEntry, auth: AuthService): boolean {
  if (entry.module === 'education' && !auth.hasModule('education')) {
    return false;
  }
  if (entry.module === 'property' && !auth.hasModule('property')) {
    return false;
  }
  return auth.canAny(...entry.permissions);
}

export function visibleReports(auth: AuthService): ReportCatalogEntry[] {
  return REPORT_CATALOG.filter((entry) => canSeeReport(entry, auth));
}