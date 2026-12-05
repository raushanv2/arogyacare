import { HttpClient } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { ApiResponse } from '@clinic/shared-types';
import { environment } from '../../../../environments/environment';
import { DoctorProfile } from '../../../core/models/clinic.models';

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actor: { fullName: string; role: string };
  patient?: { patientCode: string; fullName: string } | null;
}

@Component({
  selector: 'app-admin-panel',
  standalone: false,
  template: `
    <div class="space-y-6">
      <h1 class="text-xl font-bold text-slate-900">Clinic Administration &amp; Audit Trail</h1>

      <!-- Doctors & Duty Schedules -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <h2 class="text-sm font-bold text-slate-800">Doctors &amp; Slot Configuration</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div *ngFor="let d of doctors" class="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
            <div class="font-bold text-sm text-slate-900">{{ d.user.fullName }}</div>
            <div class="text-slate-600">{{ d.specialization }} | Reg: {{ d.registrationNumber }}</div>
            <div class="text-teal-700 font-semibold">
              Fee: INR {{ d.consultationFee }} | Slot Duration: {{ d.slotDurationMins }} mins
            </div>
            <div class="text-slate-500">
              Active Shifts: {{ d.schedules.length }} weekly blocks
            </div>
          </div>
        </div>
      </div>

      <!-- Immutable Audit Logs -->
      <div class="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 class="text-sm font-bold text-slate-800">Immutable EMR &amp; Billing Audit Log</h2>
          <button type="button" (click)="loadAuditLogs()" class="text-xs font-semibold text-teal-700">Refresh</button>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full text-xs text-left">
            <thead class="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th class="px-4 py-2">Time</th>
                <th class="px-4 py-2">Actor</th>
                <th class="px-4 py-2">Action</th>
                <th class="px-4 py-2">Entity</th>
                <th class="px-4 py-2">Patient</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr *ngFor="let log of auditLogs">
                <td class="px-4 py-2 whitespace-nowrap">{{ log.createdAt | date: 'short' }}</td>
                <td class="px-4 py-2">{{ log.actor.fullName }} ({{ log.actor.role }})</td>
                <td class="px-4 py-2 font-semibold">{{ log.action }}</td>
                <td class="px-4 py-2">{{ log.entityType }}</td>
                <td class="px-4 py-2">{{ log.patient ? log.patient.patientCode + ' - ' + log.patient.fullName : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `,
})
export class AdminPanelComponent implements OnInit {
  doctors: DoctorProfile[] = [];
  auditLogs: AuditLogRow[] = [];

  constructor(private readonly http: HttpClient) {}

  ngOnInit(): void {
    this.http
      .get<ApiResponse<DoctorProfile[]>>(`${environment.apiUrl}/admin/doctors`)
      .subscribe((res) => (this.doctors = res.data));
    this.loadAuditLogs();
  }

  loadAuditLogs(): void {
    this.http
      .get<ApiResponse<AuditLogRow[]>>(`${environment.apiUrl}/admin/audit-logs`)
      .subscribe((res) => (this.auditLogs = res.data));
  }
}
