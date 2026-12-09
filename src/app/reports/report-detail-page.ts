import { CommonModule, DOCUMENT, Location } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { Apiendpointd } from '../apiEndpoints';
import { AuthService } from '../services/auth.service';
import {
  Booking,
  BookingUnit,
  BookingsService,
} from '../services/bookings.service';
import { DoorUnlockRecord, DoorUnlockService } from '../services/door-unlock.service';
import {
  EducationService,
  EduEnrollmentArchiveRow,
  EduReports,
} from '../services/education.service';
import { ReportExportService } from '../services/report-export.service';
import { SnackbarService } from '../services/snackbar.service';
import { TenantUser, UsersService } from '../services/users.service';
import { PageSkeleton } from '../shared/page-skeleton/page-skeleton';
import { TenantDateTimePipe } from '../pipes/tenant-date.pipe';
import {
  ReportCatalogEntry,
  ReportSlug,
  canSeeReport,
  getReportBySlug,
} from './reports-catalog';

interface TableColumn {
  key: string;
  labelKey: string;
}

interface TermOption {
  id: number;
  name?: string;
  name_ar?: string | null;
}

@Component({
  selector: 'app-report-detail-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PageSkeleton, TenantDateTimePipe],
  templateUrl: './report-detail-page.html',
  styleUrl: './report-detail-page.css',
})
export class ReportDetailPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthService);
  private readonly unlocks = inject(DoorUnlockService);
  private readonly bookingsApi = inject(BookingsService);
  private readonly usersApi = inject(UsersService);
  private readonly edu = inject(EducationService);
  private readonly exportApi = inject(ReportExportService);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);
  private readonly destroy$ = new Subject<void>();

  readonly perPage = 25;

  def: ReportCatalogEntry | null = null;
  slug: ReportSlug | null = null;
  isRTL = false;
  loading = true;
  exportBusy = false;

  columns: TableColumn[] = [];
  rows: Record<string, string>[] = [];
  summary: EduReports | null = null;
  summaryStatusRows: Array<{ key: string; value: number }> = [];

  total = 0;
  currentPage = 1;
  lastPage = 1;
  pageFrom = 0;
  pageTo = 0;

  search = '';
  statusFilter = '';
  start = '';
  end = '';
  userId: number | null = null;
  roomId: number | null = null;
  termFilter: number | null = null;

  filterUsers: Array<{ id: number; name?: string | null }> = [];
  filterRooms: Array<{ id: number; label?: string | null }> = [];
  terms: TermOption[] = [];

  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.isRTL =
      this.document.documentElement.getAttribute('dir') === 'rtl' ||
      this.translate.getCurrentLang() === 'ar';

    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const raw = params.get('slug') ?? '';
      const entry = getReportBySlug(raw);
      if (!entry || !canSeeReport(entry, this.auth)) {
        void this.router.navigate(['/Reports']);
        return;
      }
      this.def = entry;
      this.slug = entry.slug;
      this.resetFilters();
      void this.bootstrap();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
  }

  back(): void {
    void this.router.navigate(['/Reports']);
  }

  onSearchInput(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => {
      this.currentPage = 1;
      void this.load();
    }, 300);
  }

  onFiltersChange(): void {
    this.currentPage = 1;
    void this.load();
  }

  goToPage(page: number): void {
    const next = Math.min(Math.max(page, 1), this.lastPage || 1);
    if (next === this.currentPage) {
      return;
    }
    this.currentPage = next;
    void this.load();
  }

  async export(format: 'pdf' | 'csv' | 'xlsx'): Promise<void> {
    if (!this.def) {
      return;
    }
    this.exportBusy = true;
    this.cdr.detectChanges();
    try {
      const params = this.exportParams();
      const base = this.exportBase();
      const url = this.exportApi.exportUrl(base, format, params);
      const stamp = new Date().toISOString().slice(0, 10);
      const ext = format === 'pdf' ? 'pdf' : format;
      await this.exportApi.download(url, `${this.slug}-${stamp}.${ext}`);
    } finally {
      this.exportBusy = false;
      this.cdr.detectChanges();
    }
  }

  statusLabel(status: string): string {
    const key = `EDU_REP_STATUS_${status.toUpperCase()}`;
    const translated = this.translate.instant(key);
    return translated === key ? status : translated;
  }

  private resetFilters(): void {
    this.search = '';
    this.statusFilter = '';
    this.start = '';
    this.end = '';
    this.userId = null;
    this.roomId = null;
    this.termFilter = null;
    this.currentPage = 1;
  }

  private async bootstrap(): Promise<void> {
    if (!this.def) {
      return;
    }
    this.loading = true;
    this.columns = this.tableColumns();
    try {
      if (this.slug === 'door-unlocks') {
        const opts = await this.unlocks.filterOptions();
        this.filterUsers = opts.users ?? [];
        this.filterRooms = opts.rooms ?? [];
      }
      await this.load(false);
    } catch {
      this.snackbar.show(this.translate.instant('REP_LOAD_FAILED'), 'error');
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async load(showLoading = true): Promise<void> {
    if (!this.slug) {
      return;
    }
    if (showLoading) {
      this.loading = true;
      this.cdr.detectChanges();
    }
    try {
      switch (this.slug) {
        case 'door-unlocks':
          await this.loadDoorUnlocks();
          break;
        case 'bookings':
          await this.loadBookings(false);
          break;
        case 'deleted-bookings':
          await this.loadBookings(true);
          break;
        case 'users':
          await this.loadUsers();
          break;
        case 'edu-enrollments':
          await this.loadEduEnrollments();
          break;
        case 'edu-summary':
          await this.loadEduSummary();
          break;
      }
    } catch {
      this.rows = [];
      this.total = 0;
      this.snackbar.show(this.translate.instant('REP_LOAD_FAILED'), 'error');
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  private tableColumns(): TableColumn[] {
    switch (this.slug) {
      case 'door-unlocks':
        return [
          { key: 'when', labelKey: 'REP_COL_WHEN' },
          { key: 'room', labelKey: 'REP_COL_ROOM' },
          { key: 'user', labelKey: 'REP_COL_USER' },
          { key: 'room_id', labelKey: 'REP_COL_ROOM_ID' },
          { key: 'user_id', labelKey: 'REP_COL_USER_ID' },
        ];
      case 'bookings':
      case 'deleted-bookings':
        return [
          { key: 'id', labelKey: 'RPT_COL_ID' },
          { key: 'guest', labelKey: 'RPT_COL_GUEST' },
          { key: 'status', labelKey: 'RPT_COL_STATUS' },
          { key: 'unit', labelKey: 'RPT_COL_UNIT' },
          { key: 'building', labelKey: 'RPT_COL_BUILDING' },
          { key: 'check_in', labelKey: 'RPT_COL_CHECK_IN' },
          { key: 'check_out', labelKey: 'RPT_COL_CHECK_OUT' },
          ...(this.slug === 'deleted-bookings'
            ? [{ key: 'deleted_at', labelKey: 'RPT_COL_DELETED_AT' }]
            : []),
        ];
      case 'users':
        return [
          { key: 'id', labelKey: 'RPT_COL_ID' },
          { key: 'name', labelKey: 'RPT_COL_NAME' },
          { key: 'email', labelKey: 'RPT_COL_EMAIL' },
          { key: 'mobile', labelKey: 'RPT_COL_MOBILE' },
          { key: 'active', labelKey: 'RPT_COL_ACTIVE' },
        ];
      case 'edu-enrollments':
        return [
          { key: 'student', labelKey: 'RPT_COL_STUDENT' },
          { key: 'subject', labelKey: 'RPT_COL_SUBJECT' },
          { key: 'section', labelKey: 'RPT_COL_SECTION' },
          { key: 'status', labelKey: 'RPT_COL_STATUS' },
          { key: 'term', labelKey: 'RPT_COL_TERM' },
          { key: 'archived_at', labelKey: 'RPT_COL_ARCHIVED_AT' },
        ];
      default:
        return [
          { key: 'item', labelKey: 'RPT_COL_ITEM' },
          { key: 'value', labelKey: 'RPT_COL_VALUE' },
        ];
    }
  }

  private async loadDoorUnlocks(): Promise<void> {
    const page = await this.unlocks.list({
      start: this.start || undefined,
      end: this.end || undefined,
      user_id: this.userId ?? undefined,
      room_id: this.roomId ?? undefined,
      q: this.search.trim() || undefined,
      page: this.currentPage,
      per_page: this.perPage,
    });
    this.rows = (page.data || []).map((r) => this.doorRow(r));
    this.applyPager(page);
  }

  private doorRow(r: DoorUnlockRecord): Record<string, string> {
    return {
      when: r.created_at || '—',
      room: r.room_number || '—',
      user: r.user_name || '—',
      room_id: r.room_id != null ? String(r.room_id) : '—',
      user_id: r.user_id != null ? String(r.user_id) : '—',
      _iso: r.created_at || '',
    };
  }

  private async loadBookings(deleted: boolean): Promise<void> {
    const params = {
      per_page: this.perPage,
      page: this.currentPage,
      q: this.search.trim() || undefined,
      status: deleted ? undefined : this.apiBookingStatus(),
    };
    const res = deleted
      ? await this.bookingsApi.listDeleted(params)
      : await this.bookingsApi.list(params);
    const list = Array.isArray(res.data) ? res.data : [];
    this.rows = list.map((b) => this.bookingRow(b, deleted));
    this.applyPager(res);
  }

  private apiBookingStatus(): string | undefined {
    if (this.statusFilter === 'active') {
      return 'active';
    }
    if (this.statusFilter === 'paused') {
      return 'on_hold';
    }
    if (this.statusFilter === 'cancelled') {
      return 'cancelled';
    }
    return undefined;
  }

  private bookingRow(b: Booking, deleted: boolean): Record<string, string> {
    const periods = b.booking_periods || b.bookingPeriods || [];
    const units = b.booking_period_units || b.bookingPeriodUnits || [];
    const period = periods[0];
    const unit = units[0];
    let statusKey = 'BOOK_STATUS_ACTIVE';
    if (b.cancelled) {
      statusKey = 'BOOK_STATUS_CANCELLED';
    } else if (b.on_hold) {
      statusKey = 'BOOK_STATUS_PAUSED';
    }
    const row: Record<string, string> = {
      id: String(b.id),
      guest: b.user?.name || `#${b.user_id}`,
      status: this.translate.instant(statusKey),
      unit: this.unitLabel(unit),
      building: this.buildingLabel(unit),
      check_in: period?.check_in_date || '—',
      check_out: period?.check_out_date || '—',
    };
    if (deleted) {
      row['deleted_at'] = b.deleted_at || '—';
    }
    return row;
  }

  private unitLabel(unit?: BookingUnit): string {
    if (!unit) {
      return '—';
    }
    if (unit.room) {
      return unit.room.number || unit.room.name || `Room #${unit.room.id}`;
    }
    if (unit.facility) {
      return unit.facility.name || `Facility #${unit.facility.id}`;
    }
    if (unit.building) {
      return unit.building.name || `Building #${unit.building.id}`;
    }
    return '—';
  }

  private buildingLabel(unit?: BookingUnit): string {
    if (!unit) {
      return '—';
    }
    return unit.building?.name || unit.room?.floor?.building?.name || '—';
  }

  private async loadUsers(): Promise<void> {
    const page = await this.usersApi.listPage({
      page: this.currentPage,
      per_page: this.perPage,
      q: this.search.trim() || undefined,
    });
    this.rows = (page.data || []).map((u) => ({
      id: String(u.id),
      name: u.name || '—',
      email: u.email || '—',
      mobile: u.mobile || '—',
      active: u.active ? this.translate.instant('YES') : this.translate.instant('NO'),
    }));
    this.applyPager(page);
  }

  private async loadEduEnrollments(): Promise<void> {
    const page = await this.edu.getEnrollmentHistoryPage({
      page: this.currentPage,
      per_page: this.perPage,
      q: this.search.trim() || undefined,
      status: this.statusFilter || undefined,
      academic_term_id: this.termFilter,
      user_id: this.userId,
    });
    this.terms = (page.terms || []).map((t) => ({
      id: t.id,
      name: t.name,
      name_ar: t.name_ar,
    }));
    this.rows = (page.data || []).map((row) => this.eduArchiveRow(row));
    this.applyPager(page);
  }

  private eduArchiveRow(row: EduEnrollmentArchiveRow): Record<string, string> {
    const archive = row.archive;
    const user = row.user;
    const termLabel =
      this.isRTL && archive?.academic_term?.name_ar
        ? archive.academic_term.name_ar
        : archive?.term_name;
    const subject =
      this.isRTL && archive?.subject_name_ar ? archive.subject_name_ar : archive?.subject_name;

    return {
      student: user?.name || String(archive?.user_id ?? '—'),
      subject: subject || '—',
      section: archive?.section_number || '—',
      status: archive?.status ? this.statusLabel(archive.status) : '—',
      term: termLabel || '—',
      archived_at: archive?.archived_at || '—',
    };
  }

  private async loadEduSummary(): Promise<void> {
    const res = await this.edu.getReports();
    this.summary = res.data ?? null;
    const map = this.summary?.enrollments_by_status || {};
    this.summaryStatusRows = Object.keys(map).map((key) => ({
      key,
      value: Number(map[key]) || 0,
    }));
    if (!this.summary) {
      this.rows = [];
      this.total = 0;
      return;
    }
    this.rows = [
      { item: this.translate.instant('EDU_REP_SUBJECTS'), value: String(this.summary.subjects_count) },
      { item: this.translate.instant('EDU_REP_SECTIONS'), value: String(this.summary.sections_count) },
      {
        item: this.translate.instant('EDU_REP_ENROLLMENTS'),
        value: String(this.summary.enrollments_total),
      },
      { item: this.translate.instant('EDU_REP_STUDENTS'), value: String(this.summary.students_enrolled) },
      { item: this.translate.instant('EDU_REP_ARCHIVES'), value: String(this.summary.archives_total ?? 0) },
      ...this.summaryStatusRows.map((s) => ({
        item: this.statusLabel(s.key),
        value: String(s.value),
      })),
    ];
    this.total = this.rows.length;
    this.lastPage = 1;
    this.pageFrom = this.rows.length ? 1 : 0;
    this.pageTo = this.rows.length;
  }

  private applyPager(page: {
    total?: number;
    current_page?: number;
    last_page?: number;
    from?: number | null;
    to?: number | null;
  }): void {
    const dataLen = this.rows.length;
    this.total = page.total ?? dataLen;
    this.currentPage = page.current_page ?? this.currentPage;
    this.lastPage = Math.max(page.last_page ?? 1, 1);
    this.pageFrom = page.from ?? (dataLen ? (this.currentPage - 1) * this.perPage + 1 : 0);
    this.pageTo = page.to ?? (dataLen ? this.pageFrom + dataLen - 1 : 0);
  }

  private exportBase(): string {
    switch (this.slug) {
      case 'door-unlocks':
        return Apiendpointd.doorUnlockHistory;
      case 'bookings':
        return Apiendpointd.bookings;
      case 'deleted-bookings':
        return Apiendpointd.bookingsDeleted;
      case 'users':
        return Apiendpointd.usersExportBase;
      case 'edu-enrollments':
        return Apiendpointd.enrollmentHistory;
      case 'edu-summary':
        return Apiendpointd.educationReports;
      default:
        return '';
    }
  }

  private exportParams(): Record<string, string | number | undefined | null> {
    const base: Record<string, string | number | undefined | null> = {};
    if (this.search.trim()) {
      base['q'] = this.search.trim();
    }
    if (this.start) {
      base['start'] = this.start;
    }
    if (this.end) {
      base['end'] = this.end;
    }
    if (this.userId) {
      base['user_id'] = this.userId;
    }
    if (this.roomId) {
      base['room_id'] = this.roomId;
    }
    if (this.termFilter) {
      base['academic_term_id'] = this.termFilter;
    }
    if (this.slug === 'bookings' && this.statusFilter) {
      base['status'] = this.apiBookingStatus();
    }
    if (this.slug === 'edu-enrollments' && this.statusFilter) {
      base['status'] = this.statusFilter;
    }
    return base;
  }
}