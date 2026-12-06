import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  ApiResponse,
  DosageForm,
  FoodInstruction,
  WhatsappDeliveryStatus,
} from '@clinic/shared-types';
import { Subscription } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  AllergyConflict,
  Appointment,
  Consultation,
  MedicineCatalogItem,
  PrescriptionItem,
} from '../../../core/models/clinic.models';
import { SocketService } from '../../../core/services/socket.service';

@Component({
  selector: 'app-consultation-workspace',
  standalone: false,
  template: `
    <div *ngIf="appointment" class="space-y-5">
      <!-- Patient & Allergy Header -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-2">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-mono font-bold text-teal-700">{{ appointment.patient.patientCode }}</span>
              <span class="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                WhatsApp: {{ appointment.patient.phone || 'No Phone' }}
              </span>
            </div>
            <h1 class="text-lg font-bold text-slate-900">{{ appointment.patient.fullName }}</h1>
            <div class="text-xs text-slate-600">
              {{ appointment.patient.gender }} | Blood Group: {{ appointment.patient.bloodGroup }} | Doctor: {{ appointment.doctor.user.fullName }}
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <app-whatsapp-status-badge
              *ngIf="savedPrescriptionId"
              [status]="deliveryStatus"
              [errorMessage]="deliveryError"
            ></app-whatsapp-status-badge>
            <app-status-badge [status]="appointment.status"></app-status-badge>
          </div>
        </div>
        <app-allergy-banner [allergies]="appointment.patient.allergies"></app-allergy-banner>
      </div>

      <!-- Vitals Capture Card -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-bold text-slate-800">Vitals &amp; Anthropometry</h2>
          <span *ngIf="computedBmi" class="rounded-full bg-teal-50 px-3 py-0.5 text-xs font-bold text-teal-800 border border-teal-200">
            Auto BMI: {{ computedBmi }}
          </span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-sm">
          <input type="number" [(ngModel)]="vitals.systolicBp" placeholder="Sys BP" class="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" [(ngModel)]="vitals.diastolicBp" placeholder="Dia BP" class="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" [(ngModel)]="vitals.pulseBpm" placeholder="Pulse (bpm)" class="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" step="0.1" [(ngModel)]="vitals.temperatureF" placeholder="Temp (F)" class="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" [(ngModel)]="vitals.spo2Percent" placeholder="SpO2 (%)" class="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" step="0.1" [(ngModel)]="vitals.heightCm" placeholder="Height (cm)" class="rounded-lg border border-slate-300 px-2.5 py-2" />
          <input type="number" step="0.1" [(ngModel)]="vitals.weightKg" placeholder="Weight (kg)" class="rounded-lg border border-slate-300 px-2.5 py-2" />
        </div>
        <div class="flex justify-end">
          <button type="button" (click)="saveVitals()" class="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-800">
            Save Vitals
          </button>
        </div>
      </div>

      <!-- Consultation & e-Rx Builder -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
        <h2 class="text-sm font-bold text-slate-800">Doctor Consultation &amp; e-Prescription</h2>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Chief Complaints *</label>
            <textarea [(ngModel)]="chiefComplaints" rows="2" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"></textarea>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Clinical Examination Notes</label>
            <textarea [(ngModel)]="examinationNotes" rows="2" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"></textarea>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Diagnosis Tags (comma separated)</label>
            <input [(ngModel)]="diagnosisTagsInput" placeholder="Acute Pharyngitis, Fever" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Follow-Up Date</label>
            <input type="date" [(ngModel)]="followUpDate" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <!-- Medicine Search & Add -->
        <div class="border-t border-slate-200 pt-4 space-y-3">
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              [(ngModel)]="medSearch"
              (input)="searchMedicines()"
              placeholder="Search medicine catalog (e.g. Augmentin, Dolo, Ibuprofen)..."
              class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button type="button" (click)="addCustomMedicine()" class="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">
              + Custom Drug Row
            </button>
          </div>

          <div *ngIf="medResults.length > 0" class="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200 max-h-40 overflow-y-auto">
            <button
              *ngFor="let m of medResults"
              type="button"
              (click)="addCatalogMedicine(m)"
              class="w-full px-3 py-2 text-left text-xs hover:bg-teal-50 flex justify-between"
            >
              <span><strong>{{ m.brandName }}</strong> ({{ m.strength }}) - {{ m.genericName }}</span>
              <span class="text-teal-700 font-semibold">+ Add</span>
            </button>
          </div>

          <!-- Allergy Conflict Warning -->
          <div *ngIf="allergyConflicts.length > 0" class="rounded-lg border-2 border-red-500 bg-red-50 p-3 space-y-2">
            <div class="text-xs font-bold text-red-800 uppercase">Allergy Conflict Warning</div>
            <div *ngFor="let c of allergyConflicts" class="text-xs text-red-900">
              • <strong>{{ c.drugName }}</strong> conflicts with patient allergy to <strong>{{ c.allergenName }}</strong> ({{ c.severity }})
            </div>
            <label class="flex items-center gap-2 text-xs font-semibold text-red-900">
              <input type="checkbox" [(ngModel)]="allergyOverrideAck" />
              I acknowledge the allergy risk and clinically override this warning
            </label>
            <input
              *ngIf="allergyOverrideAck"
              [(ngModel)]="allergyOverrideReason"
              placeholder="Clinical justification for override..."
              class="w-full rounded border border-red-300 px-2.5 py-1.5 text-xs bg-white"
            />
          </div>

          <!-- Rx Rows -->
          <div class="space-y-2" *ngIf="rxItems.length > 0">
            <div *ngFor="let item of rxItems; let i = index" class="grid grid-cols-2 sm:grid-cols-6 gap-2 rounded-lg bg-slate-50 p-2.5 border border-slate-200 text-xs">
              <input [(ngModel)]="item.drugName" placeholder="Drug Name" class="rounded border border-slate-300 px-2 py-1.5 sm:col-span-2" />
              <input [(ngModel)]="item.strength" placeholder="Strength" class="rounded border border-slate-300 px-2 py-1.5" />
              <input [(ngModel)]="item.frequency" placeholder="1-0-1" class="rounded border border-slate-300 px-2 py-1.5" />
              <input type="number" [(ngModel)]="item.durationDays" placeholder="Days" class="rounded border border-slate-300 px-2 py-1.5" />
              <div class="flex gap-1">
                <select [(ngModel)]="item.foodInstruction" class="flex-1 rounded border border-slate-300 px-1.5 py-1.5">
                  <option *ngFor="let fi of foodInstructions" [value]="fi">{{ fi }}</option>
                </select>
                <button type="button" (click)="removeRxItem(i)" class="px-2 text-red-600 font-bold">X</button>
              </div>
            </div>
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">General Advice</label>
          <input [(ngModel)]="advice" placeholder="Hydration, rest, return if fever persists..." class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div *ngIf="saveError" class="rounded bg-red-50 border border-red-200 p-2 text-xs text-red-700">{{ saveError }}</div>

        <div *ngIf="deliveryStatus === 'FAILED' && deliveryError" class="rounded bg-amber-50 border border-amber-300 p-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
          <span><strong>WhatsApp Error:</strong> {{ deliveryError }}</span>
          <button
            *ngIf="savedPrescriptionId"
            type="button"
            (click)="resendWhatsapp()"
            [disabled]="sendingWhatsapp"
            class="rounded bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {{ sendingWhatsapp ? 'Resending...' : 'Resend PDF' }}
          </button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap items-center gap-2">
            <button
              *ngIf="savedPrescriptionId"
              type="button"
              (click)="downloadPrescriptionPdf()"
              class="rounded-lg border border-teal-700 px-4 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50"
            >
              Download Rx PDF (QR)
            </button>
            <button
              *ngIf="savedPrescriptionId && (deliveryStatus === 'NOT_SENT' || deliveryStatus === 'FAILED')"
              type="button"
              (click)="resendWhatsapp()"
              [disabled]="sendingWhatsapp"
              class="rounded-lg border border-emerald-600 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
            >
              {{ sendingWhatsapp ? 'Sending...' : 'Resend PDF' }}
            </button>
          </div>

          <div class="flex flex-wrap gap-2 ml-auto">
            <button
              type="button"
              (click)="saveConsultation(false, false)"
              [disabled]="saving"
              class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              Save Draft
            </button>
            <button
              type="button"
              (click)="saveConsultation(true, false)"
              [disabled]="saving"
              class="rounded-lg border border-teal-700 bg-white px-4 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
            >
              Save Only
            </button>
            <button
              type="button"
              (click)="saveConsultation(true, true)"
              [disabled]="saving"
              class="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-2"
            >
              <span>{{ saving ? 'Saving & Sending...' : 'Save & Send on WhatsApp' }}</span>
              <span class="rounded bg-emerald-800/70 px-1.5 py-0.5 text-[10px]">
                {{ appointment.patient.phone }}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class ConsultationWorkspaceComponent implements OnInit, OnDestroy {
  appointment: Appointment | null = null;
  vitals: {
    systolicBp?: number;
    diastolicBp?: number;
    pulseBpm?: number;
    temperatureF?: number;
    spo2Percent?: number;
    heightCm?: number;
    weightKg?: number;
  } = {};

  chiefComplaints = '';
  examinationNotes = '';
  diagnosisTagsInput = '';
  followUpDate = '';
  advice = '';

  medSearch = '';
  medResults: MedicineCatalogItem[] = [];
  rxItems: PrescriptionItem[] = [];
  allergyConflicts: AllergyConflict[] = [];
  allergyOverrideAck = false;
  allergyOverrideReason = '';

  savedPrescriptionId: string | null = null;
  deliveryStatus: WhatsappDeliveryStatus = WhatsappDeliveryStatus.NOT_SENT;
  deliveryError: string | null = null;

  saving = false;
  sendingWhatsapp = false;
  saveError = '';

  foodInstructions = Object.values(FoodInstruction);
  private subs = new Subscription();

  constructor(
    private readonly route: ActivatedRoute,
    private readonly http: HttpClient,
    private readonly socketService: SocketService
  ) {}

  get computedBmi(): string | null {
    if (!this.vitals.heightCm || !this.vitals.weightKg || this.vitals.heightCm <= 0) return null;
    const m = this.vitals.heightCm / 100;
    return (this.vitals.weightKg / (m * m)).toFixed(1);
  }

  ngOnInit(): void {
    const apptId = this.route.snapshot.paramMap.get('appointmentId');
    if (apptId) this.loadAppointmentContext(apptId);

    this.subs.add(
      this.socketService.prescriptionDeliveryUpdates$.subscribe((evt) => {
        if (this.savedPrescriptionId && evt.prescriptionId === this.savedPrescriptionId) {
          this.deliveryStatus = evt.deliveryStatus;
          this.deliveryError = evt.deliveryError ?? null;
        }
      })
    );
  }

  loadAppointmentContext(apptId: string): void {
    this.http
      .get<ApiResponse<Appointment[]>>(`${environment.apiUrl}/appointments`, {
        params: { date: new Date().toISOString().slice(0, 10) },
      })
      .subscribe((res) => {
        const found = res.data.find((a) => a.id === apptId) || null;
        this.appointment = found;
        if (found?.vitalRecord) {
          this.vitals = {
            systolicBp: found.vitalRecord.systolicBp ?? undefined,
            diastolicBp: found.vitalRecord.diastolicBp ?? undefined,
            pulseBpm: found.vitalRecord.pulseBpm ?? undefined,
            temperatureF: found.vitalRecord.temperatureF ? Number(found.vitalRecord.temperatureF) : undefined,
            spo2Percent: found.vitalRecord.spo2Percent ?? undefined,
            heightCm: found.vitalRecord.heightCm ? Number(found.vitalRecord.heightCm) : undefined,
            weightKg: found.vitalRecord.weightKg ? Number(found.vitalRecord.weightKg) : undefined,
          };
        }
        if (found) {
          this.chiefComplaints = found.chiefComplaint || '';
          this.loadExistingConsultation(found.id);
        }
      });
  }

  loadExistingConsultation(apptId: string): void {
    this.http
      .get<ApiResponse<Consultation | null>>(`${environment.apiUrl}/emr/appointments/${apptId}/consultation`)
      .subscribe((res) => {
        if (!res.data) return;
        const c = res.data;
        this.chiefComplaints = c.chiefComplaints;
        this.examinationNotes = c.examinationNotes || '';
        this.diagnosisTagsInput = c.diagnosisTags.join(', ');
        this.followUpDate = c.followUpDate ? c.followUpDate.slice(0, 10) : '';
        this.advice = c.advice || '';
        if (c.prescription) {
          this.savedPrescriptionId = c.prescription.id;
          this.rxItems = c.prescription.items;
          this.deliveryStatus = c.prescription.deliveryStatus || WhatsappDeliveryStatus.NOT_SENT;
          this.deliveryError = c.prescription.deliveryError ?? null;
        }
      });
  }

  saveVitals(): void {
    if (!this.appointment) return;
    this.http
      .post(`${environment.apiUrl}/emr/vitals`, {
        appointmentId: this.appointment.id,
        ...this.vitals,
      })
      .subscribe();
  }

  searchMedicines(): void {
    if (this.medSearch.trim().length < 2) {
      this.medResults = [];
      return;
    }
    this.http
      .get<ApiResponse<MedicineCatalogItem[]>>(`${environment.apiUrl}/admin/medicines`, {
        params: { q: this.medSearch },
      })
      .subscribe((res) => (this.medResults = res.data));
  }

  addCatalogMedicine(m: MedicineCatalogItem): void {
    this.rxItems.push({
      medicineId: m.id,
      drugName: m.brandName,
      genericName: m.genericName,
      strength: m.strength,
      dosageForm: m.dosageForm,
      frequency: m.defaultFrequency || '1-0-1',
      durationDays: m.defaultDurationDays || 5,
      foodInstruction: m.defaultFoodInstruction,
    });
    this.medSearch = '';
    this.medResults = [];
    this.checkAllergyConflicts();
  }

  addCustomMedicine(): void {
    this.rxItems.push({
      drugName: '',
      strength: '500 mg',
      dosageForm: DosageForm.TABLET,
      frequency: '1-0-1',
      durationDays: 5,
      foodInstruction: FoodInstruction.AFTER_FOOD,
    });
  }

  removeRxItem(index: number): void {
    this.rxItems.splice(index, 1);
    this.checkAllergyConflicts();
  }

  checkAllergyConflicts(): void {
    if (!this.appointment || this.rxItems.length === 0) {
      this.allergyConflicts = [];
      return;
    }
    this.http
      .post<ApiResponse<{ conflicts: AllergyConflict[] }>>(
        `${environment.apiUrl}/emr/patients/${this.appointment.patientId}/check-allergies`,
        {
          items: this.rxItems.map((i) => ({
            medicineId: i.medicineId,
            drugName: i.drugName || 'Unnamed',
            genericName: i.genericName,
          })),
        }
      )
      .subscribe((res) => (this.allergyConflicts = res.data.conflicts));
  }

  saveConsultation(finalize: boolean, sendToWhatsapp: boolean): void {
    if (!this.appointment) return;
    this.saveError = '';
    this.saving = true;

    this.http
      .post<
        ApiResponse<{
          prescription: {
            id: string;
            deliveryStatus?: WhatsappDeliveryStatus;
            deliveryError?: string | null;
          } | null;
        }>
      >(`${environment.apiUrl}/consultations/${this.appointment.id}/prescription`, {
        chiefComplaints: this.chiefComplaints,
        examinationNotes: this.examinationNotes || null,
        diagnosisTags: this.diagnosisTagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        followUpDate: this.followUpDate || null,
        advice: this.advice || null,
        finalize,
        sendToWhatsapp,
        items: this.rxItems,
        allergyOverrideAck: this.allergyOverrideAck,
        allergyOverrideReason: this.allergyOverrideReason || null,
      })
      .subscribe({
        next: (res) => {
          this.saving = false;
          const rx = res.data.prescription;
          this.savedPrescriptionId = rx?.id || null;
          if (rx?.deliveryStatus) {
            this.deliveryStatus = rx.deliveryStatus;
            this.deliveryError = rx.deliveryError ?? null;
          }
          if (finalize && this.appointment) {
            this.appointment = { ...this.appointment, status: 'COMPLETED' as any };
          }
        },
        error: (err) => {
          this.saving = false;
          this.saveError = err?.error?.error?.message || 'Unable to save consultation';
        },
      });
  }

  resendWhatsapp(): void {
    if (!this.savedPrescriptionId) return;
    this.sendingWhatsapp = true;
    this.http
      .post<
        ApiResponse<{
          deliveryStatus: WhatsappDeliveryStatus;
          deliveryError?: string | null;
        }>
      >(`${environment.apiUrl}/prescriptions/${this.savedPrescriptionId}/send-whatsapp`, {})
      .subscribe({
        next: (res) => {
          this.sendingWhatsapp = false;
          this.deliveryStatus = res.data.deliveryStatus;
          this.deliveryError = res.data.deliveryError ?? null;
        },
        error: () => {
          this.sendingWhatsapp = false;
        },
      });
  }

  downloadPrescriptionPdf(): void {
    if (!this.savedPrescriptionId) return;
    window.open(
      `${environment.apiUrl}/emr/prescriptions/${this.savedPrescriptionId}/pdf`,
      '_blank'
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }
}
