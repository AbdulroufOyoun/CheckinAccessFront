import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { canSeeReport, getReportBySlug, visibleReports } from '../reports/reports-catalog';

export const reportsHubGuard: CanActivateFn = () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/Login']);
  }
  if (visibleReports(auth).length > 0) {
    return true;
  }
  return router.createUrlTree([auth.homeRoute()]);
};

export const reportDetailGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  const auth = inject(AuthService);
  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/Login']);
  }
  const slug = route.paramMap.get('slug') ?? '';
  const entry = getReportBySlug(slug);
  if (entry && canSeeReport(entry, auth)) {
    return true;
  }
  if (visibleReports(auth).length > 0) {
    return router.createUrlTree(['/Reports']);
  }
  return router.createUrlTree([auth.homeRoute()]);
};