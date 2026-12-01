import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
  Booking,
  BookingActivityLog,
  BookingOccupant,
  BookingOccupantEvent,
  BookingPeriod,
  BookingUnit,
  BookingsService,
} from '../../services/bookings.service';
import { SnackbarService } from '../../services/snackbar.service';
import { ApiService } from '../../services/api.service';
import { Apiendpointd } from '../../apiEndpoints';
import { ApiResponse } from '../../interfaces/api-response';
import { TenantUser, UsersService } from '../../services/users.service';
import { BookingAccessExtras } from '../../bookings/booking-access-extras/booking-access-extras';
import { BookingExtraPick, bookingExtraKey } from '../../bookings/booking-extra-unit';
import { LocaleService } from '../../services/locale.service';
import { TimePicker } from '../../shared/time-picker/time-picker';
import { AuthService } from '../../services/auth.service';
import { Subject } from 'rxjs';

export interface BookingDetailDialogData {
  bookingId: number;
  preview?: Booking | null;
}

interface ScheduleDraft {
  check_in_date: string;
  check_out_date: string;
  time_scheduled: boolean;
  start_time: string;
  end_time: string;
  weekends_included: boolean;
  gregorian_holidays_included: boolean;
  islamic_holidays_included: boolean;
  excluded_weekdays: number[];
}

@Component({
  selector: 'app-booking-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, TranslateModule, BookingAccessExtras, TimePicker],
  templateUrl: './booking-detail.html',
  styleUrl: './booking-detail.css',
})
export class BookingDetailDialog implements OnInit, OnDestroy {
  private readonly dialogRef = inject(MatDialogRef<BookingDetailDialog>);
  readonly data = inject<BookingDetailDialogData>(MAT_DIALOG_DATA);
  private readonly bookings = inject(BookingsService);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly usersApi = inject(UsersService);
  private readonly locale = inject(LocaleService);
  private readonly auth = inject(AuthService);
  private readonly destroy$ = new Subject<void>();

  loading = true;
  navigating = false;
  occupantBusy = false;
  unitsBusy = false;
  scheduleBusy = false;
  editingSchedule = false;
  isRTL = false;
  booking: Booking | null = null;
  users: TenantUser[] = [];
  occupantQuery = '';
  accessExtrasDraft: BookingExtraPick[] = [];
  scheduleDraft: ScheduleDraft = this.emptyScheduleDraft();

  readonly weekdayKeys = [
    'BOOK_DETAIL_WD_SUN',
    'BOOK_DETAIL_WD_MON',
    'BOOK_DETAIL_WD_TUE',
    'BOOK_DETAIL_WD_WED',
    'BOOK_DETAIL_WD_THU',
    'BOOK_DETAIL_WD_FRI',
    'BOOK_DETAIL_WD_SAT',
  ];

