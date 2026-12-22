import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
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
import { PageSkeleton } from '../shared/page-skeleton/page-skeleton';
import { maintenanceLocationText, maintenancePriorityKey, maintenanceStatusKey } from './maintenance-ui';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-maintenance-detail-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterLink, PageSkeleton],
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
  lightboxUrl: string | null = null;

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
    const url = this.photoUrls[photo.id];
    if (url) {
      this.lightboxUrl = url;
    }
  }

  closeLightbox(): void {
    this.lightboxUrl = null;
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
