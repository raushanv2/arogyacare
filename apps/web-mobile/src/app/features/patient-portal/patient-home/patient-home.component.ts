import { Component, OnInit } from '@angular/core';
import { Gender, RelationToPrimary } from '@clinic/shared-types';
import { PatientDashboardData, PatientPortalProfile } from '../../../core/models/clinic.models';
import { PatientPortalService } from '../services/patient-portal.service';

@Component({
  selector: 'app-patient-home',
  standalone: false,
  template: `
    <div class="space-y-4">
      <!-- Family Profile Switcher Pill -->
      <div class="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          *ngFor="let p of dashboard?.profiles"
          type="button"
          (click)="selectedProfile = p"
          [ngClass]="selectedProfile?.id === p.id ? 'bg-teal-700 text-white' : 'bg-white text-slate-700 border border-slate-200'"
          class="rounded-full px-3.5 py-2 text-xs font-semibold whitespace-nowrap shadow-sm"
        >
          {{ p.fullName }} ({{ p.relationToPrimary }})
        </button>
        <button
          type="button"
          (click)="showAddMember = !showAddMember"
          class="rounded-full border border-dashed border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-bold text-teal-800 whitespace-nowrap"
        >
          + Add Member
        </button>
      </div>

      <!-- Add Family Member Drawer -->
      <div *ngIf="showAddMember" class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <h2 class="text-sm font-bold text-slate-900">Add Family Member</h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
          <input [(ngModel)]="newName" placeholder="Full Name *" class="rounded-xl border border-slate-300 px-3 py-2" />
          <input type="date" [(ngModel)]="newDob" class="rounded-xl border border-slate-300 px-3 py-2" />
          <select [(ngModel)]="newGender" class="rounded-xl border border-slate-300 px-3 py-2">
            <option *ngFor="let g of genders" [value]="g">{{ g }}</option>
          </select>
          <select [(ngModel)]="newRelation" class="rounded-xl border border-slate-300 px-3 py-2">
            <option *ngFor="let r of relations" [value]="r">{{ r }}</option>
          </select>
        </div>
        <div class="flex justify-end gap-2">
          <button type="button" (click)="showAddMember = false" class="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold">Cancel</button>
          <button type="button" (click)="addMember()" [disabled]="!newName || !newDob" class="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Save Member</button>
        </div>
      </div>

      <!-- Selected Member Allergy & Quick Actions -->
      <div *ngIf="selectedProfile" class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs font-mono text-teal-700 font-semibold">{{ selectedProfile.patientCode }}</div>
            <div class="text-base font-bold text-slate-900">{{ selectedProfile.fullName }}</div>
          </div>
          <a
            [routerLink]="['/portal/vault']"
            [queryParams]="{ patientId: selectedProfile.id }"
            class="rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
          >
            Health Vault
          </a>
        </div>
        <app-allergy-banner [allergies]="selectedProfile.allergies"></app-allergy-banner>
      </div>

      <!-- Upcoming Visits -->
      <div class="space-y-3">
        <h2 class="text-sm font-bold text-slate-800">Upcoming &amp; Active Visits</h2>
        <div
          *ngFor="let appt of filteredUpcoming"
          class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3"
        >
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="text-xs font-semibold text-teal-700">{{ appt.clinic.name }}</div>
              <div class="font-bold text-slate-900">{{ appt.doctor.user.fullName }}</div>
              <div class="text-xs text-slate-600">
                {{ appt.patient.fullName }} • {{ appt.appointmentDate | date: 'mediumDate' }} at {{ appt.startTime }}
              </div>
            </div>
            <div class="text-right space-y-1">
              <div *ngIf="appt.tokenDisplay" class="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                {{ appt.tokenDisplay }}
              </div>
              <app-status-badge [status]="appt.status"></app-status-badge>
            </div>
          </div>

          <div class="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700 flex justify-between">
            <span>Serving: <strong>{{ appt.liveQueue.currentToken || '-' }}</strong></span>
            <span>Ahead: <strong>{{ appt.liveQueue.patientsAhead }}</strong></span>
            <span>Wait: <strong>~{{ appt.liveQueue.estimatedWaitMinutes }}m</strong></span>
          </div>

          <div class="flex gap-2">
            <button
              *ngIf="appt.status === 'SCHEDULED'"
              type="button"
              (click)="checkIn(appt.id)"
              class="flex-1 rounded-xl bg-amber-600 py-2.5 text-xs font-bold text-white"
            >
              I've Arrived
            </button>
            <a
              *ngIf="appt.publicTrackingToken"
              [routerLink]="['/portal/track', appt.publicTrackingToken]"
              class="flex-1 text-center rounded-xl border border-teal-700 py-2.5 text-xs font-bold text-teal-700"
            >
              Live Tracker
            </a>
          </div>
        </div>
        <div *ngIf="filteredUpcoming.length === 0" class="rounded-2xl bg-white border border-slate-200 p-5 text-center text-xs text-slate-500">
          No upcoming appointments. <a routerLink="/portal/book" class="text-teal-700 font-bold underline">Book a visit</a>
        </div>
      </div>

      <!-- Recent Visits with 1-Tap Rebook -->
      <div class="space-y-3">
        <h2 class="text-sm font-bold text-slate-800">Recent Visits &amp; 1-Tap Rebook</h2>
        <div
          *ngFor="let visit of filteredRecent"
          class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex items-center justify-between gap-3"
        >
          <div class="space-y-0.5">
            <div class="font-bold text-sm text-slate-900">{{ visit.doctor.user.fullName }}</div>
            <div class="text-xs text-slate-500">{{ visit.patient.fullName }} • {{ visit.appointmentDate | date: 'mediumDate' }}</div>
            <div *ngIf="visit.consultation?.chiefComplaints" class="text-xs text-slate-600 truncate max-w-xs">
              {{ visit.consultation?.chiefComplaints }}
            </div>
          </div>
          <a
            [routerLink]="['/portal/book']"
            [queryParams]="{ doctorId: visit.doctor.id, patientId: visit.patient.id }"
            class="rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white whitespace-nowrap"
          >
            Rebook
          </a>
        </div>
      </div>
    </div>
  `,
})
export class PatientHomeComponent implements OnInit {
  dashboard: PatientDashboardData | null = null;
  selectedProfile: PatientPortalProfile | null = null;
  showAddMember = false;

