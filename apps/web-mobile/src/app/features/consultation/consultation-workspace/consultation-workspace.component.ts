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

interface PrescriptionPreset {
  id: string;
  name: string;
  diagnosisTags: string[];
  advice: string;
  items: PrescriptionItem[];
  isCustom?: boolean;
}

interface ConsultationContextPayload {
  appointment: Appointment & {
    patient: Appointment['patient'] & {
      chronicConditions?: string[];
      whatsappOptIn?: boolean;
    };
  };
  consultation: Consultation | null;
  prescription: Consultation['prescription'] | null;
}

const CUSTOM_PRESETS_STORAGE_KEY = 'clinic_rx_custom_presets_v1';

const BUILT_IN_PRESETS: PrescriptionPreset[] = [
  {
    id: 'viral-fever',
    name: 'Viral Fever',
    diagnosisTags: ['Acute Viral Fever'],
    advice: 'Adequate hydration, tepid sponging if fever > 101°F, rest for 3 days.',
    items: [
      {
        drugName: 'Paracetamol',
        genericName: 'Acetaminophen',
        strength: '650 mg',
        dosageForm: DosageForm.TABLET,
        frequency: '1-0-1',
        durationDays: 5,
        quantity: 10,
        foodInstruction: FoodInstruction.AFTER_FOOD,
        instructions: 'Take SOS if temp > 100°F (min 6h gap)',
      },
      {
        drugName: 'Cetirizine',
        genericName: 'Cetirizine',
        strength: '10 mg',
        dosageForm: DosageForm.TABLET,
        frequency: '0-0-1',
        durationDays: 5,
        quantity: 5,
        foodInstruction: FoodInstruction.ANYTIME,
        instructions: 'At bedtime',
      },
    ],
  },
  {
    id: 'urti',
    name: 'URTI',
    diagnosisTags: ['Upper Respiratory Tract Infection'],
    advice: 'Warm saline gargles twice daily, steam inhalation, avoid cold drinks.',
    items: [
      {
        drugName: 'Amoxicillin + Clavulanate',
        genericName: 'Amoxicillin + Clavulanic Acid',
        strength: '625 mg',
        dosageForm: DosageForm.TABLET,
        frequency: '1-0-1',
        durationDays: 5,
        quantity: 10,
        foodInstruction: FoodInstruction.AFTER_FOOD,
        instructions: 'Complete full course',
      },
      {
        drugName: 'Levocetirizine + Montelukast',
        genericName: 'Levocetirizine + Montelukast',
        strength: '5 mg / 10 mg',
        dosageForm: DosageForm.TABLET,
        frequency: '0-0-1',
        durationDays: 7,
        quantity: 7,
        foodInstruction: FoodInstruction.ANYTIME,
        instructions: 'At bedtime',
      },
      {
        drugName: 'Paracetamol',
        genericName: 'Acetaminophen',
        strength: '500 mg',
        dosageForm: DosageForm.TABLET,
        frequency: 'SOS',
        durationDays: 5,
        quantity: 6,
        foodInstruction: FoodInstruction.AFTER_FOOD,
        instructions: 'For fever or body ache',
      },
    ],
  },
  {
    id: 'gastritis',
    name: 'Acute Gastritis',
    diagnosisTags: ['Acute Gastritis', 'Acid Peptic Disorder'],
    advice: 'Small frequent bland meals, avoid spicy/oily food, caffeine, and late dinners.',
    items: [
      {
        drugName: 'Pantoprazole + Domperidone',
        genericName: 'Pantoprazole + Domperidone',
        strength: '40 mg / 30 mg',
        dosageForm: DosageForm.CAPSULE,
        frequency: '1-0-0',
        durationDays: 14,
        quantity: 14,
        foodInstruction: FoodInstruction.BEFORE_FOOD,
        instructions: '30 mins before breakfast',
      },
      {
        drugName: 'Sucralfate Suspension',
        genericName: 'Sucralfate',
        strength: '1000 mg / 10 ml',
        dosageForm: DosageForm.SYRUP,
        frequency: '1-0-1',
        durationDays: 7,
        quantity: 1,
        foodInstruction: FoodInstruction.BEFORE_FOOD,
        instructions: '10 ml twice daily before meals',
      },
    ],
  },
];

