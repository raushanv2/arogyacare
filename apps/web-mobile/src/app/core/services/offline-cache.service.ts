import { Injectable } from '@angular/core';
import { Appointment } from '../models/clinic.models';

interface CachedSchedulePayload {
  date: string;
  cachedAt: string;
  appointments: Appointment[];
}

@Injectable({ providedIn: 'root' })
export class OfflineCacheService {
  private readonly SCHEDULE_PREFIX = 'clinic_schedule_cache_';

  saveDailySchedule(date: string, appointments: Appointment[]): void {
    const payload: CachedSchedulePayload = {
      date,
      cachedAt: new Date().toISOString(),
      appointments,
    };
    try {
      localStorage.setItem(`${this.SCHEDULE_PREFIX}${date}`, JSON.stringify(payload));
    } catch (err) {
      console.warn('Unable to cache daily schedule:', err);
    }
  }

  getDailySchedule(date: string): CachedSchedulePayload | null {
    try {
      const raw = localStorage.getItem(`${this.SCHEDULE_PREFIX}${date}`);
      return raw ? (JSON.parse(raw) as CachedSchedulePayload) : null;
    } catch {
      return null;
    }
  }
}
