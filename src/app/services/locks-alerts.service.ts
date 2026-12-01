import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import { Apiendpointd } from '../apiEndpoints';
import { ApiResponse } from '../interfaces/api-response';

export interface LowBatteryLockItem {
  id: number;
  lockName?: string | null;
  lockAlias?: string | null;
  lockMac?: string | null;
  electricQuantity: number;
  electric_quantity_updated_at?: string | null;
  linked_labels?: string[];
}

export interface LowBatteryPayload {
  threshold: number;
  count: number;
  items: LowBatteryLockItem[];
}

@Injectable({ providedIn: 'root' })
export class LocksAlertsService {
  private readonly api = inject(ApiService);

  fetchLowBattery(threshold = 30): Promise<LowBatteryPayload> {
    return this.api
      .get<ApiResponse<LowBatteryPayload>>(Apiendpointd.locksLowBattery(threshold))
      .then((res) => res.data ?? { threshold, count: 0, items: [] });
  }
}