import { Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { RoomOccupancyStatus, RoomStatusItem, RoomStatusSummary } from '../../services/room-status.service';

interface FloorGroup {
  key: string;
  label: string;
  rooms: RoomStatusItem[];
}

@Component({
  selector: 'app-room-grid',
  imports: [CommonModule, TranslateModule, RouterLink],
  templateUrl: './room-grid.html',
  styleUrl: './room-grid.css',
})
export class RoomGrid {
  private readonly translate = inject(TranslateService);

  @Input() rooms: RoomStatusItem[] = [];
  @Input() summary: RoomStatusSummary | null = null;
  @Input() loading = false;
  @Input() canOpenRooms = true;

  get floors(): FloorGroup[] {
    const map = new Map<string, FloorGroup>();
    for (const room of this.rooms) {
      const floorNum = room.floor?.number ?? '?';
      const building = room.building?.name || '';
      const key = `${building}|${floorNum}`;
      if (!map.has(key)) {
        const label = building
          ? this.translate.instant('DASH_FLOOR_LABEL', { building, floor: floorNum })
          : this.translate.instant('DASH_FLOOR_ONLY', { floor: floorNum });
        map.set(key, { key, label, rooms: [] });
      }
      map.get(key)!.rooms.push(room);
    }
    return Array.from(map.values());
  }

  roomHasSpareCapacity(room: RoomStatusItem): boolean {
    const used = room.used_capacity ?? 0;
    const remaining = room.remaining_capacity ?? 0;
    return room.status === 'available' && used > 0 && remaining > 0;
  }

  statusClass(room: RoomStatusItem): string {
    if (room.status === 'occupied') return 'occupied';
    if (room.status === 'on_hold') return 'partial';
    if (room.status === 'inactive') return 'inactive';
    if (this.roomHasSpareCapacity(room)) return 'spare';
    return 'available';
  }

  get spareCapacityCount(): number {
    return this.rooms.filter((r) => this.roomHasSpareCapacity(r)).length;
  }

  statusLabel(room: RoomStatusItem): string {
    if (this.roomHasSpareCapacity(room)) {
      const used = room.used_capacity ?? 0;
      const cap = Math.max(1, Number(room.capacity) || 1);
      return this.translate.instant('ROOM_STATUS_PARTIAL_CAPACITY', { used, cap });
    }
    const status = room.status;
    const key =
      status === 'occupied'
        ? 'DASH_STATUS_OCCUPIED'
        : status === 'on_hold'
          ? 'DASH_STATUS_ON_HOLD'
          : status === 'inactive'
            ? 'DASH_STATUS_INACTIVE'
            : 'DASH_STATUS_AVAILABLE';
    return this.translate.instant(key);
  }

  barColor(room: RoomStatusItem): string {
    if (room.status === 'occupied') return '#DC2626';
    if (room.status === 'on_hold' || room.status === 'inactive') return '#D97706';
    if (this.roomHasSpareCapacity(room)) return '#0d9488';
    return '#16A34A';
  }

  barWidth(room: RoomStatusItem): string {
    if (room.status === 'occupied') return '100%';
    if (room.status === 'on_hold') return '50%';
    if (room.status === 'inactive') return '25%';
    if (this.roomHasSpareCapacity(room)) {
      const cap = Math.max(1, Number(room.capacity) || 1);
      const used = room.used_capacity ?? 0;
      const pct = Math.min(100, Math.max(8, Math.round((used / cap) * 100)));
      return `${pct}%`;
    }
    return '0%';
  }
}
