import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import {
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  MaintenancePriority,
  MaintenanceRequestRow,
  MaintenanceService,
  MaintenanceStats,
  MaintenanceStatus,
} from '../services/maintenance.service';
import { SnackbarService } from '../services/snackbar.service';
import { TenantDateTimeService } from '../services/tenant-date-time.service';
import { PageSkeleton } from '../shared/page-skeleton/page-skeleton';
import { maintenanceLocationText, maintenancePriorityKey, maintenanceStatusKey } from './maintenance-ui';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-maintenance-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PageSkeleton],
  templateUrl: './maintenance-page.html',
  styleUrls: [
    '../layout/reservations-page-component/reservations-page-component.css',
    './maintenance.css',
  ],
})
export class MaintenancePage implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly api = inject(MaintenanceService);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);
  private readonly tenantDateTime = inject(TenantDateTimeService);

  readonly perPage = 20;
  readonly statuses = MAINTENANCE_STATUSES;
  readonly priorities = MAINTENANCE_PRIORITIES;
  readonly statusKey = maintenanceStatusKey;
  readonly priorityKey = maintenancePriorityKey;
  readonly locationText = maintenanceLocationText;

  isRTL = false;
  loading = true;
  rows: MaintenanceRequestRow[] = [];
  stats: MaintenanceStats | null = null;
  total = 0;
  currentPage = 1;
  lastPage = 1;

  search = '';
  statusFilter: MaintenanceStatus | '' = '';
  priorityFilter: MaintenancePriority | '' = '';

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private langSub?: Subscription;

  ngOnInit(): void {
    this.isRTL =
      this.document.documentElement.getAttribute('dir') === 'rtl' ||
      this.translate.getCurrentLang() === 'ar';
    this.langSub = this.translate.onLangChange.subscribe((e) => {
      this.isRTL = e.lang === 'ar';
      this.cdr.detectChanges();
    });
    void this.reload();
  }

  ngOnDestroy(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.langSub?.unsubscribe();
  }

  get hasFilters(): boolean {
    return !!this.search.trim() || !!this.statusFilter || !!this.priorityFilter;
  }

  statusCount(status: MaintenanceStatus | 'total'): number {
    return Number(this.stats?.[status] ?? 0);
  }

  setStatusFilter(status: MaintenanceStatus | ''): void {
    if (this.statusFilter === status) return;
    this.statusFilter = status;
    this.currentPage = 1;
    void this.load();
  }

  onPriorityChange(): void {
    this.currentPage = 1;
    void this.load();
  }

  onSearchChange(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.currentPage = 1;
      void this.load();
    }, 300);
  }

  goToPage(page: number): void {
    const next = Math.min(Math.max(page, 1), this.lastPage || 1);
    if (next === this.currentPage) return;
    this.currentPage = next;
    void this.load();
  }

  open(row: MaintenanceRequestRow): void {
    void this.router.navigate(['/Maintenance', row.id]);
  }

  formatDateTime(value: string | null | undefined): string {
    return value ? this.tenantDateTime.formatDateTime(value) : '—';
  }

  initials(name: string | null | undefined): string {
    const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  async reload(): Promise<void> {
    await Promise.all([this.load(), this.loadStats()]);
  }

  private async loadStats(): Promise<void> {
    try {
      this.stats = await this.api.stats();
    } catch {
      this.stats = null;
    } finally {
      this.cdr.detectChanges();
    }
  }

  private async load(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const res = await this.api.list({
        page: this.currentPage,
        per_page: this.perPage,
        status: this.statusFilter,
        priority: this.priorityFilter,
        search: this.search.trim(),
      });
      this.rows = Array.isArray(res.data) ? res.data : [];
      this.total = Number(res.total ?? this.rows.length);
      this.currentPage = Number(res.current_page ?? this.currentPage);
      this.lastPage = Math.max(1, Number(res.last_page ?? 1));
    } catch (e: unknown) {
      this.rows = [];
      this.total = 0;
      const m = (e as { error?: { message?: string } })?.error?.message;
      this.snackbar.show(typeof m === 'string' ? m : this.translate.instant('REQUEST_FAILED'), 'error');
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }
}
