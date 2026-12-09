import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { LocaleService } from './locale.service';
import { SnackbarService } from './snackbar.service';
import { TranslateService } from '@ngx-translate/core';

@Injectable({ providedIn: 'root' })
export class ReportExportService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly snackbar = inject(SnackbarService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LocaleService);

  async download(url: string, filename: string): Promise<void> {
    const token = this.auth.getToken();
    if (!token) {
      return;
    }
    try {
      const blob = await firstValueFrom(
        this.http.get(url, {
          responseType: 'blob',
          headers: { Authorization: `Bearer ${token}` },
        }),
      );
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objectUrl);
    } catch {
      this.snackbar.show(this.translate.instant('RPT_EXPORT_FAILED'), 'error');
    }
  }

  withLang(params: Record<string, string | number | undefined | null>): string {
    const qs = new URLSearchParams();
    qs.set('lang', this.locale.lang());
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        qs.set(key, String(value));
      }
    });
    return qs.toString();
  }

  exportUrl(base: string, format: 'pdf' | 'csv' | 'xlsx', params: Record<string, string | number | undefined | null>): string {
    const qs = this.withLang(params);
    return `${base}/export.${format}?${qs}`;
  }
}