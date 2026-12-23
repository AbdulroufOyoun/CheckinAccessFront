import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { Apiendpointd } from '../apiEndpoints';
import { ApiResponse } from '../interfaces/api-response';

export type MaintenanceStatus =
  | 'pending'
  | 'under_review'
  | 'in_progress'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export type MaintenancePriority = 'low' | 'medium' | 'high' | 'urgent';

export const MAINTENANCE_STATUSES: MaintenanceStatus[] = [
  'pending',
  'under_review',
  'in_progress',
  'completed',
  'rejected',
  'cancelled',
];

export const MAINTENANCE_PRIORITIES: MaintenancePriority[] = ['low', 'medium', 'high', 'urgent'];

export interface MaintenanceLocation {
  label: string | null;
  type?: string | null;
  name?: string | null;
  building: { id: number; name: string | null; number: string | null } | null;
  floor: { id: number; number: string | number | null } | null;
  room: { id: number; name: string | null; number: string | null } | null;
  suite?: { id: number; name: string | null; number: string | null } | null;
  elevator?: { id: number; name: string | null } | null;
  gate?: { id: number; name: string | null } | null;
  parking?: { id: number; name: string | null } | null;
  facility?: { id: number; name: string | null } | null;
  lock: { id: number; name: string | null } | null;
}

export interface MaintenancePhoto {
  id: number;
  url: string;
  width: number | null;
  height: number | null;
  size_bytes: number | null;
}

export interface MaintenanceStatusLog {
  id: number;
  from_status: MaintenanceStatus | null;
  to_status: MaintenanceStatus;
  actor_type: 'admin' | 'user';
  actor_id: number | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

export interface MaintenanceRequestRow {
  id: number;
  reference: string | null;
  title: string;
  description: string | null;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  has_booking?: boolean | null;
  location: MaintenanceLocation;
  admin_note: string | null;
  photos_count: number;
  allowed_next_statuses: MaintenanceStatus[];
  can_cancel: boolean;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  cancelled_at: string | null;
  user?: { id: number; name: string | null; email: string | null; mobile: string | null };
  photos?: MaintenancePhoto[];
  status_logs?: MaintenanceStatusLog[];
}

export interface MaintenanceListResponse {
  success?: boolean;
  data: MaintenanceRequestRow[];
  total: number;
  current_page: number;
  last_page: number;
  per_page: number;
}

export interface MaintenanceListParams {
  status?: MaintenanceStatus | '';
  priority?: MaintenancePriority | '';
  search?: string;
  user_id?: number;
  page?: number;
  per_page?: number;
}

export interface MaintenanceNoBookingAlert {
  id: number;
  reference: string | null;
  student_name: string | null;
  location_label: string | null;
  created_at: string | null;
}

export type MaintenanceStats = Record<MaintenanceStatus | 'total', number> & {
  no_booking_alerts?: MaintenanceNoBookingAlert[];
};

@Injectable({ providedIn: 'root' })
export class MaintenanceService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  /** Pending requests count shown as a sidebar badge. */
  readonly pendingCount = signal(0);

  list(params: MaintenanceListParams = {}): Promise<MaintenanceListResponse> {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        qs.set(key, String(value));
      }
    }
    const suffix = qs.toString() ? `?${qs}` : '';
    return this.api.get<MaintenanceListResponse>(`${Apiendpointd.maintenanceRequests}${suffix}`);
  }

  async stats(): Promise<MaintenanceStats | null> {
    const res = await this.api.get<ApiResponse<MaintenanceStats>>(Apiendpointd.maintenanceStats);
    const data = res?.data ?? null;
    if (data) {
      this.pendingCount.set(Number(data.pending ?? 0));
    }
    return data;
  }

  refreshPendingCount(): void {
    void this.stats().catch(() => undefined);
  }

  show(id: number): Promise<ApiResponse<MaintenanceRequestRow>> {
    return this.api.get<ApiResponse<MaintenanceRequestRow>>(Apiendpointd.maintenanceRequestById(id));
  }

  updateStatus(
    id: number,
    status: MaintenanceStatus,
    adminNote?: string | null,
  ): Promise<ApiResponse<MaintenanceRequestRow>> {
    const body: Record<string, unknown> = { status };
    if (adminNote && adminNote.trim()) {
      body['admin_note'] = adminNote.trim();
    }
    return this.api
      .patch<ApiResponse<MaintenanceRequestRow>>(Apiendpointd.maintenanceRequestStatus(id), body)
      .then((res) => {
        this.refreshPendingCount();
        return res;
      });
  }

  /** Photos are behind Bearer auth, so fetch as blob and expose an object URL. */
  async photoObjectUrl(url: string): Promise<string> {
    const blob = await firstValueFrom(this.http.get(url, { responseType: 'blob' }));
    return URL.createObjectURL(blob);
  }

  async downloadBlob(url: string, filename: string): Promise<void> {
    const blob = await firstValueFrom(this.http.get(url, { responseType: 'blob' }));
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(objectUrl);
  }
}
