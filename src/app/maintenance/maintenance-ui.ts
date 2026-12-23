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
  if (location.suite) {
    parts.push(location.suite.number || location.suite.name || `#${location.suite.id}`);
  }
  if (location.elevator?.name) parts.push(location.elevator.name);
  if (location.gate?.name) parts.push(location.gate.name);
  if (location.parking?.name) parts.push(location.parking.name);
  if (location.facility?.name) parts.push(location.facility.name);
  if (location.lock) {
    parts.push(location.lock.name || `#${location.lock.id}`);
  }
  return parts.length ? parts.join(' · ') : location.label || '—';
}
