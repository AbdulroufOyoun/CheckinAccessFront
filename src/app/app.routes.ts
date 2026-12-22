import { Routes } from '@angular/router';
import { Login } from './auth/login/login';
import {
  authGuard,
  establishmentOnboardingRedirectGuard,
  establishmentSetupGuard,
  propertyOnboardingGuard,
  welcomeTourGuard,
  guestGuard,
  moduleGuard,
  moduleGuardAny,
  permissionGuard,
  tenantGuard,
} from './guards/auth.guard';
import { reportDetailGuard, reportsHubGuard } from './guards/reports.guard';

export const routes: Routes = [
  {
    path: 'TenantRequired',
    loadComponent: () =>
      import('./auth/tenant-required/tenant-required').then((m) => m.TenantRequired),
  },

  { path: '', redirectTo: 'Login', pathMatch: 'full' },

  { path: 'Login', component: Login, canActivate: [tenantGuard, guestGuard] },
  {
    path: 'OtpVerification',
    canActivate: [tenantGuard, guestGuard],
    loadComponent: () =>
      import('./auth/otp-verification/otp-verification').then((m) => m.OtpVerification),
  },

  {
    path: 'OnboardingWelcome',
    canActivate: [tenantGuard, authGuard, welcomeTourGuard],
    loadComponent: () =>
      import('./onboarding/onboarding-product-welcome').then((m) => m.OnboardingProductWelcome),
  },

  {
    path: 'EstablishmentSetup',
    canActivate: [tenantGuard, authGuard, establishmentSetupGuard],
    loadComponent: () =>
      import('./onboarding/establishment-setup').then((m) => m.EstablishmentSetup),
  },

  {
    path: 'PropertyOnboarding',
    canActivate: [tenantGuard, authGuard, propertyOnboardingGuard],
    loadComponent: () =>
      import('./onboarding/property-onboarding').then((m) => m.PropertyOnboarding),
  },

  {
    path: '',
    loadComponent: () => import('./layout/app-shell/app-shell').then((m) => m.AppShell),
    canActivate: [tenantGuard, authGuard, establishmentOnboardingRedirectGuard],
    children: [
      {
        path: 'Dashboard',
        loadComponent: () => import('./dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'Settings',
        loadComponent: () => import('./settings/settings-page').then((m) => m.SettingsPage),
      },

      {
        path: 'Reservations',
        canActivate: [moduleGuard('property'), permissionGuard('manage bookings')],
        loadComponent: () =>
          import('./layout/reservations-page-component/reservations-page-component').then(
            (m) => m.ReservationsPageComponent,
          ),
      },

      {
        path: 'Reservations/Deleted',
        canActivate: [moduleGuard('property'), permissionGuard('manage bookings')],
        loadComponent: () =>
          import('./layout/deleted-reservations-page/deleted-reservations-page').then(
            (m) => m.DeletedReservationsPageComponent,
          ),
      },

      {
        path: 'Reservations/New',
        canActivate: [moduleGuard('property'), permissionGuard('manage bookings')],
        loadComponent: () =>
          import('./bookings/booking-create-page').then((m) => m.BookingCreatePage),
      },

      {
        path: 'BookingScenarios',
        canActivate: [moduleGuard('property'), permissionGuard('manage bookings')],
        loadComponent: () =>
          import('./bookings/booking-scenarios-page/booking-scenarios-page').then(
            (m) => m.BookingScenariosPage,
          ),
      },

      {
        path: 'RoomStatus',
        canActivate: [
          moduleGuard('property'),
          permissionGuard('manage bookings', 'view buildings', 'manage buildings'),
        ],
        loadComponent: () =>
          import('./room-status/room-status-page').then((m) => m.RoomStatusPage),
      },
      {
        path: 'RoomStatus/:id',
        canActivate: [
          moduleGuard('property'),
          permissionGuard('manage bookings', 'view buildings', 'manage buildings'),
        ],
        loadComponent: () =>
          import('./room-status/room-detail-page').then((m) => m.RoomDetailPage),
      },

      {
        path: 'Holidays',
        canActivate: [moduleGuard('property'), permissionGuard('manage bookings')],
        loadComponent: () => import('./holidays/holidays-page').then((m) => m.HolidaysPage),
      },

      {
        path: 'Durations',
        canActivate: [
          moduleGuardAny('property', 'education'),
          permissionGuard('manage bookings', 'manage education'),
        ],
        loadComponent: () => import('./durations/durations-page').then((m) => m.DurationsPage),
      },

      {
        path: 'Users',
        canActivate: [permissionGuard('manage users')],
        loadComponent: () => import('./users/users').then((m) => m.Users),
      },
      {
        path: 'Users/:id',
        canActivate: [permissionGuard('manage users')],
        loadComponent: () => import('./users/user-detail-page').then((m) => m.UserDetailPage),
      },

      {
        path: 'Maintenance',
        canActivate: [permissionGuard('manage maintenance')],
        loadComponent: () => import('./maintenance/maintenance-page').then((m) => m.MaintenancePage),
      },
      {
        path: 'Maintenance/:id',
        canActivate: [permissionGuard('manage maintenance')],
        loadComponent: () =>
          import('./maintenance/maintenance-detail-page').then((m) => m.MaintenanceDetailPage),
      },
      {
        path: 'Admins',
        canActivate: [permissionGuard('manage admins')],
        loadComponent: () => import('./admins/admins-page').then((m) => m.AdminsPage),
      },

      {
        path: 'Roles',
        canActivate: [permissionGuard('manage roles')],
        loadComponent: () => import('./roles/roles-page').then((m) => m.RolesPage),
      },

      {
        path: 'Reports',
        canActivate: [reportsHubGuard],
        loadComponent: () => import('./reports/reports-hub').then((m) => m.ReportsHub),
      },
      {
        path: 'Reports/:slug',
        canActivate: [reportDetailGuard],
        loadComponent: () =>
          import('./reports/report-detail-page').then((m) => m.ReportDetailPage),
      },

      {
        path: 'Property',
        canActivate: [
          moduleGuard('property'),
          permissionGuard(
            'manage buildings',
            'view buildings',
            'manage rooms',
            'view rooms',
            'manage compounds',
            'view compounds',
          ),
        ],
        loadComponent: () =>
          import('./property/property-console/property-console').then((m) => m.PropertyConsole),
      },
      {
        path: 'Locks',
        canActivate: [moduleGuard('property'), permissionGuard('manage locks')],
        loadComponent: () =>
          import('./property/locks-page/locks-page').then((m) => m.LocksPage),
      },
      {
        path: 'FacilitiesManagement',
        redirectTo: 'Property',
        pathMatch: 'full',
      },

      {
        path: 'Education/Subjects',
        canActivate: [moduleGuard('education'), permissionGuard('manage education')],
        loadComponent: () =>
          import('./education/subjects/subjects-page').then((m) => m.SubjectsPage),
      },
      {
        path: 'Education/Sections',
        canActivate: [moduleGuard('education'), permissionGuard('manage education')],
        loadComponent: () =>
          import('./education/sections/sections-page').then((m) => m.SectionsPage),
      },
      {
        path: 'Education/Schedule',
        canActivate: [moduleGuard('education'), permissionGuard('manage education')],
        loadComponent: () =>
          import('./education/schedule/schedule-page').then((m) => m.SchedulePage),
      },
      {
        path: 'Education/Enrollments',
        canActivate: [moduleGuard('education'), permissionGuard('manage enrollments')],
        loadComponent: () =>
          import('./education/enrollments/enrollments-page').then((m) => m.EnrollmentsPage),
      },
      {
        path: 'Education/Terms',
        canActivate: [moduleGuard('education'), permissionGuard('manage education')],
        loadComponent: () =>
          import('./education/academic-terms/academic-terms-page').then((m) => m.AcademicTermsPage),
      },
      {
        path: 'Education/EnrollmentHistory',
        canActivate: [moduleGuard('education'), permissionGuard('manage enrollments')],
        loadComponent: () =>
          import('./education/enrollment-history/enrollment-history-page').then(
            (m) => m.EnrollmentHistoryPage,
          ),
      },
      {
        path: 'CompoundAccess',
        canActivate: [
          moduleGuardAny('property', 'education'),
          permissionGuard('manage education', 'manage compounds', 'manage locks', 'manage admins'),
        ],
        loadComponent: () =>
          import('./compound-access/compound-access-page').then((m) => m.CompoundAccessPage),
      },
      {
        path: 'Education/CompoundAccess',
        redirectTo: 'CompoundAccess',
        pathMatch: 'full',
      },
      {
        path: 'AdminLockAccess',
        redirectTo: 'CompoundAccess',
        pathMatch: 'full',
      },
      {
        path: 'Education/Reports',
        canActivate: [moduleGuard('education'), permissionGuard('view education reports')],
        loadComponent: () =>
          import('./education/reports/education-reports-page').then((m) => m.EducationReportsPage),
      },
      {
        path: 'Education/Events',
        canActivate: [moduleGuard('education'), permissionGuard('manage events')],
        loadComponent: () => import('./education/events/events-page').then((m) => m.EventsPage),
      },
      {
        path: 'Education/Events/New',
        canActivate: [moduleGuard('education'), permissionGuard('manage events')],
        loadComponent: () =>
          import('./education/events/event-create-page').then((m) => m.EventCreatePage),
      },
      {
        path: 'Education/Events/Edit/:id',
        canActivate: [moduleGuard('education'), permissionGuard('manage events')],
        loadComponent: () =>
          import('./education/events/event-create-page').then((m) => m.EventCreatePage),
      },
    ],
  },
];