  newName = '';
  newDob = '';
  newGender = Gender.OTHER;
  newRelation = RelationToPrimary.CHILD;
  genders = Object.values(Gender);
  relations = Object.values(RelationToPrimary);

  constructor(private readonly portalService: PatientPortalService) {}

  get filteredUpcoming() {
    const list = this.dashboard?.upcomingAppointments || [];
    if (!this.selectedProfile) return list;
    return list.filter((a) => a.patientId === this.selectedProfile!.id);
  }

  get filteredRecent() {
    const list = this.dashboard?.recentVisits || [];
    if (!this.selectedProfile) return list;
    return list.filter((v) => v.patient.id === this.selectedProfile!.id);
  }

  ngOnInit(): void {
    this.loadDashboard();
  }

  loadDashboard(): void {
    this.portalService.getDashboard().subscribe((data) => {
      this.dashboard = data;
      if (!this.selectedProfile && data.profiles.length > 0) {
        this.selectedProfile = data.profiles[0];
      }
    });
  }

  addMember(): void {
    if (!this.newName || !this.newDob) return;
    this.portalService
      .addFamilyMember({
        fullName: this.newName,
        dateOfBirth: this.newDob,
        gender: this.newGender,
        relationToPrimary: this.newRelation,
      })
      .subscribe(() => {
        this.showAddMember = false;
        this.newName = '';
        this.newDob = '';
        this.loadDashboard();
      });
  }

  checkIn(appointmentId: string): void {
    this.portalService.selfArrive(appointmentId).subscribe(() => this.loadDashboard());
  }
}