@Component({
  selector: 'app-consultation-workspace',
  standalone: false,
  template: `
    <div *ngIf="loadingContext" class="rounded-xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
      Loading patient chart &amp; consultation context...
    </div>

    <div *ngIf="!loadingContext && contextError" class="rounded-xl bg-red-50 border border-red-200 p-5 text-sm text-red-800">
      {{ contextError }}
    </div>

    <div *ngIf="appointment && !loadingContext" class="space-y-4 pb-8">
      <!-- 1. Clinical Context Header -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div class="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-mono font-bold px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                {{ appointment.patient.patientCode }}
              </span>
              <span *ngIf="appointment.tokenDisplay" class="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                Token {{ appointment.tokenDisplay }}
              </span>
              <span class="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                WhatsApp: {{ appointment.patient.phone || 'No Phone' }}
              </span>
              <span
                *ngIf="appointment.patient.whatsappOptIn === false"
                class="rounded-full bg-amber-50 border border-amber-300 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800"
              >
                WhatsApp Opt-Out
              </span>
            </div>

            <div class="flex flex-wrap items-baseline gap-2">
              <h1 class="text-lg sm:text-xl font-bold text-slate-900">{{ appointment.patient.fullName }}</h1>
              <span class="text-xs font-semibold text-slate-600">
                {{ patientAgeLabel }} • {{ appointment.patient.gender }} • {{ formatBloodGroup(appointment.patient.bloodGroup) }}
              </span>
            </div>

            <div class="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Attending: <strong>{{ appointment.doctor.user.fullName }}</strong></span>
              <span *ngIf="savedPrescriptionNumber" class="font-mono font-semibold text-teal-700">
                Rx: {{ savedPrescriptionNumber }}
              </span>
            </div>

            <div *ngIf="appointment.patient.chronicConditions?.length" class="flex flex-wrap items-center gap-1.5 pt-1">
              <span class="text-[11px] font-semibold text-slate-500">Chronic:</span>
              <span
                *ngFor="let cond of appointment.patient.chronicConditions"
                class="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-900"
              >
                {{ cond }}
              </span>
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

        <!-- Latest Vitals Strip -->
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="font-bold text-slate-700 uppercase tracking-wide text-[11px]">Latest Vitals:</span>
            <span *ngIf="vitals.systolicBp || vitals.diastolicBp" class="rounded bg-white border border-slate-200 px-2 py-0.5 font-medium text-slate-800">
              BP {{ vitals.systolicBp || '--' }}/{{ vitals.diastolicBp || '--' }} mmHg
            </span>
            <span *ngIf="vitals.pulseBpm" class="rounded bg-white border border-slate-200 px-2 py-0.5 font-medium text-slate-800">
              Pulse {{ vitals.pulseBpm }} bpm
            </span>
            <span *ngIf="vitals.temperatureF" class="rounded bg-white border border-slate-200 px-2 py-0.5 font-medium text-slate-800">
              Temp {{ vitals.temperatureF }}°F
            </span>
            <span *ngIf="vitals.spo2Percent" class="rounded bg-white border border-slate-200 px-2 py-0.5 font-medium text-slate-800">
              SpO2 {{ vitals.spo2Percent }}%
            </span>
            <span *ngIf="vitals.weightKg" class="rounded bg-white border border-slate-200 px-2 py-0.5 font-medium text-slate-800">
              Wt {{ vitals.weightKg }} kg
            </span>
            <span *ngIf="computedBmi" class="rounded bg-teal-50 border border-teal-200 px-2 py-0.5 font-semibold text-teal-800">
              BMI {{ computedBmi }}
            </span>
            <span
              *ngIf="!vitals.systolicBp && !vitals.pulseBpm && !vitals.temperatureF && !vitals.spo2Percent && !vitals.weightKg"
              class="text-slate-500 italic"
            >
              No vitals recorded yet
            </span>
          </div>
          <button
            type="button"
            (click)="showVitalsEditor = !showVitalsEditor"
            class="text-xs font-semibold text-teal-700 hover:text-teal-900 underline"
          >
            {{ showVitalsEditor ? 'Hide Vitals Form' : 'Record / Edit Vitals' }}
          </button>
        </div>

        <!-- Prominent Allergy Banner -->
        <app-allergy-banner [allergies]="appointment.patient.allergies"></app-allergy-banner>
      </div>

      <!-- Collapsible Vitals Capture Card -->
      <div *ngIf="showVitalsEditor" class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-bold text-slate-800">Vitals &amp; Anthropometry</h2>
          <div class="flex items-center gap-2">
            <span *ngIf="vitalsSavedMsg" class="text-xs font-semibold text-emerald-700">{{ vitalsSavedMsg }}</span>
            <span *ngIf="computedBmi" class="rounded-full bg-teal-50 px-3 py-0.5 text-xs font-bold text-teal-800 border border-teal-200">
              Auto BMI: {{ computedBmi }}
            </span>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-sm">
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Sys BP</label>
            <input type="number" [(ngModel)]="vitals.systolicBp" placeholder="120" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Dia BP</label>
            <input type="number" [(ngModel)]="vitals.diastolicBp" placeholder="80" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Pulse (bpm)</label>
            <input type="number" [(ngModel)]="vitals.pulseBpm" placeholder="76" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Temp (°F)</label>
            <input type="number" step="0.1" [(ngModel)]="vitals.temperatureF" placeholder="98.6" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">SpO2 (%)</label>
            <input type="number" [(ngModel)]="vitals.spo2Percent" placeholder="98" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Height (cm)</label>
            <input type="number" step="0.1" [(ngModel)]="vitals.heightCm" placeholder="170" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Weight (kg)</label>
            <input type="number" step="0.1" [(ngModel)]="vitals.weightKg" placeholder="68" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          </div>
        </div>
        <div class="flex justify-end">
          <button
            type="button"
            (click)="saveVitals()"
            [disabled]="savingVitals"
            class="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            {{ savingVitals ? 'Saving Vitals...' : 'Save Vitals' }}
          </button>
        </div>
      </div>

      <!-- 2. Quick Prescription Templates -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-xs font-bold text-slate-800 uppercase tracking-wide">Quick Prescription Templates</h2>
            <p class="text-[11px] text-slate-500">One click loads preset medicines &amp; advice (editable before saving)</p>
          </div>
          <div class="flex items-center gap-1.5">
            <input
              *ngIf="showSavePresetInput"
              [(ngModel)]="newPresetName"
              placeholder="Preset name (e.g. Pediatric Cough)"
              class="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
            />
            <button
              *ngIf="showSavePresetInput"
              type="button"
              (click)="saveCurrentAsPreset()"
              class="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Save Preset
            </button>
            <button
              type="button"
              (click)="showSavePresetInput = !showSavePresetInput"
              class="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {{ showSavePresetInput ? 'Cancel' : '+ Save Current as Preset' }}
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <div
            *ngFor="let preset of allPresets"
            class="inline-flex items-center rounded-full border border-teal-200 bg-teal-50/70 text-xs overflow-hidden"
          >
            <button
              type="button"
              (click)="applyPreset(preset)"
              class="px-3 py-1 font-semibold text-teal-900 hover:bg-teal-100"
            >
              {{ preset.name }} ({{ preset.items.length }})
            </button>
            <button
              *ngIf="preset.isCustom"
              type="button"
              (click)="deleteCustomPreset(preset.id)"
              title="Remove custom preset"
              class="px-2 py-1 text-teal-700 hover:bg-red-100 hover:text-red-700 font-bold border-l border-teal-200"
            >
              ×
            </button>
          </div>
        </div>
      </div>

      <!-- 3. Consultation & e-Rx Builder -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-bold text-slate-800">Diagnosis, Clinical Notes &amp; e-Rx Builder</h2>
          <span class="text-[11px] text-slate-500">{{ rxItems.length }} medicine{{ rxItems.length === 1 ? '' : 's' }} in Rx</span>
        </div>

        <!-- Diagnosis & Notes Grid -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Chief Complaints *</label>
            <textarea
              [(ngModel)]="chiefComplaints"
              rows="2"
              placeholder="e.g. Fever with throat pain x 2 days, dry cough..."
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            ></textarea>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Clinical Examination Notes</label>
            <textarea
              [(ngModel)]="examinationNotes"
              rows="2"
              placeholder="Throat congested, chest clear, abdomen soft..."
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            ></textarea>
          </div>

          <!-- Diagnosis Tag Chips -->
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Diagnosis (Provisional / Final Tags)</label>
            <div class="flex gap-2">
              <input
                [(ngModel)]="diagnosisDraft"
                (keydown.enter)="addDiagnosisTag($event)"
                placeholder="Type diagnosis & press Enter (e.g. Acute Pharyngitis)"
                class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
              <button
                type="button"
                (click)="addDiagnosisTag()"
                class="rounded-lg border border-teal-700 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
              >
                + Add
              </button>
            </div>
            <div *ngIf="diagnosisTags.length > 0" class="flex flex-wrap gap-1.5 mt-2">
              <span
                *ngFor="let tag of diagnosisTags; let idx = index"
                class="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-800"
              >
                {{ tag }}
                <button type="button" (click)="removeDiagnosisTag(idx)" class="text-slate-500 hover:text-red-600 font-bold">×</button>
              </span>
            </div>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Follow-Up Date</label>
            <input
              type="date"
              [(ngModel)]="followUpDate"
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <!-- Medicine Search & Line-Item Builder -->
        <div class="border-t border-slate-200 pt-4 space-y-3">
          <div class="flex flex-col sm:flex-row gap-2">
            <div class="relative flex-1">
              <input
                [(ngModel)]="medSearch"
                (input)="searchMedicines()"
                placeholder="Search medicine catalog (e.g. Augmentin, Dolo, Pantoprazole)..."
                class="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="button"
              (click)="addCustomMedicine()"
              class="rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
            >
              + Custom Medicine Row
            </button>
          </div>

          <!-- Autocomplete Results -->
          <div
            *ngIf="medSearch.trim().length >= 2"
            class="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200 max-h-48 overflow-y-auto"
          >
            <div *ngIf="searchingMedicines" class="px-3 py-2 text-xs text-slate-500">Searching medicine catalog...</div>
            <button
              *ngFor="let m of medResults"
              type="button"
              (click)="addCatalogMedicine(m)"
              class="w-full px-3 py-2 text-left text-xs hover:bg-teal-50 flex items-center justify-between gap-2"
            >
              <div>
                <span class="font-bold text-slate-900">{{ m.brandName }}</span>
                <span class="text-slate-600"> ({{ m.strength }} • {{ m.dosageForm }})</span>
                <div class="text-[11px] text-slate-500">{{ m.genericName }}</div>
              </div>
              <span class="text-teal-700 font-semibold shrink-0">+ Add</span>
            </button>
            <div
              *ngIf="!searchingMedicines && medResults.length === 0"
              class="px-3 py-2 text-xs text-slate-600 flex items-center justify-between gap-2"
            >
              <span>No catalog match for "{{ medSearch.trim() }}".</span>
              <button
                type="button"
                (click)="addCustomMedicine(medSearch.trim())"
                class="rounded bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
              >
                + Add "{{ medSearch.trim() }}" as Custom
              </button>
            </div>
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

          <!-- Empty Rx State -->
          <div *ngIf="rxItems.length === 0" class="rounded-lg border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
            No medicines added yet. Search the catalog above, pick a Quick Template, or click <strong>+ Custom Medicine Row</strong>.
          </div>

          <!-- Medicine Line Items -->
          <div class="space-y-3" *ngIf="rxItems.length > 0">
            <div
              *ngFor="let item of rxItems; let i = index"
              class="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-3"
            >
              <!-- Row Top Header: Index + Reorder + Delete -->
              <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div class="flex items-center gap-2">
                  <span class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                    {{ i + 1 }}
                  </span>
                  <span class="text-xs font-bold text-slate-800">
                    {{ item.drugName || 'New Medicine' }} {{ item.strength }}
                  </span>
                </div>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    (click)="moveRxItem(i, -1)"
                    [disabled]="i === 0"
                    class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    title="Move Up"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    (click)="moveRxItem(i, 1)"
                    [disabled]="i === rxItems.length - 1"
                    class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    title="Move Down"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    (click)="removeRxItem(i)"
                    class="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <!-- Medicine Name, Strength, Dosage Form, Qty -->
              <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div class="sm:col-span-5">
                  <label class="block text-[11px] font-semibold text-slate-600 mb-1">Medicine Name *</label>
                  <input
                    [(ngModel)]="item.drugName"
                    (blur)="checkAllergyConflicts()"
                    placeholder="e.g. Amoxicillin"
                    class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div class="sm:col-span-3">
                  <label class="block text-[11px] font-semibold text-slate-600 mb-1">Strength *</label>
                  <input
                    [(ngModel)]="item.strength"
                    placeholder="e.g. 500 mg"
                    class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div class="sm:col-span-2">
                  <label class="block text-[11px] font-semibold text-slate-600 mb-1">Form</label>
                  <select [(ngModel)]="item.dosageForm" class="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                    <option *ngFor="let df of dosageForms" [value]="df">{{ df }}</option>
                  </select>
                </div>
                <div class="sm:col-span-2">
                  <label class="block text-[11px] font-semibold text-slate-600 mb-1">Qty / Units</label>
                  <input
                    type="number"
                    min="1"
                    [(ngModel)]="item.quantity"
                    placeholder="e.g. 10"
                    class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>

              <!-- Frequency, Timing/Food Instruction, Duration -->
              <div class="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
                <!-- Dosage / Frequency -->
                <div class="space-y-1.5">
                  <label class="block text-[11px] font-semibold text-slate-600">Dosage / Frequency *</label>
                  <input
                    [(ngModel)]="item.frequency"
                    placeholder="e.g. 1-0-1 or Every 6h"
                    class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <div class="flex flex-wrap gap-1">
                    <button
                      *ngFor="let freq of frequencyPresets"
                      type="button"
                      (click)="item.frequency = freq"
                      [class.bg-teal-700]="item.frequency === freq"
                      [class.text-white]="item.frequency === freq"
                      [class.border-teal-700]="item.frequency === freq"
                      class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-teal-50"
                    >
                      {{ freq }}
                    </button>
                  </div>
                </div>

                <!-- Timing / Food Instruction -->
                <div class="space-y-1.5">
                  <label class="block text-[11px] font-semibold text-slate-600">Timing / Food Instruction</label>
                  <select [(ngModel)]="item.foodInstruction" class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                    <option *ngFor="let fi of foodInstructions" [value]="fi">{{ formatFoodLabel(fi) }}</option>
                  </select>
                  <div class="flex flex-wrap gap-1">
                    <button
                      *ngFor="let opt of timingChips"
                      type="button"
                      (click)="applyTimingChip(item, opt)"
                      [class.bg-teal-700]="isTimingChipActive(item, opt)"
                      [class.text-white]="isTimingChipActive(item, opt)"
                      [class.border-teal-700]="isTimingChipActive(item, opt)"
                      class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-teal-50"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>

                <!-- Duration -->
                <div class="space-y-1.5">
                  <label class="block text-[11px] font-semibold text-slate-600">Duration (Days) *</label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    [(ngModel)]="item.durationDays"
                    placeholder="5"
                    class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <div class="flex flex-wrap gap-1">
                    <button
                      *ngFor="let d of durationPresets"
                      type="button"
                      (click)="item.durationDays = d.days"
                      [class.bg-teal-700]="item.durationDays === d.days"
                      [class.text-white]="item.durationDays === d.days"
                      [class.border-teal-700]="item.durationDays === d.days"
                      class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-teal-50"
                    >
                      {{ d.label }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- Row Special Instructions -->
              <div>
                <input
                  [(ngModel)]="item.instructions"
                  placeholder="Special notes / instructions (e.g. At bedtime, Shake well before use, Complete full course)"
                  class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- General Advice -->
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">General Advice / Dietary Instructions</label>
          <input
            [(ngModel)]="advice"
            placeholder="Hydration, rest, return immediately if symptoms worsen..."
            class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <!-- Alerts -->
        <div *ngIf="saveError" class="rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
          {{ saveError }}
        </div>

        <div *ngIf="saveSuccessMsg" class="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-xs font-medium text-emerald-800">
          {{ saveSuccessMsg }}
        </div>

        <div
          *ngIf="deliveryStatus === 'FAILED' && deliveryError"
          class="rounded-lg bg-amber-50 border border-amber-300 p-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2"
        >
          <span><strong>WhatsApp Delivery Error:</strong> {{ deliveryError }}</span>
          <button
            *ngIf="savedPrescriptionId"
            type="button"
            (click)="resendWhatsapp()"
            [disabled]="sendingWhatsapp"
            class="rounded bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {{ sendingWhatsapp ? 'Resending...' : 'Resend WhatsApp' }}
          </button>
        </div>

        <!-- Bottom Action Bar -->
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-200">
          <!-- Post-save PDF / Print / Resend actions -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              *ngIf="savedPrescriptionId"
              type="button"
              (click)="openOrDownloadPdf(false)"
              [disabled]="loadingPdf"
              class="rounded-lg border border-teal-700 px-3.5 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
            >
              {{ loadingPdf ? 'Preparing PDF...' : 'Preview / Download PDF' }}
            </button>
            <button
              *ngIf="savedPrescriptionId"
              type="button"
              (click)="openOrDownloadPdf(true)"
              [disabled]="loadingPdf"
              class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Print Rx
            </button>
            <button
              *ngIf="savedPrescriptionId"
              type="button"
              (click)="resendWhatsapp()"
              [disabled]="sendingWhatsapp || !appointment.patient.phone"
              class="rounded-lg border border-emerald-600 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
            >
              {{ sendingWhatsapp ? 'Sending...' : (deliveryStatus === 'NOT_SENT' ? 'Send on WhatsApp' : 'Resend WhatsApp') }}
            </button>
          </div>

          <!-- Save Actions -->
          <div class="flex flex-wrap items-center gap-2 sm:ml-auto">
            <button
              type="button"
              (click)="saveConsultation(false, false)"
              [disabled]="saving"
              class="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Save Draft
            </button>
            <button
              type="button"
              (click)="saveConsultation(true, false)"
              [disabled]="saving"
              class="rounded-lg border border-teal-700 bg-white px-4 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
            >
              Save Without WhatsApp
            </button>
            <button
              type="button"
              (click)="saveConsultation(true, true)"
              [disabled]="saving || !appointment.patient.phone"
              class="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-2"
            >
              <span>{{ saving ? 'Generating PDF & Sending...' : 'Save & Send PDF on WhatsApp' }}</span>
              <span *ngIf="appointment.patient.phone" class="rounded bg-emerald-800/70 px-1.5 py-0.5 text-[10px]">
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
  appointment: ConsultationContextPayload['appointment'] | null = null;
  loadingContext = true;
  contextError = '';

  vitals: {
    systolicBp?: number;
    diastolicBp?: number;
    pulseBpm?: number;
    temperatureF?: number;
    spo2Percent?: number;
    heightCm?: number;
    weightKg?: number;
  } = {};
  showVitalsEditor = false;
  savingVitals = false;
  vitalsSavedMsg = '';

  chiefComplaints = '';
  examinationNotes = '';
  diagnosisDraft = '';
  diagnosisTags: string[] = [];
  followUpDate = '';
  advice = '';

  medSearch = '';
  medResults: MedicineCatalogItem[] = [];
  searchingMedicines = false;
  private medSearchTimer: ReturnType<typeof setTimeout> | null = null;

  rxItems: PrescriptionItem[] = [];
  allergyConflicts: AllergyConflict[] = [];
  allergyOverrideAck = false;
  allergyOverrideReason = '';

  customPresets: PrescriptionPreset[] = [];
  showSavePresetInput = false;
  newPresetName = '';

  savedPrescriptionId: string | null = null;
  savedPrescriptionNumber: string | null = null;
  deliveryStatus: WhatsappDeliveryStatus = WhatsappDeliveryStatus.NOT_SENT;
  deliveryError: string | null = null;

  saving = false;
  sendingWhatsapp = false;
  loadingPdf = false;
  saveError = '';
  saveSuccessMsg = '';

  dosageForms = Object.values(DosageForm);
  foodInstructions = Object.values(FoodInstruction);
  frequencyPresets = ['1-0-1', '1-0-0', '0-0-1', '1-1-1', 'SOS', 'Every 6h'];
  timingChips: Array<{ label: string; foodInstruction: FoodInstruction; bedtime?: boolean }> = [
    { label: 'After food', foodInstruction: FoodInstruction.AFTER_FOOD },
    { label: 'Before food', foodInstruction: FoodInstruction.BEFORE_FOOD },
    { label: 'With meal', foodInstruction: FoodInstruction.WITH_FOOD },
    { label: 'At bedtime', foodInstruction: FoodInstruction.ANYTIME, bedtime: true },
  ];
  durationPresets = [
    { label: '3 days', days: 3 },
    { label: '5 days', days: 5 },
    { label: '7 days', days: 7 },
    { label: '14 days', days: 14 },
    { label: '1 month', days: 30 },
  ];

  private subs = new Subscription();

  constructor(
    private readonly route: ActivatedRoute,
    private readonly http: HttpClient,
    private readonly socketService: SocketService
  ) {}

  get allPresets(): PrescriptionPreset[] {
    return [...BUILT_IN_PRESETS, ...this.customPresets];
  }

  get computedBmi(): string | null {
    if (!this.vitals.heightCm || !this.vitals.weightKg || this.vitals.heightCm <= 0) return null;
    const m = this.vitals.heightCm / 100;
    return (this.vitals.weightKg / (m * m)).toFixed(1);
  }

  get patientAgeLabel(): string {
    const dob = this.appointment?.patient?.dateOfBirth;
    if (!dob) return 'Age N/A';
    const birth = new Date(dob);
    if (Number.isNaN(birth.getTime())) return 'Age N/A';
    const now = new Date();
    let years = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) years--;
    return years >= 0 ? `${years} yrs` : 'Age N/A';
  }

  ngOnInit(): void {
    this.loadCustomPresets();
    const apptId = this.route.snapshot.paramMap.get('appointmentId');
    if (apptId) {
      this.loadAppointmentContext(apptId);
    } else {
      this.loadingContext = false;
      this.contextError = 'Missing appointment ID in route.';
    }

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
    this.loadingContext = true;
    this.contextError = '';

    this.http
      .get<ApiResponse<ConsultationContextPayload>>(
        `${environment.apiUrl}/consultations/${apptId}/prescription`
      )
      .subscribe({
        next: (res) => {
          this.loadingContext = false;
          const { appointment, consultation, prescription } = res.data;
          this.appointment = appointment;

          if (appointment.vitalRecord) {
            const v = appointment.vitalRecord;
            this.vitals = {
              systolicBp: v.systolicBp ?? undefined,
              diastolicBp: v.diastolicBp ?? undefined,
              pulseBpm: v.pulseBpm ?? undefined,
              temperatureF: v.temperatureF ? Number(v.temperatureF) : undefined,
              spo2Percent: v.spo2Percent ?? undefined,
              heightCm: v.heightCm ? Number(v.heightCm) : undefined,
              weightKg: v.weightKg ? Number(v.weightKg) : undefined,
            };
          } else {
            this.showVitalsEditor = true;
          }

          this.chiefComplaints = consultation?.chiefComplaints || appointment.chiefComplaint || '';
          this.examinationNotes = consultation?.examinationNotes || '';
          this.diagnosisTags = [...(consultation?.diagnosisTags || [])];
          this.followUpDate = consultation?.followUpDate ? consultation.followUpDate.slice(0, 10) : '';
          this.advice = consultation?.advice || '';

          if (prescription) {
            this.savedPrescriptionId = prescription.id;
            this.savedPrescriptionNumber = prescription.prescriptionNumber;
            this.rxItems = (prescription.items || []).map((item) => ({ ...item }));
            this.deliveryStatus = prescription.deliveryStatus || WhatsappDeliveryStatus.NOT_SENT;
            this.deliveryError = prescription.deliveryError ?? null;
            this.checkAllergyConflicts();
          }
        },
        error: (err) => {
          this.loadingContext = false;
          this.contextError = err?.error?.error?.message || 'Unable to load consultation workspace.';
        },
      });
  }

  saveVitals(): void {
    if (!this.appointment) return;
    this.savingVitals = true;
    this.vitalsSavedMsg = '';
    this.http
      .post(`${environment.apiUrl}/emr/vitals`, {
        appointmentId: this.appointment.id,
        ...this.vitals,
      })
      .subscribe({
        next: () => {
          this.savingVitals = false;
          this.vitalsSavedMsg = 'Vitals saved';
          setTimeout(() => (this.vitalsSavedMsg = ''), 3000);
        },
        error: () => {
          this.savingVitals = false;
        },
      });
  }

  addDiagnosisTag(event?: Event): void {
    if (event) event.preventDefault();
    const parts = this.diagnosisDraft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (!this.diagnosisTags.includes(part)) {
        this.diagnosisTags.push(part);
      }
    }
    this.diagnosisDraft = '';
  }

  removeDiagnosisTag(index: number): void {
    this.diagnosisTags.splice(index, 1);
  }

  searchMedicines(): void {
    if (this.medSearchTimer) {
      clearTimeout(this.medSearchTimer);
      this.medSearchTimer = null;
    }
    const q = this.medSearch.trim();
    if (q.length < 2) {
      this.medResults = [];
      this.searchingMedicines = false;
      return;
    }

    this.searchingMedicines = true;
    this.medSearchTimer = setTimeout(() => {
      this.http
        .get<ApiResponse<MedicineCatalogItem[]>>(`${environment.apiUrl}/medicines`, {
          params: { q },
        })
        .subscribe({
          next: (res) => {
            this.searchingMedicines = false;
            this.medResults = res.data;
          },
          error: () => {
            this.searchingMedicines = false;
          },
        });
    }, 200);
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
      foodInstruction: m.defaultFoodInstruction || FoodInstruction.AFTER_FOOD,
      instructions: '',
    });
    this.medSearch = '';
    this.medResults = [];
    this.checkAllergyConflicts();
  }

  addCustomMedicine(prefillName = ''): void {
    this.rxItems.push({
      drugName: prefillName,
      strength: '500 mg',
      dosageForm: DosageForm.TABLET,
      frequency: '1-0-1',
      durationDays: 5,
      foodInstruction: FoodInstruction.AFTER_FOOD,
      instructions: '',
    });
    if (prefillName) {
      this.medSearch = '';
      this.medResults = [];
      this.checkAllergyConflicts();
    }
  }

  moveRxItem(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= this.rxItems.length) return;
    const copy = [...this.rxItems];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    this.rxItems = copy;
  }

  removeRxItem(index: number): void {
    this.rxItems.splice(index, 1);
    this.checkAllergyConflicts();
  }

  applyTimingChip(
    item: PrescriptionItem,
    opt: { label: string; foodInstruction: FoodInstruction; bedtime?: boolean }
  ): void {
    item.foodInstruction = opt.foodInstruction;
    if (opt.bedtime) {
      if (!item.instructions || !item.instructions.toLowerCase().includes('bedtime')) {
        item.instructions = item.instructions ? `${item.instructions}; At bedtime` : 'At bedtime';
      }
    } else if (item.instructions?.trim().toLowerCase() === 'at bedtime') {
      item.instructions = '';
    }
  }

  isTimingChipActive(
    item: PrescriptionItem,
    opt: { label: string; foodInstruction: FoodInstruction; bedtime?: boolean }
  ): boolean {
    if (opt.bedtime) {
      return (
        item.foodInstruction === FoodInstruction.ANYTIME &&
        (item.instructions || '').toLowerCase().includes('bedtime')
      );
    }
    return item.foodInstruction === opt.foodInstruction;
  }

  applyPreset(preset: PrescriptionPreset): void {
    for (const tag of preset.diagnosisTags) {
      if (!this.diagnosisTags.includes(tag)) {
        this.diagnosisTags.push(tag);
      }
    }
    if (!this.advice.trim() && preset.advice) {
      this.advice = preset.advice;
    }
    this.rxItems = [
      ...this.rxItems,
      ...preset.items.map((item) => ({ ...item })),
    ];
    this.checkAllergyConflicts();
  }

  saveCurrentAsPreset(): void {
    const name = this.newPresetName.trim();
    if (!name || this.rxItems.length === 0) return;
    const custom: PrescriptionPreset = {
      id: `custom-${Date.now()}`,
      name,
      diagnosisTags: [...this.diagnosisTags],
      advice: this.advice.trim(),
      items: this.rxItems.map((i) => ({ ...i })),
      isCustom: true,
    };
    this.customPresets = [...this.customPresets, custom];
    this.persistCustomPresets();
    this.newPresetName = '';
    this.showSavePresetInput = false;
  }

  deleteCustomPreset(id: string): void {
    this.customPresets = this.customPresets.filter((p) => p.id !== id);
    this.persistCustomPresets();
  }

  private loadCustomPresets(): void {
    try {
      const raw = localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) this.customPresets = parsed;
      }
    } catch {
      this.customPresets = [];
    }
  }

  private persistCustomPresets(): void {
    try {
      localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(this.customPresets));
    } catch {
      // Ignore storage quota errors in restricted webviews
    }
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

    if (this.diagnosisDraft.trim()) {
      this.addDiagnosisTag();
    }

    if (this.chiefComplaints.trim().length < 2) {
      this.saveError = 'Please enter chief complaints before saving.';
      return;
    }

    const cleanedItems = this.rxItems.filter((i) => i.drugName.trim().length > 0);
    if (cleanedItems.length !== this.rxItems.length) {
      this.saveError = 'Each medicine row must have a medicine name (or remove blank rows).';
      return;
    }

    this.saveError = '';
    this.saveSuccessMsg = '';
    this.saving = true;

    this.http
      .post<
        ApiResponse<{
          prescription: {
            id: string;
            prescriptionNumber?: string;
            deliveryStatus?: WhatsappDeliveryStatus;
            deliveryError?: string | null;
          } | null;
        }>
      >(`${environment.apiUrl}/consultations/${this.appointment.id}/prescription`, {
        chiefComplaints: this.chiefComplaints.trim(),
        examinationNotes: this.examinationNotes.trim() || null,
        diagnosisTags: this.diagnosisTags,
        followUpDate: this.followUpDate || null,
        advice: this.advice.trim() || null,
        finalize,
        sendToWhatsapp,
        items: cleanedItems.map((i) => ({
          medicineId: i.medicineId || null,
          drugName: i.drugName.trim(),
          genericName: i.genericName || null,
          strength: i.strength.trim() || 'Standard',
          dosageForm: i.dosageForm,
          frequency: i.frequency.trim() || '1-0-1',
          durationDays: Number(i.durationDays) || 5,
          quantity: i.quantity ? Number(i.quantity) : null,
          foodInstruction: i.foodInstruction,
          instructions: i.instructions?.trim() || null,
        })),
        allergyOverrideAck: this.allergyOverrideAck,
        allergyOverrideReason: this.allergyOverrideReason.trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.saving = false;
          const rx = res.data.prescription;
          this.savedPrescriptionId = rx?.id || null;
          if (rx?.prescriptionNumber) {
            this.savedPrescriptionNumber = rx.prescriptionNumber;
          }
          if (rx?.deliveryStatus) {
            this.deliveryStatus = rx.deliveryStatus;
            this.deliveryError = rx.deliveryError ?? null;
          }
          if (finalize && this.appointment) {
            this.appointment = { ...this.appointment, status: 'COMPLETED' as Appointment['status'] };
          }
          this.saveSuccessMsg = sendToWhatsapp
            ? 'Prescription saved & PDF sent to patient WhatsApp.'
            : finalize
              ? 'Prescription finalized & PDF archived.'
              : 'Draft saved.';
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
    this.saveSuccessMsg = '';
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
          if (res.data.deliveryStatus === WhatsappDeliveryStatus.SENT) {
            this.saveSuccessMsg = 'Prescription PDF re-sent via WhatsApp.';
          }
        },
        error: (err) => {
          this.sendingWhatsapp = false;
          this.deliveryStatus = WhatsappDeliveryStatus.FAILED;
          this.deliveryError = err?.error?.error?.message || 'WhatsApp resend failed';
        },
      });
  }

  openOrDownloadPdf(printAfterOpen: boolean): void {
    if (!this.savedPrescriptionId) return;
    this.loadingPdf = true;
    const rxId = this.savedPrescriptionId;

    this.http
      .get(`${environment.apiUrl}/prescriptions/${rxId}/pdf`, {
        params: { mode: 'url' },
        observe: 'response',
        responseType: 'blob',
      })
      .subscribe({
        next: async (resp) => {
          this.loadingPdf = false;
          const body = resp.body;
          if (!body) return;

          const contentType = resp.headers.get('content-type') || body.type || '';
          if (contentType.includes('application/json')) {
            try {
              const parsed = JSON.parse(await body.text()) as { data?: { url?: string } };
              const signedUrl = parsed?.data?.url;
              if (signedUrl) {
                const win = window.open(signedUrl, '_blank');
                if (printAfterOpen && win) {
                  setTimeout(() => win.print(), 900);
                }
              }
              return;
            } catch {
              // Fall through to binary blob handling
            }
          }

          const pdfBlob = new Blob([body], { type: 'application/pdf' });
          const blobUrl = URL.createObjectURL(pdfBlob);

          if (printAfterOpen) {
            const win = window.open(blobUrl, '_blank');
            if (win) {
              setTimeout(() => win.print(), 700);
            }
          } else {
            const opened = window.open(blobUrl, '_blank');
            if (!opened) {
              const a = document.createElement('a');
              a.href = blobUrl;
              a.download = `${this.savedPrescriptionNumber || 'Prescription'}.pdf`;
              a.click();
            }
          }
          setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        },
        error: () => {
          this.loadingPdf = false;
          this.saveError = 'Unable to open prescription PDF.';
        },
      });
  }

  formatBloodGroup(bg?: string | null): string {
    if (!bg || bg === 'UNKNOWN') return 'Blood Group N/A';
    return bg
      .replace('_POS', '+')
      .replace('_NEG', '-')
      .replace('_', ' ');
  }

  formatFoodLabel(fi: FoodInstruction): string {
    switch (fi) {
      case FoodInstruction.AFTER_FOOD:
        return 'After food';
      case FoodInstruction.BEFORE_FOOD:
        return 'Before food';
      case FoodInstruction.WITH_FOOD:
        return 'With meal';
      case FoodInstruction.EMPTY_STOMACH:
        return 'Empty stomach';
      case FoodInstruction.ANYTIME:
      default:
        return 'Anytime / Bedtime';
    }
  }

  ngOnDestroy(): void {
    if (this.medSearchTimer) {
      clearTimeout(this.medSearchTimer);
    }
    this.subs.unsubscribe();
  }
}
