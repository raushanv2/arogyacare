import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { TrackingSnapshot } from '../../../core/models/clinic.models';
import { PdfDownloadService } from '../../../core/services/pdf-download.service';
import { PatientPortalService } from '../services/patient-portal.service';

@Component({
  selector: 'app-live-tracker',
  standalone: false,
  template: `
    <div class="space-y-4">
      <!-- Token lookup when visited without :token -->
      <div *ngIf="!tokenInputModeResolved && !snapshot" class="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
        <h1 class="text-lg font-bold text-slate-900">Track Live Clinic Queue</h1>
        <p class="text-xs text-slate-500">Paste your appointment tracking token from WhatsApp/SMS.</p>
        <div class="flex gap-2">
          <input [(ngModel)]="manualToken" placeholder="Tracking Token UUID" class="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          <button type="button" (click)="goToToken()" class="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white">
            Track
          </button>
        </div>
      </div>

      <div *ngIf="errorMessage" class="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
        {{ errorMessage }}
      </div>

      <div *ngIf="snapshot" class="space-y-4">
        <!-- Token Hero Card -->
        <div class="rounded-2xl bg-gradient-to-br from-teal-800 to-slate-900 text-white p-5 shadow-lg space-y-4">
          <div class="flex items-start justify-between">
            <div>
              <div class="text-xs text-teal-200 uppercase font-semibold">{{ snapshot.clinic.name }}</div>
              <h1 class="text-lg font-bold">{{ snapshot.patient.fullName }}</h1>
              <div class="text-xs text-slate-300">{{ snapshot.doctor.fullName }} • {{ snapshot.appointmentDate }} {{ snapshot.startTime }}</div>
            </div>
            <div class="rounded-xl bg-white text-slate-900 px-3.5 py-2 text-center">
              <div class="text-[10px] font-semibold uppercase text-slate-500">Your Token</div>
              <div class="text-xl font-black">{{ snapshot.tokenDisplay || 'Pending' }}</div>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 pt-2 border-t border-white/15 text-center">
            <div>
              <div class="text-[11px] text-teal-200">Now Serving</div>
              <div class="text-lg font-bold">{{ snapshot.currentToken || '-' }}</div>
            </div>
            <div>
              <div class="text-[11px] text-teal-200">Patients Ahead</div>
              <div class="text-lg font-bold">{{ snapshot.patientsAhead }}</div>
            </div>
            <div>
              <div class="text-[11px] text-teal-200">Est. Wait</div>
              <div class="text-lg font-bold">~{{ snapshot.estimatedWaitMinutes }}m</div>
            </div>
          </div>
        </div>

        <!-- Status Stepper -->
        <div class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <div class="text-xs font-bold text-slate-700 uppercase">Visit Progress</div>
          <div class="grid grid-cols-5 gap-1 text-center">
            <div *ngFor="let st of steps; let idx = index" class="space-y-1">
              <div
                [ngClass]="currentStepIndex >= idx ? 'bg-teal-700 text-white' : 'bg-slate-200 text-slate-500'"
                class="mx-auto h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold"
              >
                {{ idx + 1 }}
              </div>
              <div class="text-[10px] font-medium text-slate-700 leading-tight">{{ st.label }}</div>
            </div>
          </div>

          <!-- I've Arrived Self Check-In -->
          <div *ngIf="snapshot.status === 'SCHEDULED'" class="pt-2">
            <button
              type="button"
              (click)="markArrived()"
              [disabled]="arriving"
              class="w-full rounded-xl bg-amber-600 py-3 text-sm font-bold text-white shadow hover:bg-amber-700 disabled:opacity-50"
            >
              {{ arriving ? 'Generating Token...' : "I've Arrived — Check In & Get Token" }}
            </button>
          </div>

          <!-- Completed Downloads -->
          <div *ngIf="snapshot.status === 'COMPLETED' && snapshot.downloads?.prescriptionId" class="pt-2 space-y-2">
            <button
              type="button"
              (click)="downloadPublicRx(snapshot.publicTrackingToken)"
              [disabled]="downloadingRx"
              class="block w-full text-center rounded-xl bg-teal-700 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {{ downloadingRx ? 'Generating Prescription PDF...' : 'Download Signed Prescription (PDF)' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class LiveTrackerComponent implements OnInit, OnDestroy {
  snapshot: TrackingSnapshot | null = null;
  manualToken = '';
  tokenInputModeResolved = false;
  errorMessage = '';
  arriving = false;
  downloadingRx = false;

  readonly steps = [
    { key: 'SCHEDULED', label: 'Booked' },
    { key: 'WAITING', label: 'Checked-In' },
    { key: 'VITALS_DONE', label: 'Vitals' },
    { key: 'IN_CONSULTATION', label: 'In Consult' },
    { key: 'COMPLETED', label: 'Done' },
  ];

  private socketSub: Subscription | null = null;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly portalService: PatientPortalService,
    private readonly pdfDownload: PdfDownloadService
  ) {}

  get currentStepIndex(): number {
    if (!this.snapshot) return -1;
    return this.steps.findIndex((s) => s.key === this.snapshot!.status);
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const token = params.get('token');
      if (token) {
        this.tokenInputModeResolved = true;
        this.loadSnapshot(token);
        this.subscribeRealtime(token);
      }
    });
  }

  goToToken(): void {
    const trimmed = this.manualToken.trim();
    if (!trimmed) return;
    void this.router.navigate(['/portal/track', trimmed]);
  }

  loadSnapshot(token: string): void {
    this.errorMessage = '';
    this.portalService.getTrackingStatus(token).subscribe({
      next: (data) => (this.snapshot = data),
      error: (err) => {
        this.errorMessage = err?.error?.error?.message || 'Unable to load tracking link';
      },
    });
  }

  subscribeRealtime(token: string): void {
    this.socketSub?.unsubscribe();
    this.socketSub = this.portalService.watchTrackingSocket(token).subscribe((event) => {
      if (this.snapshot && this.snapshot.appointmentId === event.appointmentId) {
        this.snapshot = {
          ...this.snapshot,
          status: event.status,
          tokenDisplay: event.tokenDisplay,
          currentToken: event.currentToken,
          patientsAhead: event.patientsAhead,
          estimatedWaitMinutes: event.estimatedWaitMinutes,
        };
        if (event.status === 'COMPLETED') {
          this.loadSnapshot(token);
        }
      }
    });
  }

  markArrived(): void {
    if (!this.snapshot) return;
    this.arriving = true;
    this.portalService.publicArrive(this.snapshot.publicTrackingToken).subscribe({
      next: (updated) => {
        this.arriving = false;
        this.snapshot = updated;
      },
      error: () => {
        this.arriving = false;
      },
    });
  }

  async downloadPublicRx(token: string): Promise<void> {
    this.errorMessage = '';
    this.downloadingRx = true;
    try {
      await this.pdfDownload.openOrDownloadPdf(
        `${this.portalService.baseApiUrl}/public/track/${token}/prescription-pdf`,
        { filename: `Prescription_${this.snapshot?.downloads?.prescriptionNumber || 'Rx'}.pdf` }
      );
    } catch (err) {
      this.errorMessage =
        err instanceof Error && err.message ? err.message : 'Unable to generate or download PDF';
    } finally {
      this.downloadingRx = false;
    }
  }

  ngOnDestroy(): void {
    this.socketSub?.unsubscribe();
  }
}
