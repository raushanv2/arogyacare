import { HttpClient } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { AllergySeverity, ApiResponse, BloodGroup, Gender } from '@clinic/shared-types';
import { environment } from '../../../../environments/environment';
import { Patient } from '../../../core/models/clinic.models';

@Component({
  selector: 'app-patient-list',
  standalone: false,
  template: `
    <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 class="text-xl font-bold text-slate-900">Patients Directory</h1>
        <button
          type="button"
          (click)="showCreateModal = !showCreateModal"
          class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
        >
          {{ showCreateModal ? 'Close Form' : '+ New Patient' }}
        </button>
      </div>

      <!-- Registration Form -->
      <div *ngIf="showCreateModal" class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
        <h2 class="text-sm font-bold text-slate-800 mb-3">Register New Patient (Auto-ID CLN-YYYY-XXXX)</h2>
        <form [formGroup]="form" (ngSubmit)="createPatient()" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <input formControlName="fullName" placeholder="Full Name *" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input type="date" formControlName="dateOfBirth" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <select formControlName="gender" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option *ngFor="let g of genders" [value]="g">{{ g }}</option>
          </select>
          <input formControlName="phone" placeholder="Phone *" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <select formControlName="bloodGroup" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option *ngFor="let bg of bloodGroups" [value]="bg">{{ bg }}</option>
          </select>
          <input formControlName="chronicConditions" placeholder="Chronic Conditions (comma separated)" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input formControlName="allergenName" placeholder="Drug Allergy (e.g. Penicillin)" class="rounded-lg border border-red-300 bg-red-50/40 px-3 py-2 text-sm" />
          <select formControlName="allergySeverity" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option *ngFor="let sev of severities" [value]="sev">{{ sev }}</option>
          </select>
          <input formControlName="emergencyContactName" placeholder="Emergency Contact Name" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input formControlName="emergencyContactPhone" placeholder="Emergency Contact Phone" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <div class="sm:col-span-2 lg:col-span-3 flex justify-end">
            <button
              type="submit"
              [disabled]="form.invalid || saving"
              class="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {{ saving ? 'Saving...' : 'Create Patient' }}
            </button>
          </div>
        </form>
      </div>

      <!-- Search Bar -->
      <div class="flex gap-2">
        <input
          [(ngModel)]="searchQuery"
          (keyup.enter)="loadPatients()"
          placeholder="Search by Patient ID (CLN-...), Name, or Phone..."
          class="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <button
          type="button"
          (click)="loadPatients()"
          class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Search
        </button>
      </div>

      <!-- List -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <a
          *ngFor="let p of patients"
          [routerLink]="['/patients', p.id]"
          class="block rounded-xl bg-white border border-slate-200 p-4 shadow-sm hover:border-teal-500 transition space-y-2"
        >
          <div class="flex items-center justify-between">
            <div>
              <span class="text-xs font-mono font-semibold text-teal-700">{{ p.patientCode }}</span>
              <h3 class="text-base font-bold text-slate-900">{{ p.fullName }}</h3>
            </div>
            <span class="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {{ p.gender }} | {{ p.bloodGroup }}
            </span>
          </div>
          <div class="text-xs text-slate-600">Tel: {{ p.phone }}</div>
          <app-allergy-banner [allergies]="p.allergies"></app-allergy-banner>
        </a>
      </div>
    </div>
  `,
})
export class PatientListComponent implements OnInit {
  patients: Patient[] = [];
  searchQuery = '';
  showCreateModal = false;
  saving = false;

  genders = Object.values(Gender);
  bloodGroups = Object.values(BloodGroup);
  severities = Object.values(AllergySeverity);

  form = this.fb.group({
    fullName: ['', Validators.required],
    dateOfBirth: ['', Validators.required],
    gender: [Gender.MALE, Validators.required],
    phone: ['', Validators.required],
    bloodGroup: [BloodGroup.UNKNOWN],
    chronicConditions: [''],
    allergenName: [''],
    allergySeverity: [AllergySeverity.MODERATE],
    emergencyContactName: [''],
    emergencyContactPhone: [''],
  });

  constructor(
    private readonly http: HttpClient,
    private readonly fb: FormBuilder
  ) {}

  ngOnInit(): void {
    this.loadPatients();
  }

  loadPatients(): void {
    this.http
      .get<ApiResponse<Patient[]>>(`${environment.apiUrl}/patients`, {
        params: { q: this.searchQuery },
      })
      .subscribe((res) => (this.patients = res.data));
  }

  createPatient(): void {
    if (this.form.invalid) return;
    this.saving = true;
    const v = this.form.getRawValue();
    const payload = {
      fullName: v.fullName,
      dateOfBirth: v.dateOfBirth,
      gender: v.gender,
      phone: v.phone,
      bloodGroup: v.bloodGroup,
      chronicConditions: v.chronicConditions
        ? v.chronicConditions.split(',').map((s) => s.trim()).filter(Boolean)
        : [],
      allergies: v.allergenName?.trim()
        ? [{ allergenName: v.allergenName.trim(), severity: v.allergySeverity }]
        : [],
      emergencyContactName: v.emergencyContactName || undefined,
      emergencyContactPhone: v.emergencyContactPhone || undefined,
    };

    this.http.post<ApiResponse<Patient>>(`${environment.apiUrl}/patients`, payload).subscribe({
      next: () => {
        this.saving = false;
        this.showCreateModal = false;
        this.form.reset({ gender: Gender.MALE, bloodGroup: BloodGroup.UNKNOWN, allergySeverity: AllergySeverity.MODERATE });
        this.loadPatients();
      },
      error: () => {
        this.saving = false;
      },
    });
  }
}