  ngOnInit(): void {
    this.locale.observeLang(this.destroy$, (_lang, rtl) => {
      this.isRTL = rtl;
      this.cdr.detectChanges();
    });
    this.booking = this.data.preview ?? null;
    this.loading = !this.booking;
    if (this.booking) {
      this.syncAccessDraftFromBooking();
      this.syncScheduleDraftFromBooking();
    }
    void this.load();
    void this.loadUsers();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get status(): 'active' | 'paused' | 'cancelled' | 'ended' {
    if (!this.booking) return 'active';
    if (this.booking.cancelled) return 'cancelled';
    if (this.booking.on_hold) return 'paused';
    if (this.booking.is_ended || this.isCalendarEnded()) return 'ended';
    return 'active';
  }

  get isDeleted(): boolean {
    return !!this.booking?.deleted_at;
  }

  get isViewOnly(): boolean {
    return this.isDeleted || this.status === 'cancelled' || this.status === 'ended';
  }

  get occupants(): BookingOccupant[] {
    return this.booking?.occupants || [];
  }

  get occupantEvents(): BookingOccupantEvent[] {
    return this.booking?.occupant_events || this.booking?.occupantEvents || [];
  }

  get activityLogs(): BookingActivityLog[] {
    return this.booking?.activity_logs || [];
  }

  get roomCapacity(): number {
    return Math.max(1, Number(this.booking?.room_capacity) || 1);
  }

  get activeOccupants(): BookingOccupant[] {
    return this.occupants.filter((o) => o.status === 'active');
  }

  get canEditOccupants(): boolean {
    return !this.isViewOnly && this.status === 'active';
  }

  get canEditSchedule(): boolean {
    return !this.isViewOnly && (this.status === 'active' || this.status === 'paused');
  }

  get occupantHits(): TenantUser[] {
    const q = this.occupantQuery.trim().toLowerCase();
    const taken = new Set(this.activeOccupants.map((o) => o.user_id));
    return this.users
      .filter((u) => !taken.has(u.id))
      .filter((u) => {
        if (!q) return true;
        const hay = [u.name, u.email, u.mobile].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 6);
  }

  get periods(): BookingPeriod[] {
    return this.booking?.booking_periods || this.booking?.bookingPeriods || [];
  }

  get units(): BookingUnit[] {
    return this.booking?.booking_period_units || this.booking?.bookingPeriodUnits || [];
  }

  get roomUnits(): BookingUnit[] {
    return this.units.filter((u) => !!(u.room_id || u.room));
  }

  get accessUnits(): BookingUnit[] {
    return this.units.filter(
      (u) => !!(u.gate_id || u.gate || u.facility_id || u.facility || u.parking_id || u.parking),
    );
  }

  get canEditAccess(): boolean {
    return !this.isViewOnly && this.status === 'active';
  }

  get scheduleDirty(): boolean {
    const p = this.periods[0];
    if (!p) return false;
    const times = this.periodTimes(p);
    const start = this.fmtTime(times[0]?.start_time) || '09:00';
    const end = this.fmtTime(times[0]?.end_time) || '17:00';
    const excluded = this.excludedWeekdayCodes(p);
    const d = this.scheduleDraft;
    return (
      d.check_in_date !== String(p.check_in_date || '').slice(0, 10) ||
      d.check_out_date !== String(p.check_out_date || '').slice(0, 10) ||
      d.time_scheduled !== !!p.time_scheduled ||
      (d.time_scheduled && (d.start_time !== start || d.end_time !== end)) ||
      d.weekends_included !== !!p.weekends_included ||
      d.gregorian_holidays_included !== !!p.gregorian_holidays_included ||
      d.islamic_holidays_included !== !!p.islamic_holidays_included ||
      d.excluded_weekdays.join(',') !== excluded.join(',')
    );
  }

  get scheduleTimeInvalid(): boolean {
    if (!this.scheduleDraft.time_scheduled) return false;
    const start = this.scheduleDraft.start_time;
    const end = this.scheduleDraft.end_time;
    return !start || !end || start >= end;
  }

  get accessDraftDirty(): boolean {
    const current = new Set(this.accessUnits.map((u) => this.unitExtraKey(u)).filter(Boolean) as string[]);
    const draft = new Set(this.accessExtrasDraft.map((p) => bookingExtraKey(p.unit_type, p.unit_id)));
    if (current.size !== draft.size) return true;
    for (const key of current) {
      if (!draft.has(key)) return true;
    }
    return false;
  }

  get locks(): Array<{ id: number; lockName?: string; lockAlias?: string; lockMac?: string }> {
    return this.booking?.locks || [];
  }

  get canGoToUser(): boolean {
    return this.auth.can('manage users');
  }

  get canGoToAdmin(): boolean {
    return this.auth.can('manage admins');
  }

  formatDate(value?: string | null): string {
    if (!value) return '—';
    const raw = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return String(value);
    const [y, m, d] = raw.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString(this.isRTL ? 'ar-SA' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  formatDateTime(value?: string | null): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString(this.isRTL ? 'ar-SA' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  fmtTime(value?: string): string {
    if (!value) return '';
    const m = String(value).match(/^(\d{1,2}):(\d{2})/);
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : value;
  }

  unitRoomId(unit: BookingUnit): number | null {
    const id = unit.room?.id ?? unit.room_id;
    return id ? Number(id) : null;
  }

  unitClickable(unit: BookingUnit): boolean {
    return (
      this.unitRoomId(unit) != null ||
      !!(unit.building?.id || unit.building_id) ||
      !!(unit.facility?.id || unit.facility_id) ||
      !!(unit.gate?.id || unit.gate_id) ||
      !!(unit.parking?.id || unit.parking_id)
    );
  }

  unitLabel(unit: BookingUnit): string {
    if (unit.room) return unit.room.number || unit.room.name || `Room #${unit.room.id}`;
    if (unit.facility) return unit.facility.name || `Facility #${unit.facility.id}`;
    if (unit.gate) return unit.gate.name || `Gate #${unit.gate.id}`;
    if (unit.parking) return unit.parking.name || `Parking #${unit.parking.id}`;
    if (unit.building) return unit.building.name || `Building #${unit.building.id}`;
    if (unit.room_id) return `Room #${unit.room_id}`;
    if (unit.facility_id) return `Facility #${unit.facility_id}`;
    if (unit.gate_id) return `Gate #${unit.gate_id}`;
    if (unit.parking_id) return `Parking #${unit.parking_id}`;
    return '—';
  }

  unitTypeLabel(unit: BookingUnit): string {
    if (unit.gate_id || unit.gate) return this.translate.instant('BOOK_EXTRA_GATE');
    if (unit.facility_id || unit.facility) return this.translate.instant('BOOK_EXTRA_FACILITY');
    if (unit.parking_id || unit.parking) return this.translate.instant('BOOK_EXTRA_PARKING');
    if (unit.room_id || unit.room) return this.translate.instant('BOOK_ROOM');
    return this.translate.instant('BOOK_DETAIL_UNITS');
  }

  unitSubLabel(unit: BookingUnit): string {
    if (unit.facility?.facilitie_type?.name) return unit.facility.facilitie_type.name;
    if (unit.gate?.building?.name) return unit.gate.building.name;
    return this.buildingLabel(unit);
  }

  buildingLabel(unit: BookingUnit): string {
    return unit.building?.name || unit.room?.floor?.building?.name || '';
  }

  periodTimes(period: BookingPeriod): Array<{ start_time: string; end_time: string }> {
    return period.period_times || period.periodTimes || [];
  }

  excludedWeekdays(period: BookingPeriod): string {
    const codes = this.excludedWeekdayCodes(period);
    if (!codes.length) return this.translate.instant('BOOK_DETAIL_NO_EXCLUSIONS');
    return codes
      .map((weekday) => this.translate.instant(this.weekdayKeys[weekday] || 'BOOK_DETAIL_WD_SUN'))
      .join(' · ');
  }

  excludedWeekdayCodes(period: BookingPeriod): number[] {
    const rows: Array<number | { weekday?: number }> =
      period.excluded_weekdays || period.excludedWeekdays || [];
    return rows
      .map((r) => (typeof r === 'number' ? r : Number(r.weekday)))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
  }

  startEditSchedule(): void {
    if (!this.canEditSchedule) return;
    this.syncScheduleDraftFromBooking();
    this.editingSchedule = true;
    this.cdr.detectChanges();
  }

  cancelEditSchedule(): void {
    this.editingSchedule = false;
    this.syncScheduleDraftFromBooking();
    this.cdr.detectChanges();
  }

  toggleExcludedWeekday(day: number): void {
    const set = new Set(this.scheduleDraft.excluded_weekdays);
    if (set.has(day)) set.delete(day);
    else set.add(day);
    this.scheduleDraft.excluded_weekdays = [...set].sort((a, b) => a - b);
  }

  isExcludedDraft(day: number): boolean {
    return this.scheduleDraft.excluded_weekdays.includes(day);
  }

  async saveSchedule(): Promise<void> {
    if (!this.booking || !this.canEditSchedule || this.scheduleBusy || !this.scheduleDirty) return;
    if (this.scheduleTimeInvalid) {
      this.snackbar.show(this.translate.instant('BOOK_DETAIL_TIME_INVALID'), 'error');
      return;
    }
    if (this.scheduleDraft.check_out_date < this.scheduleDraft.check_in_date) {
      this.snackbar.show(this.translate.instant('BOOK_DETAIL_DATES_INVALID'), 'error');
      return;
    }

    this.scheduleBusy = true;
    try {
      const body = {
        check_in_date: this.scheduleDraft.check_in_date,
        check_out_date: this.scheduleDraft.check_out_date,
        time_scheduled: this.scheduleDraft.time_scheduled,
        period_times: this.scheduleDraft.time_scheduled
          ? [
              {
                start_time: this.scheduleDraft.start_time,
                end_time: this.scheduleDraft.end_time,
              },
            ]
          : [],
        weekends_included: this.scheduleDraft.weekends_included,
        gregorian_holidays_included: this.scheduleDraft.gregorian_holidays_included,
        islamic_holidays_included: this.scheduleDraft.islamic_holidays_included,
        excluded_weekdays: this.scheduleDraft.excluded_weekdays,
      };
      const res = await this.bookings.reschedule(this.data.bookingId, body);
      this.booking = res.data || this.booking;
      this.syncAccessDraftFromBooking();
      this.syncScheduleDraftFromBooking();
      this.editingSchedule = false;
      this.snackbar.show(this.translate.instant('BOOK_DETAIL_RESCHEDULE_OK'), 'success');
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    } finally {
      this.scheduleBusy = false;
      this.cdr.detectChanges();
    }
  }

  activityLabel(action: string): string {
    const map: Record<string, string> = {
      created: 'BOOK_ACTIVITY_CREATED',
      extended: 'BOOK_ACTIVITY_EXTENDED',
      rescheduled: 'BOOK_ACTIVITY_RESCHEDULED',
      cancelled: 'BOOK_ACTIVITY_CANCELLED',
      held: 'BOOK_ACTIVITY_HELD',
      resumed: 'BOOK_ACTIVITY_RESUMED',
      units_assigned: 'BOOK_ACTIVITY_UNITS_ASSIGNED',
      units_removed: 'BOOK_ACTIVITY_UNITS_REMOVED',
    };
    return this.translate.instant(map[action] || 'BOOK_ACTIVITY_GENERIC', { action });
  }

  activityAdminName(log: BookingActivityLog | BookingOccupantEvent): string {
    return (
      log.admin_name ||
      log.admin?.name ||
      (log.admin_id ? `#${log.admin_id}` : this.translate.instant('BOOK_ACTIVITY_SYSTEM'))
    );
  }

  activityByLabel(log: BookingActivityLog | BookingOccupantEvent): string {
    return this.translate.instant('BOOK_ACTIVITY_BY', { name: this.activityAdminName(log) });
  }

  activitySummary(log: BookingActivityLog): string {
    const after = log.after as { periods?: Array<{ check_in_date?: string; check_out_date?: string }> } | null;
    const period = after?.periods?.[0];
    if (!period?.check_in_date || !period?.check_out_date) return '';
    return `${this.formatDate(period.check_in_date)} → ${this.formatDate(period.check_out_date)}`;
  }

  lockLabel(lock: { id: number; lockName?: string; lockAlias?: string; lockMac?: string }): string {
    return lock.lockAlias || lock.lockName || lock.lockMac || `#${lock.id}`;
  }

  inclusionFlags(period: BookingPeriod): string[] {
    const flags: string[] = [];
    if (period.weekends_included) flags.push(this.translate.instant('BOOK_DETAIL_WEEKENDS'));
    if (period.gregorian_holidays_included) flags.push(this.translate.instant('BOOK_DETAIL_GREG_HOL'));
    if (period.islamic_holidays_included) flags.push(this.translate.instant('BOOK_DETAIL_ISL_HOL'));
    return flags;
  }

  activityAdminId(log: BookingActivityLog | BookingOccupantEvent): number | null {
    const id = log.admin_id ?? log.admin?.id;
    return id ? Number(id) : null;
  }

  async goToAdmin(adminId: number | null | undefined): Promise<void> {
    const id = adminId ? Number(adminId) : 0;
    if (this.navigating || !id || !this.canGoToAdmin) return;
    await this.navigateAway(['/Admins'], { adminId: id });
  }

  async goToUser(userId: number | null | undefined): Promise<void> {
    const id = userId ? Number(userId) : 0;
    if (this.navigating || !id || !this.canGoToUser) return;
    await this.navigateAway(['/Users', id]);
  }

  async goToUnit(unit: BookingUnit): Promise<void> {
    if (this.navigating || !this.unitClickable(unit)) return;
    const roomId = this.unitRoomId(unit);
    if (roomId) {
      await this.navigateAway(['/RoomStatus', roomId]);
      return;
    }
    const buildingId = unit.building?.id ?? unit.building_id;
    if (buildingId) {
      await this.navigateAway(['/Property'], { type: 'building', id: buildingId });
      return;
    }
    const facilityId = unit.facility?.id ?? unit.facility_id;
    if (facilityId) {
      await this.navigateAway(['/Property'], { type: 'facility', id: facilityId });
      return;
    }
    const gateId = unit.gate?.id ?? unit.gate_id;
    if (gateId) {
      await this.navigateAway(['/Property'], { type: 'gate', id: gateId });
    }
  }

  onAccessExtrasChange(picks: BookingExtraPick[]): void {
    this.accessExtrasDraft = picks;
    this.cdr.detectChanges();
  }

  async saveAccessExtras(): Promise<void> {
    if (!this.booking || !this.canEditAccess || this.unitsBusy || !this.accessDraftDirty) return;
    this.unitsBusy = true;

    const currentByKey = new Map<string, BookingUnit>();
    for (const unit of this.accessUnits) {
      const key = this.unitExtraKey(unit);
      if (key) currentByKey.set(key, unit);
    }

    const draftKeys = new Set(
      this.accessExtrasDraft.map((p) => bookingExtraKey(p.unit_type, p.unit_id)),
    );

    const toRemove = [...currentByKey.entries()]
      .filter(([key]) => !draftKeys.has(key))
      .map(([, unit]) => unit.id)
      .filter((id): id is number => !!id);

    const toAdd = this.accessExtrasDraft.filter(
      (p) => !currentByKey.has(bookingExtraKey(p.unit_type, p.unit_id)),
    );

    try {
      if (toRemove.length) {
        const res = await this.bookings.removeUnits(this.data.bookingId, toRemove);
        this.booking = res.data || this.booking;
      }
      if (toAdd.length) {
        const res = await this.bookings.assignUnits(
          this.data.bookingId,
          toAdd.map((p) => ({
            unit_type: p.unit_type,
            unit_id: p.unit_id,
            sequential: false,
            sub_units_included: false,
          })),
        );
        this.booking = res.data || this.booking;
      }
      this.syncAccessDraftFromBooking();
      this.snackbar.show(this.translate.instant('BOOK_ACCESS_EXTRAS_SAVED'), 'success');
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    } finally {
      this.unitsBusy = false;
      this.cdr.detectChanges();
    }
  }

  async goToLock(lock: { id: number }): Promise<void> {
    if (this.navigating || !lock?.id) return;

    const bookingRoomId = this.units.map((u) => this.unitRoomId(u)).find((id) => !!id) || null;
    if (bookingRoomId) {
      await this.navigateAway(['/RoomStatus', bookingRoomId], { lock: lock.id });
      return;
    }

    try {
      const res = await this.api.get<ApiResponse<{ rooms?: Array<{ id: number }> }>>(
        Apiendpointd.lockById(lock.id),
      );
      const roomId = res.data?.rooms?.[0]?.id;
      if (roomId) {
        await this.navigateAway(['/RoomStatus', roomId], { lock: lock.id });
        return;
      }
    } catch {
      /* fall through */
    }

    await this.navigateAway(['/Property'], { lock: lock.id, tab: 'locks' });
  }

  occupantName(row: { user?: { name?: string } | null; user_id: number }): string {
    return row.user?.name || `#${row.user_id}`;
  }

  eventLabel(event: string): string {
    const map: Record<string, string> = {
      added: 'BOOK_DETAIL_EVENT_ADDED',
      withdrawn: 'BOOK_DETAIL_EVENT_WITHDRAWN',
      reinstated: 'BOOK_DETAIL_EVENT_REINSTATED',
    };
    return this.translate.instant(map[event] || event);
  }

  roomLabelFromMeta(meta?: Record<string, unknown> | null): string {
    const label = meta?.['label'];
    return typeof label === 'string' && label ? label : '';
  }

  async addPerson(user: TenantUser): Promise<void> {
    if (!this.canEditOccupants || this.occupantBusy) return;
    this.occupantBusy = true;
    try {
      const res = await this.bookings.addOccupant(this.data.bookingId, user.id);
      this.booking = res.data || this.booking;
      this.occupantQuery = '';
      this.snackbar.show(this.translate.instant('BOOK_OCCUPANT_ADDED'), 'success');
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    } finally {
      this.occupantBusy = false;
      this.cdr.detectChanges();
    }
  }

  async withdrawPerson(occupant: BookingOccupant): Promise<void> {
    if (!this.canEditOccupants || this.occupantBusy || occupant.status !== 'active') return;
    this.occupantBusy = true;
    try {
      const res = await this.bookings.withdrawOccupant(this.data.bookingId, occupant.user_id);
      this.booking = res.data || this.booking;
      this.snackbar.show(this.translate.instant('BOOK_OCCUPANT_WITHDRAWN'), 'success');
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    } finally {
      this.occupantBusy = false;
      this.cdr.detectChanges();
    }
  }

  async reinstatePerson(occupant: BookingOccupant): Promise<void> {
    if (!this.canEditOccupants || this.occupantBusy) return;
    await this.addPerson({
      id: occupant.user_id,
      name: occupant.user?.name || `#${occupant.user_id}`,
      email: occupant.user?.email || '',
      mobile: occupant.user?.mobile || '',
    });
  }

  close(): void {
    this.dialogRef.close();
  }

  private async navigateAway(
    commands: Array<string | number>,
    queryParams?: Record<string, string | number>,
  ): Promise<void> {
    this.navigating = true;
    this.dialogRef.close();
    try {
      await this.router.navigate(commands, queryParams ? { queryParams } : undefined);
    } finally {
      this.navigating = false;
    }
  }

  private async load(): Promise<void> {
    const hadPreview = !!this.booking;
    if (!hadPreview) {
      this.loading = true;
    }
    try {
      const res = await this.bookings.show(this.data.bookingId);
      this.booking = res.data || this.booking;
      this.syncAccessDraftFromBooking();
      this.syncScheduleDraftFromBooking();
      if (!this.booking) {
        this.snackbar.show(this.translate.instant('BOOK_DETAIL_NOT_FOUND'), 'error');
        this.dialogRef.close();
      }
    } catch (e: unknown) {
      if (!hadPreview) {
        this.snackbar.show(this.err(e), 'error');
        this.dialogRef.close();
      }
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  private async loadUsers(): Promise<void> {
    try {
      const page = await this.usersApi.list(200);
      this.users = page.data || [];
    } catch {
      this.users = [];
    }
  }

  private syncAccessDraftFromBooking(): void {
    const draft: BookingExtraPick[] = [];
    for (const unit of this.accessUnits) {
      if (unit.gate_id || unit.gate) {
        draft.push({
          unit_type: 'gate',
          unit_id: Number(unit.gate?.id ?? unit.gate_id),
          name: unit.gate?.name,
          typeLabel: unit.gate?.direction || unit.gate?.building?.name,
        });
        continue;
      }
      if (unit.facility_id || unit.facility) {
        draft.push({
          unit_type: 'facility',
          unit_id: Number(unit.facility?.id ?? unit.facility_id),
          name: unit.facility?.name,
          typeLabel: unit.facility?.facilitie_type?.name,
        });
        continue;
      }
      if (unit.parking_id || unit.parking) {
        draft.push({
          unit_type: 'parking',
          unit_id: Number(unit.parking?.id ?? unit.parking_id),
          name: unit.parking?.name,
          typeLabel: unit.parking?.location,
        });
      }
    }
    this.accessExtrasDraft = draft.filter((p) => Number.isFinite(p.unit_id));
  }

  private syncScheduleDraftFromBooking(): void {
    const p = this.periods[0];
    if (!p) {
      this.scheduleDraft = this.emptyScheduleDraft();
      return;
    }
    const times = this.periodTimes(p);
    this.scheduleDraft = {
      check_in_date: String(p.check_in_date || '').slice(0, 10),
      check_out_date: String(p.check_out_date || '').slice(0, 10),
      time_scheduled: !!p.time_scheduled,
      start_time: this.fmtTime(times[0]?.start_time) || '09:00',
      end_time: this.fmtTime(times[0]?.end_time) || '17:00',
      weekends_included: p.weekends_included !== false,
      gregorian_holidays_included: p.gregorian_holidays_included !== false,
      islamic_holidays_included: p.islamic_holidays_included !== false,
      excluded_weekdays: this.excludedWeekdayCodes(p),
    };
  }

  private emptyScheduleDraft(): ScheduleDraft {
    return {
      check_in_date: '',
      check_out_date: '',
      time_scheduled: false,
      start_time: '09:00',
      end_time: '17:00',
      weekends_included: true,
      gregorian_holidays_included: true,
      islamic_holidays_included: true,
      excluded_weekdays: [],
    };
  }

  private isCalendarEnded(): boolean {
    const checkout = String(this.periods[0]?.check_out_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkout)) return false;
    return checkout < new Date().toISOString().slice(0, 10);
  }

  private unitExtraKey(unit: BookingUnit): string | null {
    if (unit.gate_id || unit.gate) {
      return bookingExtraKey('gate', Number(unit.gate?.id ?? unit.gate_id));
    }
    if (unit.facility_id || unit.facility) {
      return bookingExtraKey('facility', Number(unit.facility?.id ?? unit.facility_id));
    }
    if (unit.parking_id || unit.parking) {
      return bookingExtraKey('parking', Number(unit.parking?.id ?? unit.parking_id));
    }
    return null;
  }

  private err(e: unknown): string {
    const m = (e as { error?: { message?: string } })?.error?.message;
    return typeof m === 'string' ? m : this.translate.instant('REQUEST_FAILED');
  }
}
