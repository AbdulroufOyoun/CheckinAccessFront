import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom, Subject } from 'rxjs';
import { distinctUntilChanged, map, takeUntil } from 'rxjs/operators';
import { DoorUnlockRecord, DoorUnlockService } from '../services/door-unlock.service';
import { SnackbarService } from '../services/snackbar.service';
import { PageSkeleton } from '../shared/page-skeleton/page-skeleton';
import { AuthService } from '../services/auth.service';
import { Apiendpointd } from '../apiEndpoints';
import { LocaleService } from '../services/locale.service';
import { TenantDateTimePipe } from '../pipes/tenant-date.pipe';

const ALLOWED_PER_PAGE = [20, 50] as const;

function normalizePerPage(raw: string | null): number {
  const n = Number(raw);
  return (ALLOWED_PER_PAGE as readonly number[]).includes(n) ? n : 20;
}

function normalizePage(raw: string | null): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-reports',
  imports: [CommonModule, FormsModule, TranslateModule, PageSkeleton, TenantDateTimePipe, RouterLink],
  templateUrl: './reports.html',
  styleUrl: './reports.css',
})
export class Reports implements OnInit, OnDestroy {
  private readonly api = inject(DoorUnlockService);
  private readonly http = inject(HttpClient);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly auth = inject(AuthService);
  private readonly locale = inject(LocaleService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy$ = new Subject<void>();

  pageLoading = true;
  tableLoading = false;
  pdfLoading = false;
  excelLoading = false;
  records: DoorUnlockRecord[] = [];
  total = 0;
  currentPage = 1;
  lastPage = 1;
  pageFrom = 0;
  pageTo = 0;
  perPage = 20;
  start = '';
  end = '';

  readonly perPageOptions = ALLOWED_PER_PAGE;

  get canLinkRoom(): boolean {
    return this.auth.canAny('manage bookings', 'view buildings', 'manage buildings');
  }

  get canLinkUser(): boolean {
    return this.auth.can('manage users');
  }

  private initialLoadDone = false;
  private loadSeq = 0;

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    this.route.queryParamMap
      .pipe(
        map((params) => ({
          page: normalizePage(params.get('page')),
          perPage: normalizePerPage(params.get('per_page')),
          start: (params.get('start') ?? '').trim(),
          end: (params.get('end') ?? '').trim(),
        })),
        distinctUntilChanged(
          (a, b) =>
            a.page === b.page &&
            a.perPage === b.perPage &&
            a.start === b.start &&
            a.end === b.end,
        ),
        takeUntil(this.destroy$),
      )
      .subscribe((q) => {
        this.currentPage = q.page;
        this.perPage = q.perPage;
        this.start = q.start;
        this.end = q.end;
        void this.fetchPage(!this.initialLoadDone);
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  applyFilters(): void {
    this.pushQuery({ page: 1, start: this.start || null, end: this.end || null });
  }

  setPerPage(size: number): void {
    const next = normalizePerPage(String(size));
    if (next === this.perPage) return;
    this.pushQuery({ page: 1, per_page: next });
  }

  goToPage(page: number): void {
    const next = Math.min(Math.max(page, 1), this.lastPage || 1);
    if (next === this.currentPage) return;
    this.pushQuery({ page: next });
  }

  private pushQuery(patch: Record<string, string | number | null>): void {
    const current = this.route.snapshot.queryParamMap;
    const next: Record<string, string | number | null> = {
      page: normalizePage(current.get('page')),
      per_page: normalizePerPage(current.get('per_page')),
      start: current.get('start'),
      end: current.get('end'),
      ...patch,
    };
    if (next['page'] === 1) {
      next['page'] = null;
    }
    if (next['per_page'] === 20) {
      next['per_page'] = null;
    }
    if (next['start'] === '' || next['start'] == null) {
      next['start'] = null;
    }
    if (next['end'] === '' || next['end'] == null) {
      next['end'] = null;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: next,
      queryParamsHandling: 'merge',
      replaceUrl: (patch['page'] ?? this.currentPage) === 1,
    });
  }

  private async fetchPage(initial: boolean): Promise<void> {
    const seq = ++this.loadSeq;
    if (initial) {
      this.pageLoading = true;
    } else {
      this.tableLoading = true;
    }
    this.cdr.detectChanges();

    try {
      const page = await this.api.list({
        start: this.start || undefined,
        end: this.end || undefined,
        page: this.currentPage,
        per_page: this.perPage,
      });
      if (seq !== this.loadSeq) return;

      this.records = page.data || [];
      this.total = page.total ?? this.records.length;
      this.currentPage = page.current_page ?? this.currentPage;
      this.lastPage = Math.max(page.last_page ?? 1, 1);
      this.pageFrom =
        page.from ?? (this.records.length ? (this.currentPage - 1) * this.perPage + 1 : 0);
      this.pageTo = page.to ?? (this.records.length ? this.pageFrom + this.records.length - 1 : 0);
    } catch (e: unknown) {
      if (seq !== this.loadSeq) return;
      this.records = [];
      this.total = 0;
      const msg =
        e && typeof e === 'object' && 'message' in e
          ? String((e as { message: string }).message)
          : this.translate.instant('REP_LOAD_FAILED');
      this.snackbar.show(msg, 'error');
    } finally {
      if (seq === this.loadSeq) {
        this.pageLoading = false;
        this.tableLoading = false;
        this.initialLoadDone = true;
        this.cdr.detectChanges();
      }
    }
  }

  async downloadPdf(): Promise<void> {
    const lang = this.locale.lang();
    const url = Apiendpointd.doorUnlockHistoryPdf(this.start || undefined, this.end || undefined, lang);
    await this.downloadExport(
      url,
      `door-unlock-${new Date().toISOString().slice(0, 10)}.pdf`,
      'REP_PDF_FAILED',
      'pdf',
    );
  }

  async downloadExcel(): Promise<void> {
    const lang = this.locale.lang();
    const url = Apiendpointd.doorUnlockHistorySpreadsheet(
      this.start || undefined,
      this.end || undefined,
      lang,
    );
    await this.downloadExport(
      url,
      `door-unlock-${new Date().toISOString().slice(0, 10)}.csv`,
      'REP_EXCEL_FAILED',
      'excel',
    );
  }

  private async downloadExport(
    url: string,
    filename: string,
    failKey: string,
    kind: 'pdf' | 'excel',
  ): Promise<void> {
    const token = this.auth.getToken();
    if (!token) {
      return;
    }
    if (kind === 'pdf') {
      this.pdfLoading = true;
    } else {
      this.excelLoading = true;
    }
    this.cdr.detectChanges();
    try {
      const blob = await firstValueFrom(
        this.http.get(url, {
          responseType: 'blob',
          headers: { Authorization: `Bearer ${token}` },
          observe: 'response',
        }),
      );
      const body = blob.body;
      if (!body || body.size === 0) {
        throw new Error('empty');
      }
      const type = body.type || blob.headers.get('Content-Type') || '';
      if (type.includes('json') || type.includes('text/html')) {
        const text = await body.text();
        try {
          const parsed = JSON.parse(text) as { message?: string };
          throw new Error(typeof parsed.message === 'string' ? parsed.message : failKey);
        } catch {
          throw new Error(failKey);
        }
      }
      const objectUrl = URL.createObjectURL(body);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objectUrl);
    } catch (e: unknown) {
      const msg =
        e instanceof Error && e.message && e.message !== 'empty' && !e.message.includes('REP_')
          ? e.message
          : this.translate.instant(failKey);
      this.snackbar.show(msg, 'error');
    } finally {
      if (kind === 'pdf') {
        this.pdfLoading = false;
      } else {
        this.excelLoading = false;
      }
      this.cdr.detectChanges();
    }
  }
}