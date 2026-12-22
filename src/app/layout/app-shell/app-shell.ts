import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DOCUMENT,
  ElementRef,
  HostListener,
  Inject,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  inject,
} from '@angular/core';
import { isPlatformBrowser, CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { LocaleService } from '../../services/locale.service';
import { User } from '../../model/User';
import { firstValueFrom, Subscription } from 'rxjs';
import { ChangePassword } from '../../dialog/change-password/change-password';
import { ConfirmDialog } from '../../dialog/confirm-dialog/confirm-dialog';
import { TenantUser, UsersService } from '../../services/users.service';
import { MaintenanceService } from '../../services/maintenance.service';
import { RealtimeService } from '../../services/realtime.service';
import {
  NAV_SEARCH_PAGE_META,
  classifyNavQuery,
  isNavIntentQuery,
  pageMatchesNavQuery,
  type NavSearchPage,
} from './nav-search';
import { MobileLayoutService } from '../mobile-layout.service';
import { DialogMobileService } from '../../services/dialog-mobile.service';
import { TenantCustomizationService } from '../../services/tenant-customization.service';
import { applyNavigationCustomization } from '../../services/tenant-nav.util';
import { LanguageToggle } from '../../shared/language-toggle/language-toggle';
import {
  LocksAlertsService,
  LowBatteryLockItem,
} from '../../services/locks-alerts.service';
import { visibleReports } from '../../reports/reports-catalog';

type NavIcon =
  | 'dashboard'
  | 'reservations'
  | 'room-status'
  | 'holidays'
  | 'durations'
  | 'facilities'
  | 'reports'
  | 'subjects'
  | 'sections'
  | 'schedule'
  | 'enrollments'
  | 'edu-reports'
  | 'users'
  | 'admins'
  | 'roles'
  | 'locks'
  | 'events'
  | 'trash'
  | 'maintenance';

interface NavItem {
  labelKey: string;
  route: string;
  visible: boolean;
  icon: NavIcon;
}

interface NavSection {
  id: string;
  labelKey: string;
  items: NavItem[];
}

interface NavSearchHit {
  kind: 'page' | 'user' | 'action';
  key: string;
  label: string;
  hint?: string;
  initials?: string;
  route: (string | number)[];
  queryParams?: Record<string, string>;
}

@Component({
  selector: 'app-app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    CommonModule,
    FormsModule,
    RouterLink,
    RouterLinkActive,
    TranslateModule,
    LanguageToggle,
  ],
  templateUrl: './app-shell.html',
  styleUrls: ['./app-shell.css', './app-shell-mobile.css'],
})
export class AppShell implements OnInit, OnDestroy {
  private readonly dialogMobile = inject(DialogMobileService);
  private readonly usersApi = inject(UsersService);
  private readonly realtime = inject(RealtimeService);
  private readonly locale = inject(LocaleService);
  private readonly locksAlerts = inject(LocksAlertsService);
  readonly maintenance = inject(MaintenanceService);
  readonly tenantCustomization = inject(TenantCustomizationService);
  readonly mobileLayout = inject(MobileLayoutService);

  showWelcomeBanner = false;
  welcomeTitle = '';
  welcomeBody = '';
  welcomeStyle: 'info' | 'success' | 'warning' = 'info';
  showEstablishmentPendingBanner = false;
  routeNavigating = false;
  navSections: NavSection[] = [];

  @ViewChild('navSearchInput') navSearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('navSearchResults') navSearchResults?: ElementRef<HTMLElement>;

  sidebarOpen = true;
  userMenuOpen = false;
  batteryNotifOpen = false;
  lowBatteryItems: LowBatteryLockItem[] = [];
  lowBatteryCount = 0;
  lowBatteryLoading = false;
  isRTL = false;
  currentLang: 'ar' | 'en' = 'en';
  activePage = '';
  user: User | null = null;

