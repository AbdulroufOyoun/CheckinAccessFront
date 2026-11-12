import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import { Apiendpointd } from '../apiEndpoints';
import { ApiResponse } from '../interfaces/api-response';

export interface LockPasscodeAssignee {
  id: number;
  name?: string | null;
  mobile?: string | null;
  email?: string | null;
}

export interface LockPasscode {
  id: number;
  lock_id: number;
  room_id?: number | null;
  booking_id?: number | null;
  assigned_user_id?: number | null;
  assigned_user?: LockPasscodeAssignee | null;
  keyboard_pwd: string;
  keyboard_pwd_id?: number | null;
  keyboard_pwd_name?: string | null;
  keyboard_pwd_type: number;
  start_date: number;
  end_date: number;
  source: string;
  status: string;
  is_expired?: boolean;
  lock?: {
    id: number;
    lockAlias?: string;
    lockName?: string;
    lockMac?: string;
  } | null;
  created_at?: string | null;
}

@Injectable({ providedIn: 'root' })
export class LockPasscodesService {
  private readonly api = inject(ApiService);

  listByRoom(roomId: number, includeInactive = false): Promise<LockPasscode[]> {
    const q = includeInactive ? '?include_inactive=1' : '';
    return this.api
      .get<ApiResponse<{ passcodes: LockPasscode[] }>>(
        `${Apiendpointd.roomPasscodes(roomId)}${q}`,
      )
      .then((res) => res?.data?.passcodes ?? []);
  }

  createCloud(body: {
    lock_id: number;
    start_date: number;
    end_date: number;
    room_id?: number;
    booking_id?: number;
    assigned_user_id?: number | null;
    keyboard_pwd?: string;
    keyboard_pwd_name?: string;
    mode?: 'cloud_get' | 'cloud_add';
  }): Promise<LockPasscode> {
    return this.api
      .post<ApiResponse<LockPasscode>>(Apiendpointd.passcodes, body)
      .then((res) => res.data);
  }

  assignUser(passcodeId: number, assignedUserId: number | null): Promise<LockPasscode> {
    return this.api
      .patch<ApiResponse<LockPasscode>>(Apiendpointd.passcodeById(passcodeId), {
        assigned_user_id: assignedUserId,
      })
      .then((res) => res.data);
  }
}
