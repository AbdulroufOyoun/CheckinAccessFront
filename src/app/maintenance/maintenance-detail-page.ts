import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { CommonModule, DOCUMENT, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import {
  MaintenancePhoto,
  MaintenanceRequestRow,
  MaintenanceService,
  MaintenanceStatus,
} from '../services/maintenance.service';
import { SnackbarService } from '../services/snackbar.service';
import { TenantDateTimeService } from '../services/tenant-date-time.service';
import { AttachToBodyDirective } from '../shared/attach-to-body.directive';
import { PageSkeleton } from '../shared/page-skeleton/page-skeleton';
import { LocaleService } from '../services/locale.service';
import { Apiendpointd } from '../apiEndpoints';
import { maintenanceLocationText, maintenancePriorityKey, maintenanceStatusKey } from './maintenance-ui';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-maintenance-detail-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterLink, PageSkeleton, AttachToBodyDirective],
  templateUrl: './maintenance-detail-page.html',
  styleUrls: [
    '../layout/reservations-page-component/reservations-page-component.css',
    './maintenance.css',
  ],
})
export class MaintenanceDetailPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly api = inject(MaintenanceService);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);
  private readonly tenantDateTime = inject(TenantDateTimeService);
  private readonly locale = inject(LocaleService);

  readonly statusKey = maintenanceStatusKey;
  readonly priorityKey = maintenancePriorityKey;
  readonly locationText = maintenanceLocationText;

  isRTL = false;
  loading = true;
  notFound = false;
  saving = false;
  request: MaintenanceRequestRow | null = null;

  nextStatus: MaintenanceStatus | null = null;
  adminNote = '';

  photoUrls: Record<number, string> = {};
  lightboxPhoto: MaintenancePhoto | null = null;
  exporting = false;
  downloadingPhoto = false;

  private requestId = 0;
  private sub?: Subscription;
  private langSub?: Subscription;

  ngOnInit(): void {
    this.isRTL =
      this.document.documentElement.getAttribute('dir') === 'rtl' ||
      this.translate.getCurrentLang() === 'ar';
    this.langSub = this.translate.onLangChange.subscribe((e) => {
      this.isRTL = e.lang === 'ar';
      this.cdr.detectChanges();
    });
    this.sub = this.route.paramMap.subscribe((params) => {
      this.requestId = Number(params.get('id') || 0);
      void this.load();
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.langSub?.unsubscribe();
    this.revokePhotoUrls();
  }

  goBack(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      void this.router.navigate(['/Maintenance']);
    }
  }

  formatDateTime(value: string | null | undefined): string {
    return value ? this.tenantDateTime.formatDateTime(value) : '—';
  }

  selectNext(status: MaintenanceStatus): void {
    this.nextStatus = this.nextStatus === status ? null : status;
  }

  openPhoto(photo: MaintenancePhoto): void {
    if (this.photoUrls[photo.id]) {
      this.lightboxPhoto = photo;
    }
  }

  closeLightbox(): void {
    this.lightboxPhoto = null;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeLightbox();
  }

  @HostListener('document:keydown.arrowright')
  onNextPhoto(): void {
    this.stepPhoto(this.isRTL ? -1 : 1);
  }

  @HostListener('document:keydown.arrowleft')
  onPrevPhoto(): void {
    this.stepPhoto(this.isRTL ? 1 : -1);
  }

  stepPhoto(delta: number): void {
    const photos = this.request?.photos ?? [];
    if (!this.lightboxPhoto || photos.length < 2) return;
    const index = photos.findIndex((photo) => photo.id === this.lightboxPhoto?.id);
    const next = photos[(index + delta + photos.length) % photos.length];
    if (next && this.photoUrls[next.id]) {
      this.lightboxPhoto = next;
    }
  }

  async downloadPhoto(photo: MaintenancePhoto | null = this.lightboxPhoto): Promise<void> {
    if (!photo || this.downloadingPhoto) return;
    this.downloadingPhoto = true;
    this.cdr.detectChanges();
    try {
      const name = `${this.request?.reference || 'maintenance'}-photo-${photo.id}.webp`;
      await this.api.downloadBlob(`${photo.url}${photo.url.includes('?') ? '&' : '?'}download=1`, name);
    } catch {
      this.snackbar.show(this.translate.instant('MNT_DOWNLOAD_FAILED'), 'error');
    } finally {
      this.downloadingPhoto = false;
      this.cdr.detectChanges();
    }
  }

  async exportPdf(): Promise<void> {
    if (!this.request || this.exporting) return;
    this.exporting = true;
    this.cdr.detectChanges();
    try {
      const lang = this.locale.lang();
      await this.api.downloadBlob(
        Apiendpointd.maintenanceRequestPdf(this.request.id, lang),
        `${this.request.reference || 'maintenance-' + this.request.id}.pdf`,
      );
    } catch {
      this.snackbar.show(this.translate.instant('MNT_EXPORT_FAILED'), 'error');
    } finally {
      this.exporting = false;
      this.cdr.detectChanges();
    }
  }

  async saveStatus(): Promise<void> {
    if (!this.request || !this.nextStatus || this.saving) return;
    this.saving = true;
    this.cdr.detectChanges();
    try {
      const res = await this.api.updateStatus(this.request.id, this.nextStatus, this.adminNote);
      if (res.data) {
        this.request = res.data;
      }
      this.nextStatus = null;
      this.adminNote = '';
      this.snackbar.show(this.translate.instant('MNT_STATUS_UPDATED'), 'success');
    } catch (e: unknown) {
      const m = (e as { error?: { message?: string } })?.error?.message;
      this.snackbar.show(typeof m === 'string' ? m : this.translate.instant('REQUEST_FAILED'), 'error');
      void this.load();
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  private async load(): Promise<void> {
    if (!this.requestId) {
      this.loading = false;
      this.notFound = true;
      this.cdr.detectChanges();
      return;
    }
    this.loading = true;
    this.notFound = false;
    this.cdr.detectChanges();
    try {
      const res = await this.api.show(this.requestId);
      this.request = res.data ?? null;
      this.notFound = !this.request;
      if (this.request) {
        void this.loadPhotos(this.request.photos ?? []);
      }
    } catch {
      this.request = null;
      this.notFound = true;
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  private async loadPhotos(photos: MaintenancePhoto[]): Promise<void> {
    this.revokePhotoUrls();
    await Promise.all(
      photos.map(async (photo) => {
        try {
          this.photoUrls[photo.id] = await this.api.photoObjectUrl(photo.url);
          this.cdr.detectChanges();
        } catch {
          // Leave placeholder for photos that fail to load.
        }
      }),
    );
  }

  private revokePhotoUrls(): void {
    for (const url of Object.values(this.photoUrls)) {
      URL.revokeObjectURL(url);
    }
    this.photoUrls = {};
  }
}
