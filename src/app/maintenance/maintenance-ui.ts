import { MaintenanceLocation, MaintenancePriority, MaintenanceStatus } from '../services/maintenance.service';

export function maintenanceStatusKey(status: MaintenanceStatus | null | undefined): string {
  return status ? `MNT_STATUS_${status.toUpperCase()}` : 'MNT_STATUS_NEW';
}

export function maintenancePriorityKey(priority: MaintenancePriority | null | undefined): string {
  return `MNT_PRIORITY_${(priority || 'medium').toUpperCase()}`;
}

export function maintenanceLocationText(location: MaintenanceLocation | null | undefined): string {
  if (!location) return '—';
  const parts: string[] = [];
  if (location.building) {
    parts.push(location.building.name || (location.building.number ? `#${location.building.number}` : `#${location.building.id}`));
  }
  if (location.floor) {
    parts.push(`F${location.floor.number ?? location.floor.id}`);
  }
  if (location.room) {
    parts.push(location.room.number || location.room.name || `#${location.room.id}`);
  }
  if (location.lock) {
    parts.push(location.lock.name || `#${location.lock.id}`);
  }
  return parts.length ? parts.join(' · ') : location.label || '—';
}
