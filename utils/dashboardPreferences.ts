import { RoomType } from '../types';
import type { DashboardMainView } from '../components/Dashboard';

const STORAGE_KEY = 'smartroom_dashboard_preferences';

export type RoomFilter = 'All' | RoomType;

type DashboardPreferences = {
  view: DashboardMainView;
  sidebarCollapsed: boolean;
  roomFilter: RoomFilter;
};

const defaults: DashboardPreferences = {
  view: 'status',
  sidebarCollapsed: false,
  roomFilter: 'All',
};

export function readDashboardPreferences(): DashboardPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    const roomFilter = Object.values(RoomType).find(type => type === saved?.roomFilter);
    return {
      view: saved?.view === 'timeline' ? 'timeline' : defaults.view,
      sidebarCollapsed: saved?.sidebarCollapsed === true,
      roomFilter: roomFilter ?? defaults.roomFilter,
    };
  } catch {
    return { ...defaults };
  }
}

export function saveDashboardPreferences({ view, sidebarCollapsed, roomFilter }: DashboardPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ view, sidebarCollapsed, roomFilter }));
  } catch {
    // Dashboard preferences still work for the current session.
  }
}
