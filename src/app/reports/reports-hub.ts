import { CommonModule, DOCUMENT } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../services/auth.service';
import { PageSkeleton } from '../shared/page-skeleton/page-skeleton';
import { REPORT_CATALOG, ReportCatalogEntry, visibleReports } from './reports-catalog';

@Component({
  selector: 'app-reports-hub',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, PageSkeleton],
  templateUrl: './reports-hub.html',
  styleUrl: './reports-hub.css',
})
export class ReportsHub implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);

  loading = true;
  isRTL = false;
  cards: ReportCatalogEntry[] = [];

  ngOnInit(): void {
    this.isRTL =
      this.document.documentElement.getAttribute('dir') === 'rtl' ||
      this.translate.getCurrentLang() === 'ar';
    this.cards = visibleReports(this.auth);
    this.loading = false;
    this.cdr.detectChanges();
  }
}