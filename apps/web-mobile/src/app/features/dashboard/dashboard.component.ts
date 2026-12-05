import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ApiResponse, AppointmentStatus } from '@clinic/shared-types';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Appointment } from '../../core/models/clinic.models';
import { NetworkStatusService } from '../../core/services/network-status.service';
import { OfflineCacheService } from '../../core/services/offline-cache.service';
import { SocketService } from '../../core/services/socket.service';

@Component({
  selector: 'app-dashboard',
  standalone: false,
  template: `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 class="text-xl font-bold text-slate-900">Clinic Operations Overview</h1>
          <p class="text-sm text-slate-500">Live waiting room &amp; daily schedule ({{ today }})</p>
        </div>
        <div class="flex gap-2">
          <a routerLink="/patients" class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            + Register Patient
          </a>
          <a routerLink="/appointments" class="rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800">
            Open Queue Board
          </a>
        </div>
      </div>

      <div *ngIf="usingCachedData" class="rounded-lg bg-amber-50 border border-amber-300 p-3 text-xs text-amber-900">
        Showing cached schedule from {{ cachedAt | date: 'short' }} (Offline Read-Only Mode).
      </div>

      <!-- KPI Grid -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-slate-500">Waiting Room</div>
          <div class="mt-1 text-2xl font-bold text-amber-600">{{ countByStatus('WAITING') }}</div>
        </div>
        <div class="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-slate-500">Vitals Done</div>
          <div class="mt-1 text-2xl font-bold text-sky-600">{{ countByStatus('VITALS_DONE') }}</div>
        </div>
        <div class="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-slate-500">In Consultation</div>
          <div class="mt-1 text-2xl font-bold text-indigo-600">{{ countByStatus('IN_CONSULTATION') }}</div>
        </div>
        <div class="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <div class="text-xs font-medium text-slate-500">Completed Today</div>
          <div class="mt-1 text-2xl font-bold text-emerald-600">{{ countByStatus('COMPLETED') }}</div>
        </div>
      </div>

      <!-- Active Queue Snapshot -->
      <div class="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 class="text-sm font-semibold text-slate-800">Today's Active Queue</h2>
          <span class="text-xs text-slate-500">{{ appointments.length }} total appointments</span>
        </div>
        <div class="divide-y divide-slate-100">
          <div
            *ngFor="let appt of appointments"
            class="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div class="space-y-1">
              <div class="flex items-center gap-2">
                <span *ngIf="appt.tokenDisplay" class="rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                  {{ appt.tokenDisplay }}
                </span>
                <span class="font-semibold text-slate-900">{{ appt.patient.fullName }}</span>
                <span class="text-xs text-slate-500">({{ appt.patient.patientCode }})</span>
                <app-status-badge [status]="appt.status"></app-status-badge>
              </div>
              <div class="text-xs text-slate-600">
                {{ appt.startTime }} - {{ appt.endTime }} | {{ appt.doctor.user.fullName }}
              </div>
              <app-allergy-banner [allergies]="appt.patient.allergies"></app-allergy-banner>
            </div>
            <div class="flex gap-2">
              <a
                [routerLink]="['/consultation', appt.id]"
                class="rounded-lg border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
              >
                Vitals / Consult
              </a>
            </div>
          </div>
          <div *ngIf="appointments.length === 0" class="p-6 text-center text-sm text-slate-500">
            No appointments scheduled for today yet.
          </div>
        </div>
      </div>
    </div>
  `,
})
export class DashboardComponent implements OnInit, OnDestroy {
  today = new Date().toISOString().slice(0, 10);
  appointments: Appointment[] = [];
  usingCachedData = false;
  cachedAt = '';
  private subs = new Subscription();

  constructor(
    private readonly http: HttpClient,
    private readonly socketService: SocketService,
    private readonly networkStatus: NetworkStatusService,
    private readonly offlineCache: OfflineCacheService
  ) {}

  ngOnInit(): void {
    this.loadTodaySchedule();
    this.subs.add(this.socketService.queueUpdates$.subscribe(() => this.loadTodaySchedule()));
  }

  loadTodaySchedule(): void {
    if (!this.networkStatus.isOnline) {
      this.loadFromCache();
      return;
    }

    this.http
      .get<ApiResponse<Appointment[]>>(`${environment.apiUrl}/appointments`, {
        params: { date: this.today },
      })
      .subscribe({
        next: (res) => {
          this.appointments = res.data;
          this.usingCachedData = false;
          this.offlineCache.saveDailySchedule(this.today, res.data);
        },
        error: () => this.loadFromCache(),
      });
  }

  private loadFromCache(): void {
    const cached = this.offlineCache.getDailySchedule(this.today);
    if (cached) {
      this.appointments = cached.appointments;
      this.usingCachedData = true;
      this.cachedAt = cached.cachedAt;
    }
  }

  countByStatus(status: string): number {
    return this.appointments.filter((a) => a.status === (status as AppointmentStatus)).length;
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }
}