  searchQuery = '';
  searchOpen = false;
  searchLoading = false;
  searchActiveIndex = 0;
  pageHits: NavSearchHit[] = [];
  userHits: NavSearchHit[] = [];
  actionHits: NavSearchHit[] = [];

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchGen = 0;
  private batteryPollTimer: ReturnType<typeof setInterval> | null = null;
  private batteryLiveSub: Subscription | null = null;
  private navProgressTimer: ReturnType<typeof setTimeout> | null = null;
  private routerEventsSub: Subscription | null = null;

  constructor(
    public router: Router,
    private translate: TranslateService,
    @Inject(DOCUMENT) private document: Document,
    private cdr: ChangeDetectorRef,
    private auth: AuthService,
    @Inject(PLATFORM_ID) private platformId: object,
  ) {
    this.syncLocaleUi();
    this.refreshNavSections();
  }

  private buildNavSections(): NavSection[] {
    const sections: NavSection[] = [
      {
        id: 'overview',
        labelKey: 'NAV_SECTION_OVERVIEW',
        items: [
          { labelKey: 'DASHBOARD', route: '/Dashboard', icon: 'dashboard', visible: true },
          {
            labelKey: 'DUR_NAV',
            route: '/Durations',
            icon: 'durations',
            visible:
              (this.auth.hasModule('property') && this.auth.can('manage bookings')) ||
              (this.auth.hasModule('education') && this.auth.can('manage education')),
          },
        ],
      },
      {
        id: 'property',
        labelKey: 'NAV_SECTION_PROPERTY',
        items: [
          {
            labelKey: 'RESERVATIONS',
            route: '/Reservations',
            icon: 'reservations',
            visible: this.canProperty('manage bookings'),
          },
          {
            labelKey: 'BOOK_VIEW_DELETED',
            route: '/Reservations/Deleted',
            icon: 'trash',
            visible: this.canProperty('manage bookings'),
          },
          {
            labelKey: 'ROOM_STATUS_NAV',
            route: '/RoomStatus',
            icon: 'room-status',
            visible: this.canProperty('manage bookings', 'view buildings', 'manage buildings'),
          },
          {
            labelKey: 'HOL_NAV',
            route: '/Holidays',
            icon: 'holidays',
            visible: this.canProperty('manage bookings'),
          },
          {
            labelKey: 'BOOK_SC_NAV',
            route: '/BookingScenarios',
            icon: 'reservations',
            visible: this.canProperty('manage bookings'),
          },
          {
            labelKey: 'PROP_NAV',
            route: '/Property',
            icon: 'facilities',
            visible: this.canProperty(
              'manage buildings',
              'view buildings',
              'manage rooms',
              'view rooms',
              'manage compounds',
              'view compounds',
            ),
          },
          {
            labelKey: 'LOCKS_NAV',
            route: '/Locks',
            icon: 'locks',
            visible: this.canProperty('manage locks'),
          },
          {
            labelKey: 'REPORTS',
            route: '/Reports',
            icon: 'reports',
            visible: this.canSeeReportsHub(),
          },
        ],
      },
      {
        id: 'education',
        labelKey: 'NAV_SECTION_EDUCATION',
        items: [
          {
            labelKey: 'EDU_SUBJECTS',
            route: '/Education/Subjects',
            icon: 'subjects',
            visible: this.auth.hasModule('education') && this.auth.can('manage education'),
          },
          {
            labelKey: 'EDU_SECTIONS',
            route: '/Education/Sections',
            icon: 'sections',
            visible: this.auth.hasModule('education') && this.auth.can('manage education'),
          },
          {
            labelKey: 'EDU_SCHEDULE',
            route: '/Education/Schedule',
            icon: 'schedule',
            visible: this.auth.hasModule('education') && this.auth.can('manage education'),
          },
          {
            labelKey: 'EDU_ENROLLMENTS',
            route: '/Education/Enrollments',
            icon: 'enrollments',
            visible: this.auth.hasModule('education') && this.auth.can('manage enrollments'),
          },
          {
            labelKey: 'EDU_TERMS',
            route: '/Education/Terms',
            icon: 'schedule',
            visible: this.auth.hasModule('education') && this.auth.can('manage education'),
          },
          {
            labelKey: 'EDU_ENROLLMENT_HISTORY',
            route: '/Education/EnrollmentHistory',
            icon: 'edu-reports',
            visible: this.auth.hasModule('education') && this.auth.can('manage enrollments'),
          },
          {
            labelKey: 'EDU_EVENTS',
            route: '/Education/Events',
            icon: 'events',
            visible: this.auth.hasModule('education') && this.auth.can('manage events'),
          },
          {
            labelKey: 'EDU_REPORTS',
            route: '/Education/Reports',
            icon: 'edu-reports',
            visible: this.auth.hasModule('education') && this.auth.can('view education reports'),
          },
        ],
      },
      {
        id: 'admin',
        labelKey: 'NAV_SECTION_ADMIN',
        items: [
          {
            labelKey: 'USERS',
            route: '/Users',
            icon: 'users',
            visible: this.auth.can('manage users'),
          },
          {
            labelKey: 'MNT_NAV',
            route: '/Maintenance',
            icon: 'maintenance',
            visible: this.auth.can('manage maintenance'),
          },
          {
            labelKey: 'COMPOUND_ACCESS_NAV',
            route: '/CompoundAccess',
            icon: 'locks',
            visible: this.canShowCompoundAccess(),
          },
          {
            labelKey: 'ADMINS',
            route: '/Admins',
            icon: 'admins',
            visible: this.auth.can('manage admins'),
          },
          {
            labelKey: 'ROLES_PERMISSIONS',
            route: '/Roles',
            icon: 'roles',
            visible: this.auth.can('manage roles'),
          },
        ],
      },
    ];

    return applyNavigationCustomization(
      sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => item.visible),
      }))
      .filter((section) => section.items.length > 0),
      this.tenantCustomization.navigationSettings()?.items,
    );
  }

  private refreshNavSections(): void {
    this.navSections = this.buildNavSections();
  }

  ngOnInit(): void {
    this.routerEventsSub = this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        if (this.navProgressTimer) clearTimeout(this.navProgressTimer);
        this.navProgressTimer = setTimeout(() => {
          this.routeNavigating = true;
          this.cdr.markForCheck();
        }, 80);
        return;
      }
      if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        if (this.navProgressTimer) {
          clearTimeout(this.navProgressTimer);
          this.navProgressTimer = null;
        }
        this.routeNavigating = false;
        this.cdr.markForCheck();
      }
    });
    this.translate.onLangChange.subscribe((event) => {
      const lang = event.lang === 'ar' ? 'ar' : 'en';
      this.currentLang = lang;
      this.isRTL = lang === 'ar';
      this.activePage = this.translate.instant('DASHBOARD');
      this.document.title = `${this.activePage} - CheckinAccess`;
      if (this.searchQuery.trim()) {
        this.refreshPageHits(this.searchQuery);
      }
      this.cdr.detectChanges();
    });

    this.user = this.auth.getUser();

    if (isPlatformBrowser(this.platformId)) {
      void this.auth.ensureMe().then((user) => {
        this.user = user;
        this.refreshNavSections();
        this.connectRealtime(user);
        if (this.auth.can('manage maintenance')) {
          this.maintenance.refreshPendingCount();
        }
        void this.tenantCustomization.loadSettings().then(() => {
          this.refreshNavSections();
          this.syncWelcomeBanner(user);
          this.syncEstablishmentPendingBanner(user);
          this.cdr.detectChanges();
        });
        this.startBatteryAlertsPolling();
        this.cdr.detectChanges();
      }).catch(() => {
        // Keep cached session user if /me fails briefly.
        this.connectRealtime(this.user);
      });
    }
  }

  private connectRealtime(user: User | null): void {
    const tenantId = user?.tenant_id != null ? String(user.tenant_id) : '';
    if (tenantId) {
      this.realtime.connect(tenantId);
      return;
    }
    void this.auth.refreshMe(true).then((fresh) => {
      this.user = fresh;
      this.refreshNavSections();
      if (fresh.tenant_id != null) {
        this.realtime.connect(String(fresh.tenant_id));
      }
      this.cdr.detectChanges();
    }).catch(() => undefined);
  }

  ngOnDestroy(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.batteryPollTimer) clearInterval(this.batteryPollTimer);
    this.batteryLiveSub?.unsubscribe();
    if (this.navProgressTimer) clearTimeout(this.navProgressTimer);
    this.routerEventsSub?.unsubscribe();
    this.realtime.disconnect();
  }

  get searchHits(): NavSearchHit[] {
    return [...this.actionHits, ...this.pageHits, ...this.userHits];
  }

  get searchHasQuery(): boolean {
    return this.searchQuery.trim().length > 0;
  }

  onSearchFocus(): void {
    this.userMenuOpen = false;
    if (this.searchHasQuery) {
      this.searchOpen = true;
    }
  }

  onSearchQueryChange(): void {
    this.userMenuOpen = false;
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const q = this.searchQuery.trim();
    if (!q) {
      this.searchGen += 1;
      this.searchOpen = false;
      this.searchLoading = false;
      this.pageHits = [];
      this.userHits = [];
      this.actionHits = [];
      this.searchActiveIndex = 0;
      return;
    }
    this.searchOpen = true;
    this.refreshPageHits(q);
    this.searchTimer = setTimeout(() => void this.searchUsers(q), 280);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    const hits = this.searchHits;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeSearch(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!hits.length) return;
      this.searchOpen = true;
      this.searchActiveIndex = (this.searchActiveIndex + 1) % hits.length;
      this.scrollActiveSearchHitIntoView();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!hits.length) return;
      this.searchOpen = true;
      this.searchActiveIndex = (this.searchActiveIndex - 1 + hits.length) % hits.length;
      this.scrollActiveSearchHitIntoView();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const hit = hits[this.searchActiveIndex] ?? hits[0];
      if (hit) this.goToHit(hit);
    }
  }

  isSearchHitActive(hit: NavSearchHit): boolean {
    return this.searchHits[this.searchActiveIndex]?.key === hit.key;
  }

  private scrollActiveSearchHitIntoView(): void {
    this.cdr.detectChanges();
    const active = this.navSearchResults?.nativeElement.querySelector(
      '.navbar__search-item--active',
    );
    active?.scrollIntoView({ block: 'nearest' });
  }

  goToHit(hit: NavSearchHit): void {
    this.closeSearch(true);
    this.searchQuery = '';
    this.pageHits = [];
    this.userHits = [];
    this.actionHits = [];
    void this.router.navigate(hit.route, hit.queryParams ? { queryParams: hit.queryParams } : undefined);
  }

  closeSearch(blur = false): void {
    this.searchOpen = false;
    this.searchLoading = false;
    if (blur) {
      this.navSearchInput?.nativeElement.blur();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.navbar__search')) {
      this.closeSearch();
    }
    if (!target?.closest('.navbar__user-wrapper')) {
      this.userMenuOpen = false;
    }
    if (!target?.closest('.navbar__notif-wrapper')) {
      this.batteryNotifOpen = false;
    }
  }

  @HostListener('document:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.mobileLayout.drawerOpen() || this.mobileLayout.moreSheetOpen() || this.mobileLayout.searchSheetOpen()) {
        this.mobileLayout.closeAllOverlays();
        return;
      }
    }
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'TEXTAREA') return;
    event.preventDefault();
    this.navSearchInput?.nativeElement.focus();
    this.navSearchInput?.nativeElement.select();
  }

  private refreshPageHits(raw: string): void {
    const pages: NavSearchPage[] = this.navSections.flatMap((section) =>
      section.items.map((item) => ({
        route: item.route,
        label: this.tenantCustomization.label(item.labelKey),
        hint: this.tenantCustomization.label(section.labelKey),
        meta: NAV_SEARCH_PAGE_META[item.route] ?? { aliases: [], capabilities: [] },
      })),
    );
    pages.push({
      route: '/Settings',
      label: this.tenantCustomization.label('SETTINGS'),
      hint: this.tenantCustomization.label('NAV_SECTION_ADMIN'),
      meta: NAV_SEARCH_PAGE_META['/Settings'],
    });

    const matched = pages.filter((page) => pageMatchesNavQuery(page, raw));
    const seenRoutes = new Set<string>();
    this.pageHits = matched.flatMap((page) => {
      if (seenRoutes.has(page.route)) {
        return [];
      }
      seenRoutes.add(page.route);
      return [{
        kind: 'page' as const,
        key: `page:${page.route}`,
        label: page.label,
        hint: page.hint,
        route: [page.route],
      }];
    });

    this.actionHits = [];
    const intent = classifyNavQuery(raw);
    if (intent.add) {
      for (const page of matched) {
        const addRoute = page.meta.addRoute;
        if (!page.meta.capabilities.includes('add') || !addRoute || addRoute === page.route) {
          continue;
        }
        this.actionHits.push({
          kind: 'action',
          key: `action:add:${page.route}`,
          label: this.translate.instant('NAV_SEARCH_ADD_ON', { page: page.label }),
          hint: page.label,
          route: [addRoute],
        });
      }
    } else if (raw.trim().length >= 2 && !matched.length && !intent.edit) {
      if (this.auth.can('manage users')) {
        this.actionHits.push({
          kind: 'action',
          key: `action:users:${raw.trim().toLowerCase()}`,
          label: this.translate.instant('NAV_SEARCH_USERS_FOR', { q: raw.trim() }),
          hint: this.translate.instant('USERS'),
          route: ['/Users'],
          queryParams: { q: raw.trim() },
        });
      }
      if (this.canProperty('manage bookings')) {
        this.actionHits.push({
          kind: 'action',
          key: `action:bookings:${raw.trim().toLowerCase()}`,
          label: this.translate.instant('NAV_SEARCH_BOOKINGS_FOR', { q: raw.trim() }),
          hint: this.translate.instant('RESERVATIONS'),
          route: ['/Reservations'],
          queryParams: { q: raw.trim() },
        });
      }
    }
    this.clampActiveIndex();
  }

  private async searchUsers(raw: string): Promise<void> {
    const q = raw.trim();
    if (q.length < 2 || !this.auth.can('manage users') || isNavIntentQuery(q) || this.pageHits.length) {
      this.searchGen += 1;
      this.userHits = [];
      this.searchLoading = false;
      this.clampActiveIndex();
      this.cdr.detectChanges();
      return;
    }

    const gen = ++this.searchGen;
    this.searchLoading = true;
    this.cdr.detectChanges();
    try {
      const page = await this.usersApi.searchByName(q, 8);
      if (gen !== this.searchGen) return;
      const rows = Array.isArray(page.data) ? page.data : [];
      this.userHits = rows.slice(0, 6).map((user) => this.toUserHit(user));
    } catch {
      if (gen !== this.searchGen) return;
      this.userHits = [];
    } finally {
      if (gen === this.searchGen) {
        this.searchLoading = false;
        this.clampActiveIndex();
        this.cdr.detectChanges();
      }
    }
  }

  private toUserHit(user: TenantUser): NavSearchHit {
    return {
      kind: 'user',
      key: `user:${user.id}`,
      label: user.name || `#${user.id}`,
      hint: user.email || user.mobile || '',
      initials: this.initials(user.name),
      route: ['/Users', user.id],
    };
  }

  private initials(name: string): string {
    const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  private clampActiveIndex(): void {
    const total = this.searchHits.length;
    if (!total) {
      this.searchActiveIndex = 0;
      return;
    }
    if (this.searchActiveIndex >= total) {
      this.searchActiveIndex = 0;
    }
  }

  private canProperty(...permissions: string[]): boolean {
    return this.auth.hasModule('property') && this.auth.canAny(...permissions);
  }

  private canSeeReportsHub(): boolean {
    return visibleReports(this.auth).length > 0;
  }

  private canManageCompoundAccess(): boolean {
    return this.auth.canAny('manage education', 'manage compounds', 'manage locks');
  }

  private canShowCompoundAccess(): boolean {
    const canUsers = this.canManageCompoundAccess();
    const canAdmins =
      this.auth.hasModule('property') && this.auth.canAny('manage admins', 'manage locks');

    return (this.auth.hasModule('property') || this.auth.hasModule('education')) && (canUsers || canAdmins);
  }

  get shellAppName(): string {
    return this.tenantCustomization.appName(this.currentLang);
  }

  get shellAppSubtitle(): string {
    return this.tenantCustomization.appSubtitle(this.currentLang);
  }

  get shellLogoUrl(): string | null {
    return this.tenantCustomization.logoUrl();
  }

  dismissWelcomeBanner(): void {
    const user = this.user;
    if (user?.id != null && user.tenant_id != null) {
      try {
        sessionStorage.setItem(
          `welcome_dismissed_${user.tenant_id}_${user.id}`,
          '1',
        );
      } catch {
        /* ignore */
      }
    }
    this.showWelcomeBanner = false;
    this.cdr.detectChanges();
  }

  private syncWelcomeBanner(user: User | null): void {
    const welcome = this.tenantCustomization.welcomeSettings();
    if (!welcome?.enabled || !user) {
      this.showWelcomeBanner = false;
      return;
    }
    const lang = this.currentLang;
    const title = (welcome.title?.[lang] || welcome.title?.en || '').trim();
    const body = (welcome.body?.[lang] || welcome.body?.en || '').trim();
    if (!title && !body) {
      this.showWelcomeBanner = false;
      return;
    }
    if (user.tenant_id != null && user.id != null) {
      try {
        if (sessionStorage.getItem(`welcome_dismissed_${user.tenant_id}_${user.id}`) === '1') {
          this.showWelcomeBanner = false;
          return;
        }
      } catch {
        /* ignore */
      }
    }
    this.welcomeTitle = title;
    this.welcomeBody = body;
    this.welcomeStyle = welcome.style ?? 'info';
    this.showWelcomeBanner = true;
  }

  private syncEstablishmentPendingBanner(user: User | null): void {
    if (!user) {
      this.showEstablishmentPendingBanner = false;
      return;
    }
    this.showEstablishmentPendingBanner =
      this.auth.hasModule('property') &&
      !this.auth.isSuperAdmin() &&
      this.tenantCustomization.onboardingSettings()?.completed !== true;
  }

  toggleSidebar(): void {
    if (this.mobileLayout.isMobile()) {
      this.mobileLayout.toggleDrawer();
      return;
    }
    this.sidebarOpen = !this.sidebarOpen;
  }

  onMobileNavClick(labelKey: string): void {
    this.currentPage(labelKey);
    this.mobileLayout.closeAllOverlays();
  }

  openMobileSearch(): void {
    this.mobileLayout.openSearchSheet();
    setTimeout(() => this.navSearchInput?.nativeElement.focus(), 50);
  }

  toggleMore(): void {
    this.closeDropdowns();
    this.mobileLayout.toggleMore();
  }

  closeMore(): void {
    this.mobileLayout.closeMore();
  }

  private syncLocaleUi(): void {
    this.currentLang = this.locale.lang();
    this.isRTL = this.locale.isRtl(this.currentLang);
  }

  closeDropdowns(): void {
    this.userMenuOpen = false;
    this.batteryNotifOpen = false;
    this.closeSearch();
    this.mobileLayout.closeAllOverlays();
  }

  get canShowBatteryAlerts(): boolean {
    return this.canProperty(
      'manage locks',
      'manage bookings',
      'view buildings',
      'manage buildings',
    );
  }

  toggleBatteryNotif(event: MouseEvent): void {
    event.stopPropagation();
    this.closeSearch();
    this.userMenuOpen = false;
    this.batteryNotifOpen = !this.batteryNotifOpen;
    if (this.batteryNotifOpen) {
      void this.loadBatteryAlerts();
    }
  }

  batteryLockLabel(item: LowBatteryLockItem): string {
    const name = (item.lockAlias || item.lockName || item.lockMac || '').trim();
    if (name) return name;
    return `#${item.id}`;
  }

  goToLowBatteryLock(item: LowBatteryLockItem): void {
    this.batteryNotifOpen = false;
    void this.router.navigate(['/Locks'], { queryParams: { lockId: item.id } });
  }

  private startBatteryAlertsPolling(): void {
    if (!isPlatformBrowser(this.platformId) || !this.canShowBatteryAlerts) {
      return;
    }
    void this.loadBatteryAlerts();
    this.batteryLiveSub?.unsubscribe();
    this.batteryLiveSub = this.realtime.lockBatteryChanged.subscribe(() => {
      void this.loadBatteryAlerts();
    });
    if (this.batteryPollTimer) clearInterval(this.batteryPollTimer);
    this.batteryPollTimer = setInterval(() => {
      void this.loadBatteryAlerts();
    }, 120_000);
  }

  private async loadBatteryAlerts(): Promise<void> {
    if (!this.canShowBatteryAlerts) {
      return;
    }
    this.lowBatteryLoading = this.lowBatteryItems.length === 0;
    try {
      const data = await this.locksAlerts.fetchLowBattery(30);
      this.lowBatteryItems = data.items ?? [];
      this.lowBatteryCount = data.count ?? this.lowBatteryItems.length;
    } catch {
      /* keep last known alerts on transient failures */
    } finally {
      this.lowBatteryLoading = false;
      this.cdr.detectChanges();
    }
  }

  get batteryAlertLevel(): 'danger' | 'warn' | 'none' {
    if (!this.lowBatteryItems.length) return 'none';
    const min = Math.min(...this.lowBatteryItems.map((item) => item.electricQuantity));
    if (min <= 10) return 'danger';
    if (min <= 30) return 'warn';
    return 'none';
  }

  toggleUserMenu(): void {
    this.closeSearch();
    this.batteryNotifOpen = false;
    this.userMenuOpen = !this.userMenuOpen;
  }

  currentPage(pageName: string): void {
    this.activePage = this.translate.instant(pageName);
    this.document.title = `${this.activePage} - CheckinAccess`;
    if (this.mobileLayout.isMobile()) {
      this.mobileLayout.closeDrawer();
    }
  }

  showReservationsTab(): boolean {
    return this.canProperty('manage bookings');
  }

  showPropertyTab(): boolean {
    return this.canProperty(
      'manage buildings',
      'view buildings',
      'manage rooms',
      'view rooms',
      'manage compounds',
      'view compounds',
    );
  }

  showEducationTab(): boolean {
    return this.auth.hasModule('education');
  }

  openChangePassword(): void {
    this.closeDropdowns();
    this.dialogMobile.open(ChangePassword, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      width: '480px',
      maxWidth: '94vw',
      maxHeight: '90vh',
      data: { mode: 'self' },
    });
  }

  async logOut(): Promise<void> {
    this.closeDropdowns();
    const ref = this.dialogMobile.open(ConfirmDialog, {
      panelClass: ['custom-dialog', 'subject-dialog'],
      width: '440px',
      maxWidth: '94vw',
      data: {
        variant: 'warning',
        titleKey: 'LOGOUT_DIALOG_TITLE',
        messageKey: 'LOGOUT_DIALOG_MESSAGE',
        confirmKey: 'LOGOUT_DIALOG_CONFIRM',
      },
    });
    if ((await firstValueFrom(ref.afterClosed())) !== true) {
      return;
    }
    this.realtime.disconnect();
    this.auth.logout();
  }
}
