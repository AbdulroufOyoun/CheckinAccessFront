import {
  ChangeDetectorRef,
  Component,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { PageSkeleton } from '../../shared/page-skeleton/page-skeleton';
import { SnackbarService } from '../../services/snackbar.service';
import { DialogMobileService } from '../../services/dialog-mobile.service';
import { ConfirmDialog } from '../../dialog/confirm-dialog/confirm-dialog';
import { AuthService } from '../../services/auth.service';
import { EduEvent, EventActivityLogRow, EventPause, EventsService } from '../../services/events.service';
import { TenantDateTimePipe } from '../../pipes/tenant-date.pipe';

/** Timeline label for list cards (distinct from workflow status draft/active/cancelled). */
export type EventDisplayPhase = 'draft' | 'cancelled' | 'upcoming' | 'ongoing' | 'ended';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-events-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PageSkeleton, RouterLink, TenantDateTimePipe],
  templateUrl: './events-page.html',
  styleUrls: ['../education-shared.css', './events-page.css'],
})
export class EventsPage implements OnInit {
  private readonly eventsApi = inject(EventsService);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly dialogMobile = inject(DialogMobileService);
  private readonly auth = inject(AuthService);

  isRTL = false;
  loading = false;
  initialLoad = true;
  rows: EduEvent[] = [];
  statusFilter = '';
  specialFilter = '';
  search = '';

  pauseTarget: EduEvent | null = null;
  pauseMode: 'date' | 'datetime' = 'date';
  pauseStartDate = '';
  pauseEndDate = '';
  pauseStartsAt = '';
  pauseEndsAt = '';
  pauseSaving = false;

  postponeTarget: EduEvent | null = null;
  postponeStart = '';
  postponeEnd = '';
  postponeSaving = false;

  logTarget: EduEvent | null = null;
  logRows: EventActivityLogRow[] = [];
  logLoading = false;

  get showSkeleton(): boolean {
    return this.initialLoad && this.loading && this.rows.length === 0;
  }

  get pausedNowCount(): number {
    return this.rows.filter((row) => this.isPausedNow(row)).length;
  }

