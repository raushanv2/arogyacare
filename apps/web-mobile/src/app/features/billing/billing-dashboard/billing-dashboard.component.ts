import { HttpClient } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ApiResponse, PaymentMode } from '@clinic/shared-types';
import { environment } from '../../../../environments/environment';
import {
  DoctorProfile,
  Invoice,
  Patient,
  ServiceCatalogItem,
} from '../../../core/models/clinic.models';
import { PdfDownloadService } from '../../../core/services/pdf-download.service';

interface DraftInvoiceItem {
  serviceId?: string | null;
  description: string;
  category: string;
  hsnSacCode?: string | null;
  quantity: number;
  unitPrice: number;
  gstRatePercent: number;
}

interface DraftPayment {
  amount: number;
  mode: PaymentMode;
  referenceNumber?: string;
}

@Component({
  selector: 'app-billing-dashboard',
  standalone: false,
  template: `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 class="text-xl font-bold text-slate-900">Billing, GST Invoices &amp; Reconciliation</h1>
        <button
          type="button"
          (click)="showBuilder = !showBuilder"
          class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
        >
          {{ showBuilder ? 'Close Invoice Builder' : '+ New Invoice' }}
        </button>
      </div>

      <!-- Invoice Builder -->
      <div *ngIf="showBuilder" class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
        <h2 class="text-sm font-bold text-slate-800">Create GST Invoice</h2>
        <div *ngIf="errorMessage" class="rounded bg-red-50 border border-red-200 p-2 text-xs text-red-700">
          {{ errorMessage }}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <select [(ngModel)]="patientId" class="rounded-lg border border-slate-300 px-3 py-2">
            <option value="">Select Patient *</option>
            <option *ngFor="let p of patients" [value]="p.id">{{ p.patientCode }} - {{ p.fullName }}</option>
          </select>

          <select [(ngModel)]="doctorId" (change)="onDoctorSelected()" class="rounded-lg border border-slate-300 px-3 py-2">
            <option value="">Doctor (optional)</option>
            <option *ngFor="let d of doctors" [value]="d.id">{{ d.user.fullName }} (Fee: {{ d.consultationFee }})</option>
          </select>

          <select (change)="addServiceFromSelect($event)" class="rounded-lg border border-slate-300 px-3 py-2">
            <option value="">+ Add Service / Procedure</option>
            <option *ngFor="let s of services" [value]="s.id">{{ s.name }} (INR {{ s.defaultPrice }} + {{ s.gstRatePercent }}% GST)</option>
          </select>
        </div>

        <!-- Line Items -->
        <div class="space-y-2" *ngIf="items.length > 0">
          <div *ngFor="let it of items; let i = index" class="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-slate-50 p-2 rounded-lg border border-slate-200 text-xs">
            <input [(ngModel)]="it.description" placeholder="Description" class="rounded border border-slate-300 px-2 py-1.5 sm:col-span-2" />
            <input type="number" [(ngModel)]="it.quantity" placeholder="Qty" class="rounded border border-slate-300 px-2 py-1.5" />
            <input type="number" [(ngModel)]="it.unitPrice" placeholder="Price" class="rounded border border-slate-300 px-2 py-1.5" />
            <input type="number" [(ngModel)]="it.gstRatePercent" placeholder="GST %" class="rounded border border-slate-300 px-2 py-1.5" />
            <button type="button" (click)="items.splice(i, 1)" class="text-red-600 font-bold">Remove</button>
          </div>
        </div>

        <!-- Discount & Split Payments -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Discount (%)</label>
            <input type="number" [(ngModel)]="discountPercent" min="0" max="100" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div class="sm:col-span-2">
            <label class="block text-xs font-semibold text-slate-600 mb-1">Split Payments (Cash / UPI / Card)</label>
            <div class="space-y-2">
              <div *ngFor="let p of initialPayments; let pi = index" class="flex gap-2">
                <select [(ngModel)]="p.mode" class="rounded border border-slate-300 px-2 py-1.5 text-xs">
                  <option *ngFor="let m of paymentModes" [value]="m">{{ m }}</option>
                </select>
                <input type="number" [(ngModel)]="p.amount" placeholder="Amount" class="w-28 rounded border border-slate-300 px-2 py-1.5 text-xs" />
                <input [(ngModel)]="p.referenceNumber" placeholder="UPI/Card Ref" class="flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs" />
                <button type="button" (click)="initialPayments.splice(pi, 1)" class="text-xs text-red-600">X</button>
              </div>
              <button type="button" (click)="addPaymentSplit()" class="text-xs font-semibold text-teal-700">+ Add Payment Mode</button>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between border-t border-slate-200 pt-3">
          <div class="text-sm font-bold text-slate-900">Estimated Total: INR {{ estimatedGrandTotal | number: '1.2-2' }}</div>
          <button
            type="button"
            (click)="createInvoice()"
            [disabled]="!patientId || items.length === 0"
            class="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            Issue Invoice
          </button>
        </div>
      </div>

      <!-- Daily Reconciliation Summary -->
      <div class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-bold text-slate-800">End-of-Day Collection Reconciliation</h2>
          <div class="flex flex-wrap gap-2 text-xs">
            <input type="date" [(ngModel)]="reportDate" (change)="loadReconciliation()" class="rounded border border-slate-300 px-2 py-1.5" />
            <select [(ngModel)]="filterDoctorId" (change)="loadReconciliation()" class="rounded border border-slate-300 px-2 py-1.5">
              <option value="">All Doctors</option>
              <option *ngFor="let d of doctors" [value]="d.id">{{ d.user.fullName }}</option>
            </select>
            <select [(ngModel)]="filterMode" (change)="loadReconciliation()" class="rounded border border-slate-300 px-2 py-1.5">
              <option value="">All Modes</option>
              <option *ngFor="let m of paymentModes" [value]="m">{{ m }}</option>
            </select>
          </div>
        </div>
        <div *ngIf="reconciliation" class="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div class="rounded-lg bg-slate-900 text-white p-3">
            <div class="text-slate-300">Total Collected</div>
            <div class="text-lg font-bold">INR {{ reconciliation.totalCollected | number: '1.2-2' }}</div>
          </div>
          <div class="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div class="text-slate-500">CASH</div>
            <div class="text-base font-bold">INR {{ reconciliation.byMode['CASH'] || 0 }}</div>
          </div>
          <div class="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div class="text-slate-500">UPI</div>
            <div class="text-base font-bold">INR {{ reconciliation.byMode['UPI'] || 0 }}</div>
          </div>
          <div class="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div class="text-slate-500">CARD</div>
            <div class="text-base font-bold">INR {{ reconciliation.byMode['CARD'] || 0 }}</div>
          </div>
          <div class="rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div class="text-slate-500">Transactions</div>
            <div class="text-base font-bold">{{ reconciliation.transactionCount }}</div>
          </div>
        </div>
      </div>

      <!-- Recent Invoices -->
      <div class="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-800">Recent Invoices</div>
        <div *ngIf="pdfErrorMessage" class="mx-4 mt-3 rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
          {{ pdfErrorMessage }}
        </div>
        <div class="divide-y divide-slate-100">
          <div *ngFor="let inv of invoices" class="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-mono font-bold text-slate-900">{{ inv.invoiceNumber }}</span>
                <app-status-badge [status]="inv.status"></app-status-badge>
              </div>
              <div class="text-xs text-slate-600">
                {{ inv.patient.fullName }} ({{ inv.patient.patientCode }}) | Total: INR {{ inv.grandTotal }} | Balance: INR {{ inv.balanceDue }}
              </div>
            </div>
            <div class="flex gap-2">
              <button
                type="button"
                (click)="openInvoicePdf(inv)"
                [disabled]="downloadingInvoiceId === inv.id"
                class="rounded-lg border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
              >
                {{ downloadingInvoiceId === inv.id ? 'Preparing PDF...' : 'GST Receipt PDF' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class BillingDashboardComponent implements OnInit {
  showBuilder = false;
  patients: Patient[] = [];
  doctors: DoctorProfile[] = [];
  services: ServiceCatalogItem[] = [];
  invoices: Invoice[] = [];

  patientId = '';
  appointmentId = '';
  doctorId = '';
  items: DraftInvoiceItem[] = [];
  discountPercent = 0;
  initialPayments: DraftPayment[] = [];
  errorMessage = '';
  pdfErrorMessage = '';
  downloadingInvoiceId: string | null = null;

  reportDate = new Date().toISOString().slice(0, 10);
  filterDoctorId = '';
  filterMode = '';
  reconciliation: {
    totalCollected: number;
    transactionCount: number;
    byMode: Record<string, number>;
  } | null = null;

  paymentModes = Object.values(PaymentMode);

  constructor(
    private readonly http: HttpClient,
    private readonly route: ActivatedRoute,
    private readonly pdfDownload: PdfDownloadService
  ) {}

  get estimatedGrandTotal(): number {
    const subtotal = this.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
    const discounted = subtotal * (1 - this.discountPercent / 100);
    const tax = this.items.reduce((s, it) => {
      const lineGross = it.quantity * it.unitPrice;
      const lineTaxable = lineGross * (1 - this.discountPercent / 100);
      return s + (lineTaxable * it.gstRatePercent) / 100;
    }, 0);
    return discounted + tax;
  }

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    this.patientId = qp.get('patientId') || '';
    this.appointmentId = qp.get('appointmentId') || '';
    this.doctorId = qp.get('doctorId') || '';
    if (this.patientId) this.showBuilder = true;

    this.loadCatalogs();
    this.loadInvoices();
    this.loadReconciliation();
  }

  loadCatalogs(): void {
    this.http
      .get<ApiResponse<Patient[]>>(`${environment.apiUrl}/patients`, { params: { limit: 100 } })
      .subscribe((res) => (this.patients = res.data));
    this.http
      .get<ApiResponse<DoctorProfile[]>>(`${environment.apiUrl}/admin/doctors`)
      .subscribe((res) => {
        this.doctors = res.data;
        if (this.doctorId) this.onDoctorSelected();
      });
    this.http
      .get<ApiResponse<ServiceCatalogItem[]>>(`${environment.apiUrl}/admin/services`)
      .subscribe((res) => (this.services = res.data));
  }

  onDoctorSelected(): void {
    const doc = this.doctors.find((d) => d.id === this.doctorId);
    if (!doc) return;
    if (!this.items.some((i) => i.category === 'CONSULTATION')) {
      this.items.unshift({
        description: `Consultation - ${doc.user.fullName}`,
        category: 'CONSULTATION',
        hsnSacCode: '999312',
        quantity: 1,
        unitPrice: Number(doc.consultationFee),
        gstRatePercent: 0,
      });
    }
  }

  addServiceFromSelect(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    const svc = this.services.find((s) => s.id === id);
    if (!svc) return;
    this.items.push({
      serviceId: svc.id,
      description: svc.name,
      category: svc.category,
      hsnSacCode: svc.hsnSacCode,
      quantity: 1,
      unitPrice: Number(svc.defaultPrice),
      gstRatePercent: Number(svc.gstRatePercent),
    });
    (event.target as HTMLSelectElement).value = '';
  }

  addPaymentSplit(): void {
    this.initialPayments.push({ amount: 0, mode: PaymentMode.UPI });
  }

  createInvoice(): void {
    this.errorMessage = '';
    this.http
      .post(`${environment.apiUrl}/billing/invoices`, {
        patientId: this.patientId,
        appointmentId: this.appointmentId || null,
        doctorId: this.doctorId || null,
        items: this.items,
        discountPercent: this.discountPercent,
        initialPayments: this.initialPayments.filter((p) => p.amount > 0),
      })
      .subscribe({
        next: () => {
          this.showBuilder = false;
          this.items = [];
          this.initialPayments = [];
          this.loadInvoices();
          this.loadReconciliation();
        },
        error: (err) => {
          this.errorMessage = err?.error?.error?.message || 'Failed to create invoice';
        },
      });
  }

  loadInvoices(): void {
    this.http
      .get<ApiResponse<Invoice[]>>(`${environment.apiUrl}/billing/invoices`)
      .subscribe((res) => (this.invoices = res.data));
  }

  loadReconciliation(): void {
    const params: Record<string, string> = { date: this.reportDate };
    if (this.filterDoctorId) params['doctorId'] = this.filterDoctorId;
    if (this.filterMode) params['mode'] = this.filterMode;

    this.http
      .get<ApiResponse<any>>(`${environment.apiUrl}/billing/reports/daily-reconciliation`, { params })
      .subscribe((res) => (this.reconciliation = res.data));
  }

  async openInvoicePdf(inv: Invoice): Promise<void> {
    this.pdfErrorMessage = '';
    this.downloadingInvoiceId = inv.id;
    try {
      await this.pdfDownload.openOrDownloadPdf(
        `${environment.apiUrl}/billing/invoices/${inv.id}/pdf`,
        { filename: `${inv.invoiceNumber || 'Invoice'}.pdf` }
      );
    } catch (err) {
      this.pdfErrorMessage =
        err instanceof Error && err.message ? err.message : 'Unable to generate or download PDF';
    } finally {
      this.downloadingInvoiceId = null;
    }
  }
}
