import { HttpClient } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AllergySeverity, ApiResponse, DocumentCategory } from '@clinic/shared-types';
import { environment } from '../../../../environments/environment';
import { Patient } from '../../../core/models/clinic.models';
import { CordovaDeviceService } from '../../../core/services/cordova-device.service';

@Component({
  selector: 'app-patient-detail',
  standalone: false,
  template: `
    <div *ngIf="patient" class="space-y-6">
      <div class="rounded-xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div class="text-xs font-mono font-bold text-teal-700">{{ patient.patientCode }}</div>
            <h1 class="text-2xl font-bold text-slate-900">{{ patient.fullName }}</h1>
            <div class="text-xs text-slate-600 mt-1">
              {{ patient.gender }} | DOB: {{ patient.dateOfBirth | date: 'mediumDate' }} | Blood Group: {{ patient.bloodGroup }} | Tel: {{ patient.phone }}
            </div>
          </div>
          <div class="text-xs text-slate-600" *ngIf="patient.emergencyContactName">
            Emergency: <span class="font-semibold">{{ patient.emergencyContactName }}</span> ({{ patient.emergencyContactPhone }})
          </div>
        </div>

        <app-allergy-banner [allergies]="patient.allergies"></app-allergy-banner>

        <div *ngIf="patient.chronicConditions.length > 0" class="flex flex-wrap gap-1.5">
          <span class="text-xs font-semibold text-slate-600 mr-1">Chronic Conditions:</span>
          <span *ngFor="let c of patient.chronicConditions" class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
            {{ c }}
          </span>
        </div>
      </div>

      <!-- Add Allergy + Document Upload / Cordova Camera Scan -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <h2 class="text-sm font-bold text-slate-800">Record Drug Allergy</h2>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input [(ngModel)]="newAllergen" placeholder="Allergen (e.g. Sulfa)" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <select [(ngModel)]="newAllergySeverity" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option *ngFor="let s of severities" [value]="s">{{ s }}</option>
            </select>
            <button type="button" (click)="addAllergy()" class="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700">
              Add Allergy
            </button>
          </div>
        </div>

        <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <h2 class="text-sm font-bold text-slate-800">Upload Medical Document / Camera Scan</h2>
          <div class="flex flex-wrap gap-2 items-center">
            <input [(ngModel)]="docTitle" placeholder="Document Title" class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <select [(ngModel)]="docCategory" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option *ngFor="let c of categories" [value]="c">{{ c }}</option>
            </select>
            <input type="file" (change)="onFileSelected($event)" class="text-xs" />
            <button
              *ngIf="cordovaDevice.isCordovaAvailable"
              type="button"
              (click)="scanWithCamera()"
              class="rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white"
            >
              Scan with Camera
            </button>
          </div>
          <div class="divide-y divide-slate-100 text-xs" *ngIf="patient.documents?.length">
            <div *ngFor="let d of patient.documents" class="py-2 flex items-center justify-between">
              <span>{{ d.title }} ({{ d.category }})</span>
              <a
                [href]="getDocUrl(d.id)"
                target="_blank"
                class="text-teal-700 font-semibold hover:underline"
              >
                View
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class PatientDetailComponent implements OnInit {
  patient: Patient | null = null;
  newAllergen = '';
  newAllergySeverity = AllergySeverity.MODERATE;
  severities = Object.values(AllergySeverity);

  docTitle = '';
  docCategory = DocumentCategory.LAB_REPORT;
  categories = Object.values(DocumentCategory);

  constructor(
    private readonly route: ActivatedRoute,
    private readonly http: HttpClient,
    public readonly cordovaDevice: CordovaDeviceService
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) this.loadPatient(id);
  }

  loadPatient(id: string): void {
    this.http
      .get<ApiResponse<Patient>>(`${environment.apiUrl}/patients/${id}`)
      .subscribe((res) => (this.patient = res.data));
  }

  addAllergy(): void {
    if (!this.patient || !this.newAllergen.trim()) return;
    this.http
      .post(`${environment.apiUrl}/patients/${this.patient.id}/allergies`, {
        allergenName: this.newAllergen.trim(),
        severity: this.newAllergySeverity,
      })
      .subscribe(() => {
        this.newAllergen = '';
        this.loadPatient(this.patient!.id);
      });
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.uploadFile(file);
  }

  async scanWithCamera(): Promise<void> {
    try {
      const file = await this.cordovaDevice.captureDocumentPhoto();
      this.uploadFile(file);
    } catch (err) {
      console.error('Camera scan failed:', err);
    }
  }

  private uploadFile(file: File): void {
    if (!this.patient) return;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', this.docTitle || file.name);
    formData.append('category', this.docCategory);

    this.http
      .post(`${environment.apiUrl}/patients/${this.patient.id}/documents`, formData)
      .subscribe(() => {
        this.docTitle = '';
        this.loadPatient(this.patient!.id);
      });
  }

  getDocUrl(docId: string): string {
    return `${environment.apiUrl}/patients/${this.patient?.id}/documents/${docId}/download`;
  }
}
