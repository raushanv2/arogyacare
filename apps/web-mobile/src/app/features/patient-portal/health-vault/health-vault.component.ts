import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Patient, PatientPortalProfile } from '../../../core/models/clinic.models';
import { PatientPortalService } from '../services/patient-portal.service';

@Component({
  selector: 'app-health-vault',
  standalone: false,
  template: `
    <div class="space-y-4">
      <h1 class="text-lg font-bold text-slate-900">My Health Vault</h1>

      <div *ngIf="downloadError" class="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
        {{ downloadError }}
      </div>

      <!-- Family Switcher -->
      <div class="flex gap-2 overflow-x-auto pb-1">
        <button
          *ngFor="let p of profiles"
          type="button"
          (click)="selectProfile(p.id)"
          [ngClass]="selectedPatientId === p.id ? 'bg-teal-700 text-white' : 'bg-white text-slate-700 border border-slate-200'"
          class="rounded-full px-3.5 py-2 text-xs font-semibold whitespace-nowrap"
        >
          {{ p.fullName }} ({{ p.relationToPrimary }})
        </button>
      </div>

      <!-- Filter Tabs -->
      <div class="flex gap-2 text-xs font-semibold">
        <button
          *ngFor="let tab of tabs"
          type="button"
          (click)="activeTab = tab"
          [ngClass]="activeTab === tab ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'"
          class="rounded-lg px-3 py-1.5"
        >
          {{ tab }}
        </button>
      </div>

      <div *ngIf="record" class="space-y-4">
        <app-allergy-banner [allergies]="record.allergies"></app-allergy-banner>

        <!-- Prescriptions & Consultations -->
        <div *ngIf="activeTab === 'ALL' || activeTab === 'PRESCRIPTIONS'" class="space-y-2.5">
          <h2 class="text-xs font-bold uppercase text-slate-500">Prescriptions &amp; Clinical Visits</h2>
          <div
            *ngFor="let c of record.consultations"
            class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-2"
          >
            <div class="flex items-start justify-between">
              <div>
                <div class="font-bold text-sm text-slate-900">{{ c.doctor?.user?.fullName }}</div>
                <div class="text-xs text-slate-500">{{ c.createdAt | date: 'mediumDate' }} • {{ c.chiefComplaints }}</div>
              </div>
              <button
                *ngIf="c.prescription"
                type="button"
                (click)="downloadRx(c.prescription.id, c.prescription.prescriptionNumber)"
                class="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Rx PDF
              </button>
            </div>
            <div *ngIf="c.diagnosisTags.length" class="flex flex-wrap gap-1">
              <span *ngFor="let tag of c.diagnosisTags" class="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">{{ tag }}</span>
            </div>
          </div>
        </div>

        <!-- Lab Reports & Documents -->
        <div *ngIf="activeTab === 'ALL' || activeTab === 'REPORTS'" class="space-y-2.5">
          <h2 class="text-xs font-bold uppercase text-slate-500">Lab Reports &amp; Scans</h2>
          <div
            *ngFor="let doc of record.documents"
            class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex items-center justify-between"
          >
            <div>
              <div class="font-bold text-sm text-slate-900">{{ doc.title }}</div>
              <div class="text-xs text-slate-500">{{ doc.category }} • {{ doc.createdAt | date: 'mediumDate' }}</div>
            </div>
            <button
              type="button"
              (click)="downloadDoc(doc.id, doc.originalName)"
              class="rounded-xl border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-700"
            >
              View / Share
            </button>
          </div>
        </div>

        <!-- GST Invoices -->
        <div *ngIf="activeTab === 'ALL' || activeTab === 'INVOICES'" class="space-y-2.5">
          <h2 class="text-xs font-bold uppercase text-slate-500">Paid &amp; Issued Invoices</h2>
          <div
            *ngFor="let inv of record.invoices"
            class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex items-center justify-between"
          >
            <div>
              <div class="font-mono font-bold text-sm text-slate-900">{{ inv.invoiceNumber }}</div>
              <div class="text-xs text-slate-500">INR {{ inv.grandTotal }} • {{ inv.status }} • {{ inv.invoiceDate | date: 'mediumDate' }}</div>
            </div>
            <button
              type="button"
              (click)="downloadInvoice(inv.id, inv.invoiceNumber)"
              class="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              Receipt PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class HealthVaultComponent implements OnInit {
  profiles: PatientPortalProfile[] = [];
  selectedPatientId = '';
  record: (Patient & { invoices?: any[] }) | null = null;
  tabs: Array<'ALL' | 'PRESCRIPTIONS' | 'REPORTS' | 'INVOICES'> = [
    'ALL',
    'PRESCRIPTIONS',
    'REPORTS',
    'INVOICES',
  ];
  activeTab: 'ALL' | 'PRESCRIPTIONS' | 'REPORTS' | 'INVOICES' = 'ALL';
  downloadError = '';

  constructor(
    private readonly portalService: PatientPortalService,
    private readonly route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const qpId = this.route.snapshot.queryParamMap.get('patientId');
    this.portalService.getDashboard().subscribe((dash) => {
      this.profiles = dash.profiles;
      const targetId = qpId || dash.profiles[0]?.id;
      if (targetId) this.selectProfile(targetId);
    });
  }

  selectProfile(patientId: string): void {
    this.selectedPatientId = patientId;
    this.portalService.getPatientRecords(patientId).subscribe((rec) => (this.record = rec));
  }

  async downloadRx(rxId: string, rxNumber: string): Promise<void> {
    this.downloadError = '';
    try {
      await this.portalService.downloadAuthorizedFile(
        `/patient/prescriptions/${rxId}/pdf`,
        `${rxNumber}.pdf`
      );
    } catch (err) {
      this.downloadError =
        err instanceof Error && err.message ? err.message : 'Unable to generate or download PDF';
    }
  }

  async downloadInvoice(invoiceId: string, invNumber: string): Promise<void> {
    this.downloadError = '';
    try {
      await this.portalService.downloadAuthorizedFile(
        `/patient/invoices/${invoiceId}/pdf`,
        `${invNumber}.pdf`
      );
    } catch (err) {
      this.downloadError =
        err instanceof Error && err.message ? err.message : 'Unable to generate or download PDF';
    }
  }

  async downloadDoc(docId: string, filename: string): Promise<void> {
    this.downloadError = '';
    try {
      await this.portalService.downloadAuthorizedFile(
        `/patient/documents/${docId}/download`,
        filename
      );
    } catch (err) {
      this.downloadError =
        err instanceof Error && err.message ? err.message : 'Unable to download document';
    }
  }
}