  get filteredRows(): EduEvent[] {
    const q = this.search.trim().toLowerCase();
    return this.rows.filter((row) => {
      if (this.statusFilter && row.status !== this.statusFilter) return false;
      if (this.specialFilter === 'paused_now' && !this.isPausedNow(row)) return false;
      if (!q) return true;
      const hay = [row.name, row.description, row.status].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  isPausedNow(row: EduEvent): boolean {
    if (row.is_paused_now === true) {
      return true;
    }
    return this.pauseCoversNow(row.pauses);
  }

  hasScheduledPause(row: EduEvent): boolean {
    const pauses = row.pauses ?? [];
    if (!pauses.length) return false;
    const now = Date.now();
    return pauses.some((p) => {
      const start = Date.parse(p.starts_at);
      return Number.isFinite(start) && start > now;
    });
  }

  pauseUntilLabel(row: EduEvent): string {
    const iso = row.active_pause_ends_at;
    if (iso) {
      return this.translate.instant('EVT_PAUSED_UNTIL', { until: iso.slice(0, 16).replace('T', ' ') });
    }
    const pauses = row.pauses ?? [];
    const now = Date.now();
    const active = pauses.find((p) => {
      const s = Date.parse(p.starts_at);
      const e = Date.parse(p.ends_at);
      return Number.isFinite(s) && Number.isFinite(e) && now >= s && now <= e;
    });
    if (!active) return '';
    return this.translate.instant('EVT_PAUSED_UNTIL', {
      until: active.ends_at.slice(0, 16).replace('T', ' '),
    });
  }

  private pauseCoversNow(pauses: EventPause[] | undefined): boolean {
    if (!pauses?.length) return false;
    const now = Date.now();
    return pauses.some((p) => {
      const s = Date.parse(p.starts_at);
      const e = Date.parse(p.ends_at);
      return Number.isFinite(s) && Number.isFinite(e) && now >= s && now <= e;
    });
  }

  ngOnInit(): void {
    this.isRTL =
      this.document.documentElement.getAttribute('dir') === 'rtl' ||
      this.translate.getCurrentLang() === 'ar';
    void this.load();
  }

  async load(): Promise<void> {
    this.loading = true;
    try {
      const res = await this.eventsApi.list();
      this.rows = res.data || [];
    } catch {
      this.snackbar.show(this.translate.instant('REQUEST_FAILED'), 'error');
    } finally {
      this.loading = false;
      this.initialLoad = false;
      this.cdr.detectChanges();
    }
  }

  displayPhase(row: EduEvent): EventDisplayPhase {
    if (row.status === 'cancelled') {
      return 'cancelled';
    }
    if (row.status === 'draft') {
      return 'draft';
    }

    const today = this.localIsoDate();
    const start = (row.start_date || '').slice(0, 10);
    const end = (row.end_date || '').slice(0, 10);

    if (end && end < today) {
      return 'ended';
    }
    if (start && start > today) {
      return 'upcoming';
    }

    return 'ongoing';
  }

  cardPhaseClass(row: EduEvent): string {
    if (this.isPausedNow(row)) {
      return 'paused';
    }
    return this.displayPhase(row);
  }

  statusLabel(row: EduEvent): string {
    if (this.isPausedNow(row)) {
      return this.translate.instant('EVT_STATUS_PAUSED_NOW');
    }
    const map: Record<EventDisplayPhase, string> = {
      draft: 'EVT_STATUS_DRAFT',
      cancelled: 'EVT_STATUS_CANCELLED',
      upcoming: 'EVT_STATUS_UPCOMING',
      ongoing: 'EVT_STATUS_ONGOING',
      ended: 'EVT_STATUS_ENDED',
    };
    return this.translate.instant(map[this.displayPhase(row)]);
  }

  private localIsoDate(date = new Date()): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  audienceLabel(row: EduEvent): string {
    return row.audience_mode === 'all_students'
      ? this.translate.instant('EVT_AUDIENCE_ALL')
      : this.translate.instant('EVT_AUDIENCE_SELECTED', { n: row.attendees?.length || 0 });
  }

  roomLabel(row: EduEvent): string {
    const rooms = row.rooms || [];
    if (!rooms.length) return '—';
    if (rooms.length === 1) return rooms[0].number || rooms[0].name || `#${rooms[0].id}`;
    return this.translate.instant('EVT_ROOMS_COUNT', { n: rooms.length });
  }

  async activate(row: EduEvent): Promise<void> {
    try {
      await this.eventsApi.activate(row.id);
      this.snackbar.show(this.translate.instant('EVT_ACTIVATED'), 'success');
      await this.load();
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    }
  }

  async cancel(row: EduEvent): Promise<void> {
    if (!(await this.openCancelConfirm(row))) return;
    try {
      await this.eventsApi.cancel(row.id);
      this.snackbar.show(this.translate.instant('EVT_CANCELLED'), 'success');
      await this.load();
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    }
  }

  async remove(row: EduEvent): Promise<void> {
    if (!(await this.openDeleteConfirm(row))) return;
    try {
      await this.eventsApi.delete(row.id);
      this.snackbar.show(this.translate.instant('EVT_DELETED'), 'success');
      await this.load();
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    }
  }

  edit(row: EduEvent): void {
    void this.router.navigate(['/Education/Events/Edit', row.id]);
  }

  openPause(row: EduEvent): void {
    this.pauseTarget = row;
    this.pauseMode = 'date';
    const today = this.localIsoDate();
    this.pauseStartDate = today;
    this.pauseEndDate = today;
    this.pauseStartsAt = `${today}T09:00`;
    this.pauseEndsAt = `${today}T17:00`;
  }

  closePause(): void {
    if (this.pauseSaving) return;
    this.pauseTarget = null;
  }

  async savePause(): Promise<void> {
    if (!this.pauseTarget) return;
    this.pauseSaving = true;
    try {
      const body =
        this.pauseMode === 'date'
          ? {
              mode: 'date' as const,
              start_date: this.pauseStartDate,
              end_date: this.pauseEndDate,
            }
          : {
              mode: 'datetime' as const,
              starts_at: this.pauseStartsAt,
              ends_at: this.pauseEndsAt,
            };
      const res = await this.eventsApi.addPause(this.pauseTarget.id, body);
      if (res.data) {
        this.patchRow(res.data);
      }
      this.snackbar.show(this.translate.instant('EVT_PAUSE_SAVED'), 'success');
      this.pauseTarget = null;
      await this.load();
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    } finally {
      this.pauseSaving = false;
      this.cdr.detectChanges();
    }
  }

  async removePause(row: EduEvent, pause: EventPause): Promise<void> {
    const ok = confirm(this.translate.instant('EVT_PAUSE_REMOVE_CONFIRM'));
    if (!ok) return;
    try {
      const res = await this.eventsApi.removePause(row.id, pause.id);
      if (res.data) {
        this.patchRow(res.data);
      }
      this.snackbar.show(this.translate.instant('EVT_PAUSE_REMOVED'), 'success');
      await this.load();
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    }
  }

  openPostpone(row: EduEvent): void {
    this.postponeTarget = row;
    this.postponeStart = (row.start_date || '').slice(0, 10);
    this.postponeEnd = (row.end_date || '').slice(0, 10);
  }

  closePostpone(): void {
    if (this.postponeSaving) return;
    this.postponeTarget = null;
  }

  async savePostpone(): Promise<void> {
    if (!this.postponeTarget) return;
    this.postponeSaving = true;
    try {
      await this.eventsApi.postpone(this.postponeTarget.id, {
        start_date: this.postponeStart,
        end_date: this.postponeEnd,
      });
      this.snackbar.show(this.translate.instant('EVT_POSTPONE_SAVED'), 'success');
      this.postponeTarget = null;
      await this.load();
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    } finally {
      this.postponeSaving = false;
      this.cdr.detectChanges();
    }
  }

  async openLog(row: EduEvent): Promise<void> {
    this.logTarget = row;
    this.logLoading = true;
    this.logRows = [];
    this.cdr.detectChanges();
    try {
      const res = await this.eventsApi.activityLogs(row.id);
      this.logRows = res.data || [];
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
      this.logTarget = null;
    } finally {
      this.logLoading = false;
      this.cdr.detectChanges();
    }
  }

  closeLog(): void {
    this.logTarget = null;
    this.logRows = [];
  }

  logActionLabel(action: string): string {
    const key = `EVT_LOG_${action.toUpperCase()}`;
    const t = this.translate.instant(key);
    return t !== key ? t : action;
  }

  get canOpenAdminLog(): boolean {
    return this.auth.can('manage admins');
  }

  canOpenAdmin(row: EventActivityLogRow): boolean {
    return this.canOpenAdminLog && !!row.admin_id;
  }

  async goToAdmin(adminId: number): Promise<void> {
    if (!this.canOpenAdminLog) return;
    this.closeLog();
    await this.router.navigate(['/Admins'], { queryParams: { adminId } });
  }

  private async openCancelConfirm(row: EduEvent): Promise<boolean> {
    const ref = this.dialogMobile.open(ConfirmDialog, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      width: '440px',
      maxWidth: '94vw',
      data: {
        variant: 'danger',
        titleKey: 'EVT_CANCEL_DIALOG_TITLE',
        messageKey: 'EVT_CANCEL_DIALOG_MESSAGE',
        hintKey: 'EVT_CANCEL_DIALOG_HINT',
        confirmKey: 'EVT_CANCEL_DIALOG_CONFIRM',
        preview: {
          title: row.name,
          subtitle: `${row.start_date} → ${row.end_date}`,
        },
      },
    });
    return (await firstValueFrom(ref.afterClosed())) === true;
  }

  private async openDeleteConfirm(row: EduEvent): Promise<boolean> {
    const ref = this.dialogMobile.open(ConfirmDialog, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      width: '440px',
      maxWidth: '94vw',
      data: {
        variant: 'warning',
        titleKey: 'EVT_DELETE_DIALOG_TITLE',
        messageKey: 'EVT_DELETE_DIALOG_MESSAGE',
        hintKey: 'EVT_DELETE_DIALOG_HINT',
        confirmKey: 'EVT_DELETE_DIALOG_CONFIRM',
        preview: {
          title: row.name,
          subtitle: `${row.start_date} → ${row.end_date}`,
        },
      },
    });
    return (await firstValueFrom(ref.afterClosed())) === true;
  }

  private patchRow(updated: EduEvent): void {
    this.rows = this.rows.map((row) => (row.id === updated.id ? updated : row));
    if (this.pauseTarget?.id === updated.id) {
      this.pauseTarget = updated;
    }
  }

  private err(e: unknown): string {
    const body = (e as { error?: { message?: string } })?.error;
    return typeof body?.message === 'string' && body.message.trim()
      ? body.message
      : this.translate.instant('REQUEST_FAILED');
  }
}
