import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../services/auth.service';
import { SnackbarService } from '../../services/snackbar.service';
import { TenantDateTimePipe } from '../../pipes/tenant-date.pipe';
import {
  LockableType,
  PropLock,
  PropertyApiService,
} from '../services/property-api.service';
import {
  PropertyEntityDialog,
  PropertyEntityDialogData,
} from '../dialogs/property-entity-dialog/property-entity-dialog';
import { LinkEntitiesToLockDialog } from '../dialogs/link-entities-to-lock-dialog/link-entities-to-lock-dialog';

type LinkedEntityRow = { type: LockableType; id: number; label: string };

type LockLogAttachment = {
  property_type: string;
  property_id: number;
  label: string;
  room_id?: number | null;
};

type LockLogPayload = {
  attachments?: LockLogAttachment[];
  target?: LockLogAttachment | null;
  lockName?: string | null;
  lockAlias?: string | null;
  passcode_name?: string | null;
  property_type?: string;
  property_id?: number;
};

type LockLogRow = {
  id: number;
  action: string;
  admin_id?: number | null;
  admin_name?: string | null;
  created_at?: string;
  before?: LockLogPayload | null;
  after?: LockLogPayload | null;
  changes?: Array<{ field: string; from?: string | null; to?: string | null }>;
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-locks-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, TenantDateTimePipe],
  templateUrl: './locks-page.html',
  styleUrl: './locks-page.css',
})
export class LocksPage implements OnInit {
  private readonly api = inject(PropertyApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  isRTL = false;
  loading = false;
  search = '';
  view: 'list' | 'linked' = 'list';
  selected: (PropLock & { linkedEntitiesCount?: number }) | null = null;
  selectedDetailTab: 'overview' | 'linked' = 'overview';

  locks: PropLock[] = [];
  filteredLocks: PropLock[] = [];

  linkedEntities: LinkedEntityRow[] = [];
  linkedLoading = false;

  lockLogOpen = false;
  lockLogLoading = false;
  lockLogRows: LockLogRow[] = [];

  private loadPromise: Promise<void> | null = null;
  private linkedLoadToken = 0;

  get stats(): { total: number; lowBattery: number; withGateway: number; linkedCount: number } {
    let lowBattery = 0;
    let withGateway = 0;
    let linkedCount = 0;
    for (const l of this.locks) {
      if (l.electricQuantity != null && l.electricQuantity < 30) lowBattery++;
      if (l.hasGateway) withGateway++;
      if (this.isLinked(l)) linkedCount++;
    }
    return {
      total: this.locks.length,
      lowBattery,
      withGateway,
      linkedCount,
    };
  }

  get linkedTabCount(): number {
    if (this.linkedEntities.length) return this.linkedEntities.length;
    if (this.selected?.linkedEntitiesCount != null) return this.selected.linkedEntitiesCount;
    if (this.selected) return this.linkCount(this.selected);
    return 0;
  }

  ngOnInit(): void {
    this.isRTL =
      this.document.documentElement.getAttribute('dir') === 'rtl' ||
      this.translate.getCurrentLang() === 'ar';
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        this.isRTL = e.lang === 'ar';
        this.cdr.detectChanges();
      });
    void this.load(true).then(() => this.applyDeepLinkLock());
  }

  private applyDeepLinkLock(): void {
    const raw = this.route.snapshot.queryParamMap.get('lockId');
    if (!raw) return;
    const id = Number(raw);
    if (!Number.isFinite(id)) return;
    const lock = this.locks.find((l) => l.id === id);
    if (lock) this.select(lock);
  }

  load(force = false): Promise<void> {
    if (!force && this.loadPromise) {
      return this.loadPromise;
    }
    this.loading = true;
    this.loadPromise = (async () => {
      try {
        this.locks = await this.api.listLocks(force);
        this.applyFilter();
        this.syncSelectedFromList();
      } catch (e: unknown) {
        this.snackbar.show(this.err(e), 'error');
      } finally {
        this.loading = false;
        this.loadPromise = null;
        this.cdr.detectChanges();
      }
    })();
    return this.loadPromise;
  }

  private syncSelectedFromList(): void {
    if (!this.selected) return;
    const fresh = this.locks.find((l) => l.id === this.selected!.id);
    if (!fresh) {
      this.selected = null;
      this.linkedEntities = [];
      return;
    }
    const count = this.selected.linkedEntitiesCount;
    this.selected = { ...fresh, linkedEntitiesCount: count ?? this.linkCount(fresh) };
  }

  private linkCount(l: PropLock): number {
    const fromApi =
      (l.buildings_count ?? 0) +
      (l.floors_count ?? 0) +
      (l.suites_count ?? 0) +
      (l.rooms_count ?? 0) +
      (l.facilities_count ?? 0) +
      (l.gates_count ?? 0) +
      (l.parkings_count ?? 0) +
      (l.elevators_count ?? 0);
    if (fromApi > 0) return fromApi;
    return (
      (l.linkedBuildings?.length ?? 0) +
      (l.linkedRooms?.length ?? 0) +
      (l.linkedFacilities?.length ?? 0)
    );
  }

  lockIsLinked(l: PropLock): boolean {
    return this.isLinked(l);
  }

  private isLinked(l: PropLock): boolean {
    return this.linkCount(l) > 0;
  }

  applyFilter(): void {
    const q = this.search.trim().toLowerCase();
    let base = this.locks;
    if (this.view === 'linked') {
      base = this.locks.filter((l) => this.isLinked(l));
    }
    if (!q) {
      this.filteredLocks = base;
      return;
    }
    this.filteredLocks = base.filter((l) =>
      [
        l.lockName,
        l.lockAlias,
        l.lockId != null ? String(l.lockId) : '',
        l.lockMac,
        String(l.id),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }

  typeLabel(type: LockableType | string): string {
    const map: Record<string, string> = {
      building: 'PROP_BUILDING',
      floor: 'PROP_FLOOR',
      suite: 'PROP_SUITE',
      room: 'PROP_ROOM',
      facility: 'PROP_FACILITY',
      gate: 'PROP_GATE',
      parking: 'PROP_PARKING',
      elevator: 'PROP_ELEVATOR',
    };
    const key = map[type];
    return key ? this.translate.instant(key) : String(type);
  }

  typeTone(type: string): string {
    switch (type) {
      case 'building':
        return 'building';
      case 'floor':
        return 'floor';
      case 'suite':
        return 'suite';
      case 'room':
        return 'room';
      case 'facility':
        return 'facility';
      case 'gate':
        return 'gate';
      case 'parking':
        return 'parking';
      case 'elevator':
        return 'elevator';
      default:
        return 'default';
    }
  }

  showList(): void {
    this.view = 'list';
    this.selectedDetailTab = 'overview';
    this.applyFilter();
  }

  showLinked(): void {
    this.view = 'linked';
    this.applyFilter();
  }

  batteryTone(qty: number | undefined): string {
    if (qty == null) return 'default';
    if (qty < 20) return 'danger';
    if (qty < 50) return 'warning';
    return 'success';
  }

  select(lock: PropLock): void {
    this.linkedLoadToken++;
    this.selected = { ...lock, linkedEntitiesCount: this.linkCount(lock) };
    this.view = 'list';
    this.selectedDetailTab = 'overview';
    this.linkedEntities = [];
    void this.loadLinkedForSelected();
  }

  setDetailTab(tab: 'overview' | 'linked'): void {
    this.selectedDetailTab = tab;
    if (tab === 'linked') {
      void this.loadLinkedForSelected();
    }
  }

  private loadLinkedForSelected(): Promise<void> {
    if (!this.selected) return Promise.resolve();
    const lockId = this.selected.id;
    const token = ++this.linkedLoadToken;
    this.linkedLoading = true;
    return (async () => {
      try {
        const full = await this.api.getLock(lockId);
        if (token !== this.linkedLoadToken || this.selected?.id !== lockId) return;
        const tree = await this.api.loadTree({ allowStale: true });
        if (token !== this.linkedLoadToken || this.selected?.id !== lockId) return;

        const out: LinkedEntityRow[] = [];

        (full.buildings || []).forEach(({ id }) => {
          const b = tree.buildings.find((x) => x.id === id);
          out.push({ type: 'building', id, label: b?.name || `Building #${id}` });
        });

        (full.floors || []).forEach(({ id }) => {
          for (const b of tree.buildings) {
            const f = (b.floors || []).find((x) => x.id === id);
            if (f) {
              out.push({
                type: 'floor',
                id,
                label: `${b.name} · ${this.translate.instant('PROP_FLOOR')} ${f.number}`,
              });
              break;
            }
          }
        });

        (full.suites || []).forEach(({ id }) => {
          for (const b of tree.buildings) {
            for (const fl of b.floors || []) {
              const s = (fl.suites || []).find((x) => x.id === id);
              if (s) {
                out.push({
                  type: 'suite',
                  id,
                  label: `${b.name} · ${this.translate.instant('PROP_SUITE')} ${s.number}`,
                });
                return;
              }
            }
          }
        });

        (full.rooms || []).forEach(({ id }) => {
          let found = false;
          for (const b of tree.buildings) {
            for (const f of b.floors || []) {
              const r = (f.rooms || []).find((x) => x.id === id);
              if (r) {
                out.push({ type: 'room', id, label: r.name || `Room ${r.number}` });
                found = true;
                break;
              }
              for (const s of f.suites || []) {
                const sr = (s.rooms || []).find((x) => x.id === id);
                if (sr) {
                  out.push({ type: 'room', id, label: sr.name || `Room ${sr.number}` });
                  found = true;
                  break;
                }
              }
              if (found) break;
            }
            if (found) break;
          }
          if (!found) {
            out.push({ type: 'room', id, label: `Room #${id}` });
          }
        });

        (full.facilities || []).forEach(({ id }) => {
          const f = tree.facilities.find((x) => x.id === id);
          out.push({ type: 'facility', id, label: f?.name || `Facility #${id}` });
        });

        (full.gates || []).forEach(({ id }) => {
          const g = tree.gates.find((x) => x.id === id);
          out.push({ type: 'gate', id, label: g?.name || `Gate #${id}` });
        });

        (full.parkings || []).forEach(({ id }) => {
          const p = tree.parkings.find((x) => x.id === id);
          out.push({ type: 'parking', id, label: p?.name || `Parking #${id}` });
        });

        (full.elevators || []).forEach(({ id }) => {
          const e = tree.elevators.find((x) => x.id === id);
          out.push({ type: 'elevator', id, label: e?.name || `Elevator #${id}` });
        });

        this.linkedEntities = out;
        if (this.selected?.id === lockId) {
          this.selected.linkedEntitiesCount = out.length;
        }
      } catch (e: unknown) {
        if (token === this.linkedLoadToken) {
          this.snackbar.show(this.err(e), 'error');
        }
      } finally {
        if (token === this.linkedLoadToken) {
          this.linkedLoading = false;
          this.cdr.detectChanges();
        }
      }
    })();
  }

  openAddLock(): void {
    const ref = this.dialog.open(PropertyEntityDialog, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      backdropClass: 'custom-backdrop',
      width: '480px',
      maxWidth: '94vw',
      data: {
        entity: 'lock',
        mode: 'add',
      } satisfies PropertyEntityDialogData,
    });
    ref.afterClosed().subscribe((saved) => {
      if (saved) void this.load(true);
    });
  }

  openEditLock(): void {
    if (!this.selected) return;
    const ref = this.dialog.open(PropertyEntityDialog, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      backdropClass: 'custom-backdrop',
      width: '480px',
      maxWidth: '94vw',
      data: {
        entity: 'lock',
        mode: 'edit',
        item: { ...this.selected },
      } satisfies PropertyEntityDialogData,
    });
    ref.afterClosed().subscribe((saved) => {
      if (saved) void this.load(true);
    });
  }

  async deleteLock(): Promise<void> {
    if (!this.selected) return;
    const ok = confirm(
      this.translate.instant('LOCKS_DELETE_CONFIRM', {
        name: this.selected.lockName || this.selected.lockAlias || `#${this.selected.id}`,
      }),
    );
    if (!ok) return;
    try {
      await this.api.deleteLock(this.selected.id);
      this.snackbar.show(this.translate.instant('LOCKS_DELETED'), 'success');
      this.selected = null;
      this.linkedEntities = [];
      await this.load(true);
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    }
  }

  async openLockLog(): Promise<void> {
    if (!this.selected) return;
    this.lockLogOpen = true;
    this.lockLogLoading = true;
    this.lockLogRows = [];
    this.cdr.detectChanges();
    try {
      const res = await this.api.lockActivityLogs(this.selected.id);
      this.lockLogRows = (res as { data?: LockLogRow[] }).data || [];
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
      this.lockLogOpen = false;
    } finally {
      this.lockLogLoading = false;
      this.cdr.detectChanges();
    }
  }

  closeLockLog(): void {
    this.lockLogOpen = false;
    this.lockLogRows = [];
  }

  lockLogActionLabel(action: string): string {
    const key = `LOCK_LOG_${action.toUpperCase()}`;
    const t = this.translate.instant(key);
    return t !== key ? t : action;
  }

  get canOpenAdminLog(): boolean {
    return this.auth.can('manage admins');
  }

  get canOpenPropertyFromLog(): boolean {
    return this.auth.canAny('manage bookings', 'view buildings', 'manage buildings');
  }

  canOpenAdmin(row: LockLogRow): boolean {
    return this.canOpenAdminLog && !!row.admin_id;
  }

  lockLogDetailLines(row: LockLogRow): string[] {
    const lines: string[] = [];
    const before = row.before;
    const after = row.after;
    const beforeList = this.formatAttachmentList(before?.attachments);
    const afterList = this.formatAttachmentList(after?.attachments);
    const target = after?.target || this.legacyTarget(after);

    switch (row.action) {
      case 'linked':
        if (target?.label) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_LINKED', { label: target.label }));
        }
        if (beforeList && beforeList !== afterList && afterList) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_FROM_TO', { from: beforeList, to: afterList }));
        } else if (!beforeList && afterList) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_NOW_AT', { list: afterList }));
        }
        break;
      case 'unlinked':
        if (target?.label) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_UNLINKED', { label: target.label }));
        }
        if (beforeList && afterList && beforeList !== afterList) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_FROM_TO', { from: beforeList, to: afterList }));
        } else if (beforeList && !afterList) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_WAS_AT', { list: beforeList }));
        }
        break;
      case 'updated':
        for (const ch of row.changes || []) {
          const fieldKey = `LOCK_LOG_FIELD_${ch.field.toUpperCase()}`;
          const fieldLabel = this.translate.instant(fieldKey);
          const fieldName = fieldLabel !== fieldKey ? fieldLabel : ch.field;
          lines.push(
            this.translate.instant('LOCK_LOG_CTX_FIELD', {
              field: fieldName,
              from: ch.from || '—',
              to: ch.to || '—',
            }),
          );
        }
        if (beforeList || afterList) {
          if (beforeList !== afterList) {
            lines.push(this.translate.instant('LOCK_LOG_CTX_FROM_TO', { from: beforeList || '—', to: afterList || '—' }));
          }
        }
        break;
      case 'deleted': {
        const name = before?.lockAlias || before?.lockName || this.selected?.lockAlias || this.selected?.lockName;
        if (name) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_DELETED_LOCK', { name }));
        }
        if (beforeList) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_WAS_AT', { list: beforeList }));
        }
        break;
      }
      case 'synced':
        if (target?.label) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_SYNCED', { label: target.label }));
        }
        if (afterList) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_NOW_AT', { list: afterList }));
        }
        break;
      case 'registered': {
        const name = after?.lockAlias || after?.lockName;
        if (name) {
          lines.push(this.translate.instant('LOCK_LOG_CTX_REGISTERED', { name }));
        }
        break;
      }
      case 'passcode_created':
      case 'passcode_updated':
      case 'passcode_deleted': {
        const name = after?.passcode_name || '—';
        const key = row.action === 'passcode_created'
          ? 'LOCK_LOG_CTX_PASSCODE_CREATED'
          : row.action === 'passcode_updated'
            ? 'LOCK_LOG_CTX_PASSCODE_UPDATED'
            : 'LOCK_LOG_CTX_PASSCODE_DELETED';
        lines.push(this.translate.instant(key, { name }));
        break;
      }
      default:
        if (target?.label) {
          lines.push(target.label);
        }
        break;
    }

    return lines;
  }

  lockLogAttachmentLinks(row: LockLogRow): LockLogAttachment[] {
    const map = new Map<string, LockLogAttachment>();
    const add = (att?: LockLogAttachment | null) => {
      if (!att?.property_id || !att.property_type) return;
      map.set(`${att.property_type}:${att.property_id}`, att);
    };
    const payload = row.after || row.before;
    (payload?.attachments || []).forEach(add);
    add(payload?.target);
    add(this.legacyTarget(row.after));
    add(this.legacyTarget(row.before));
    return [...map.values()];
  }

  async goToAdmin(adminId: number): Promise<void> {
    if (!this.canOpenAdminLog) return;
    this.closeLockLog();
    await this.router.navigate(['/Admins'], { queryParams: { adminId } });
  }

  async goToAttachment(att: LockLogAttachment): Promise<void> {
    if (!this.canOpenPropertyFromLog) return;
    this.closeLockLog();
    const roomId = att.room_id || (att.property_type === 'room' ? att.property_id : 0);
    if (roomId) {
      await this.router.navigate(['/RoomStatus', roomId]);
      return;
    }
    await this.router.navigate(['/Property'], {
      queryParams: { type: att.property_type, id: att.property_id },
    });
  }

  private formatAttachmentList(list?: LockLogAttachment[]): string {
    if (!list?.length) return '';
    return list.map((a) => a.label).join(' · ');
  }

  private legacyTarget(payload?: LockLogPayload | null): LockLogAttachment | null {
    if (!payload?.property_type || !payload.property_id) return null;
    return {
      property_type: payload.property_type,
      property_id: payload.property_id,
      label: `#${payload.property_id}`,
    };
  }

  openLinkEntities(): void {
    if (!this.selected) return;
    const lockId = this.selected.id;
    const ref = this.dialog.open(LinkEntitiesToLockDialog, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      backdropClass: 'custom-backdrop',
      width: '520px',
      maxWidth: '94vw',
      data: { lockId },
    });
    ref.afterClosed().subscribe((saved) => {
      if (!saved) return;
      void this.load(true).then(() => {
        if (this.selected?.id === lockId) {
          this.linkedEntities = [];
          void this.loadLinkedForSelected();
        }
      });
    });
  }

  async unlinkEntity(entity: { type: LockableType; id: number }): Promise<void> {
    if (!this.selected) return;
    try {
      await this.api.unlinkLock(entity.type, entity.id, this.selected.id);
      this.snackbar.show(this.translate.instant('LOCKS_UNLINKED'), 'success');
      await this.load(true);
      if (this.selected) {
        this.linkedEntities = [];
        await this.loadLinkedForSelected();
      }
    } catch (e: unknown) {
      this.snackbar.show(this.err(e), 'error');
    }
  }

  private t(key: string): string {
    return this.translate.instant(key);
  }

  private err(e: unknown): string {
    const m = (e as { error?: { message?: string } })?.error?.message;
    return typeof m === 'string' ? m : this.t('REQUEST_FAILED');
  }

  trackLock(_: number, l: PropLock): number {
    return l.id;
  }
}
