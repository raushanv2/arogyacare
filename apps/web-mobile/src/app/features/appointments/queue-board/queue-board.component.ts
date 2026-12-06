import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ApiResponse, AppointmentStatus, AppointmentType } from '@clinic/shared-types';
import { Subscription } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { Appointment, DoctorProfile, Patient } from '../../../core/models/clinic.models';
import { NetworkStatusService } from '../../../core/services/network-status.service';
import { OfflineCacheService } from '../../../core/services/offline-cache.service';
import { SocketService } from '../../../core/services/socket.service';

interface SlotOption {
  startTime: string;
  endTime: string;
  isBooked: boolean;
}

@Component({
  selector: 'app-queue-board',
  standalone: false,
  template: `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-slate-900">Appointments &amp; Live Queue</h1>
          <p class="text-xs text-slate-500">Real-time waiting room transitions via Socket.io</p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            (click)="copyBookingLink()"
            class="rounded-lg border border-teal-700 bg-white px-3 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50"
          >
            Share Booking Link
          </button>
          <input
            type="date"
            [(ngModel)]="selectedDate"
            (change)="loadQueue()"
            class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <button
            type="button"
            (click)="showBooking = !showBooking"
            [disabled]="!networkStatus.isOnline"
            class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {{ showBooking ? 'Close' : '+ Book / Walk-In' }}
          </button>
        </div>
      </div>

      <div *ngIf="copiedMessage" class="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-xs font-semibold text-emerald-800">
        {{ copiedMessage }}
      </div>

      <div *ngIf="usingCache" class="rounded-lg bg-amber-50 border border-amber-300 p-3 text-xs text-amber-900">
        Offline mode active: viewing cached schedule for {{ selectedDate }}. Live mutations are disabled until reconnected.
      </div>

      <!-- Booking Drawer -->
      <div *ngIf="showBooking" class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
        <h2 class="text-sm font-bold text-slate-800">Schedule Appointment / Walk-In</h2>
        <div *ngIf="bookingError" class="rounded bg-red-50 border border-red-200 p-2 text-xs text-red-700">
          {{ bookingError }}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select [(ngModel)]="bookingPatientId" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="">Select Patient *</option>
            <option *ngFor="let p of patients" [value]="p.id">{{ p.patientCode }} - {{ p.fullName }}</option>
          </select>

          <select [(ngModel)]="bookingDoctorId" (change)="loadSlots()" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="">Select Doctor *</option>
            <option *ngFor="let d of doctors" [value]="d.id">{{ d.user.fullName }} ({{ d.slotDurationMins }}m)</option>
          </select>

          <select [(ngModel)]="bookingType" class="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option *ngFor="let t of appointmentTypes" [value]="t">{{ t }}</option>
          </select>

          <label class="flex items-center gap-2 text-sm text-slate-700 px-2">
            <input type="checkbox" [(ngModel)]="checkInImmediately" />
            Check-in immediately (Issue Token)
          </label>
        </div>

        <input
          [(ngModel)]="chiefComplaint"
          placeholder="Chief complaint / reason for visit (optional)"
          class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />

        <div *ngIf="slots.length > 0" class="space-y-2">
          <div class="text-xs font-semibold text-slate-600">Select Available Slot ({{ selectedDate }}):</div>
          <div class="flex flex-wrap gap-2">
            <button
              *ngFor="let s of slots"
              type="button"
              [disabled]="s.isBooked"
              (click)="selectedSlot = s.startTime"
              [ngClass]="{
                'bg-teal-700 text-white border-teal-700': selectedSlot === s.startTime,
                'bg-slate-100 text-slate-400 cursor-not-allowed': s.isBooked,
                'bg-white text-slate-800 border-slate-300 hover:border-teal-600': !s.isBooked && selectedSlot !== s.startTime
              }"
              class="rounded-md border px-3 py-1.5 text-xs font-medium"
            >
              {{ s.startTime }}
            </button>
          </div>
        </div>

        <div class="flex justify-end">
          <button
            type="button"
            (click)="bookAppointment()"
            [disabled]="!bookingPatientId || !bookingDoctorId || !selectedSlot"
            class="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            Confirm Booking
          </button>
        </div>
      </div>

      <!-- Queue List -->
      <div class="space-y-3">
        <div
          *ngFor="let appt of appointments"
          class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
        >
          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span *ngIf="appt.tokenDisplay" class="rounded bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-white">
                {{ appt.tokenDisplay }}
              </span>
              <span class="font-bold text-slate-900">{{ appt.patient.fullName }}</span>
              <span class="text-xs font-mono text-slate-500">{{ appt.patient.patientCode }}</span>
              <app-status-badge [status]="appt.status"></app-status-badge>
              <app-whatsapp-status-badge
                *ngIf="appt.consultation?.prescription"
                [status]="appt.consultation!.prescription!.deliveryStatus"
                [errorMessage]="appt.consultation!.prescription!.deliveryError"
              ></app-whatsapp-status-badge>
            </div>
            <div class="text-xs text-slate-600">
              Slot: {{ appt.startTime }} - {{ appt.endTime }} | {{ appt.doctor.user.fullName }} | Type: {{ appt.type }}
            </div>
            <app-allergy-banner [allergies]="appt.patient.allergies"></app-allergy-banner>
          </div>

          <div class="flex flex-wrap gap-2">
            <button
              *ngIf="appt.status === 'SCHEDULED'"
              type="button"
              (click)="transition(appt.id, 'WAITING')"
              class="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Check In (Token)
            </button>
            <a
              *ngIf="appt.status === 'WAITING' || appt.status === 'VITALS_DONE' || appt.status === 'IN_CONSULTATION' || appt.status === 'COMPLETED'"
              [routerLink]="['/consultation', appt.id]"
              class="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Vitals / Consult
            </a>
            <button
              *ngIf="appt.status === 'SCHEDULED' || appt.status === 'WAITING'"
              type="button"
              (click)="transition(appt.id, 'NO_SHOW')"
              class="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              No Show
            </button>
            <a
              [routerLink]="['/billing']"
              [queryParams]="{ patientId: appt.patientId, appointmentId: appt.id, doctorId: appt.doctorId }"
              class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Bill
            </a>
            <button
              *ngIf="appt.publicTrackingToken"
              type="button"
              (click)="copyTrackingLink(appt)"
              class="rounded-lg border border-teal-300 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
            >
              Share Track Link
            </button>
            <button
              *ngIf="appt.consultation?.prescription && (appt.consultation!.prescription!.deliveryStatus === 'FAILED' || appt.consultation!.prescription!.deliveryStatus === 'NOT_SENT')"
              type="button"
              (click)="resendRxWhatsapp(appt.consultation!.prescription!.id)"
              class="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Resend PDF
            </button>
            <a
              *ngIf="appt.publicTrackingToken"
              [href]="getWhatsAppShareUrl(appt)"
              target="_blank"
              class="rounded-lg border border-emerald-600 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              WhatsApp Link
            </a>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class QueueBoardComponent implements OnInit, OnDestroy {
  selectedDate = new Date().toISOString().slice(0, 10);
  appointments: Appointment[] = [];
  patients: Patient[] = [];
  doctors: DoctorProfile[] = [];
  slots: SlotOption[] = [];
  usingCache = false;

  showBooking = false;
  bookingPatientId = '';
  bookingDoctorId = '';
  bookingType = AppointmentType.BOOKED;
  selectedSlot = '';
  chiefComplaint = '';
  checkInImmediately = false;
  bookingError = '';
  copiedMessage = '';
  appointmentTypes = Object.values(AppointmentType);

  private subs = new Subscription();

  constructor(
    private readonly http: HttpClient,
    private readonly socketService: SocketService,
    public readonly networkStatus: NetworkStatusService,
    private readonly offlineCache: OfflineCacheService
  ) {}

  ngOnInit(): void {
    this.loadQueue();
    this.loadReferenceData();
    this.subs.add(this.socketService.queueUpdates$.subscribe(() => this.loadQueue()));
    this.subs.add(
      this.socketService.prescriptionDeliveryUpdates$.subscribe((evt) => {
        const appt = this.appointments.find((a) => a.id === evt.appointmentId);
        if (appt?.consultation?.prescription) {
          appt.consultation.prescription = {
            ...appt.consultation.prescription,
            deliveryStatus: evt.deliveryStatus,
            deliveryError: evt.deliveryError ?? null,
          };
        }
      })
    );
  }

  loadReferenceData(): void {
    if (!this.networkStatus.isOnline) return;
    this.http
      .get<ApiResponse<Patient[]>>(`${environment.apiUrl}/patients`, { params: { limit: 100 } })
      .subscribe((res) => (this.patients = res.data));
    this.http
      .get<ApiResponse<DoctorProfile[]>>(`${environment.apiUrl}/admin/doctors`)
      .subscribe((res) => (this.doctors = res.data));
  }

  loadQueue(): void {
    if (!this.networkStatus.isOnline) {
      const cached = this.offlineCache.getDailySchedule(this.selectedDate);
      if (cached) {
        this.appointments = cached.appointments;
        this.usingCache = true;
      }
      return;
    }

    this.http
      .get<ApiResponse<Appointment[]>>(`${environment.apiUrl}/appointments`, {
        params: { date: this.selectedDate },
      })
      .subscribe({
        next: (res) => {
          this.appointments = res.data;
          this.usingCache = false;
          this.offlineCache.saveDailySchedule(this.selectedDate, res.data);
        },
        error: () => {
          const cached = this.offlineCache.getDailySchedule(this.selectedDate);
          if (cached) {
            this.appointments = cached.appointments;
            this.usingCache = true;
          }
        },
      });
  }

  loadSlots(): void {
    if (!this.bookingDoctorId) return;
    this.selectedSlot = '';
    this.http
      .get<ApiResponse<{ slots: SlotOption[] }>>(`${environment.apiUrl}/appointments/slots`, {
        params: { doctorId: this.bookingDoctorId, date: this.selectedDate },
      })
      .subscribe((res) => (this.slots = res.data.slots));
  }

  bookAppointment(): void {
    this.bookingError = '';
    this.http
      .post(`${environment.apiUrl}/appointments`, {
        patientId: this.bookingPatientId,
        doctorId: this.bookingDoctorId,
        appointmentDate: this.selectedDate,
        startTime: this.selectedSlot,
        type: this.bookingType,
        chiefComplaint: this.chiefComplaint || undefined,
        checkInImmediately: this.checkInImmediately,
      })
      .subscribe({
        next: () => {
          this.showBooking = false;
          this.selectedSlot = '';
          this.chiefComplaint = '';
          this.loadQueue();
          this.loadSlots();
        },
        error: (err) => {
          this.bookingError = err?.error?.error?.message || 'Could not book slot';
        },
      });
  }

  transition(id: string, status: string): void {
    this.http
      .patch(`${environment.apiUrl}/appointments/${id}/status`, { status: status as AppointmentStatus })
      .subscribe(() => this.loadQueue());
  }

  copyBookingLink(): void {
    const url = `${window.location.origin}/#/portal/book`;
    void navigator.clipboard?.writeText(url);
    this.showCopied(`Booking link copied: ${url}`);
  }

  copyTrackingLink(appt: Appointment): void {
    const url = `${window.location.origin}/#/portal/track/${appt.publicTrackingToken}`;
    void navigator.clipboard?.writeText(url);
    this.showCopied(`Live tracking link copied for ${appt.patient.fullName}`);
  }

  getWhatsAppShareUrl(appt: Appointment): string {
    const trackUrl = `${window.location.origin}/#/portal/track/${appt.publicTrackingToken}`;
    const digits = (appt.patient.phone || '').replace(/\D/g, '');
    const msg = encodeURIComponent(
      `Hello ${appt.patient.fullName}, track your live queue status${appt.tokenDisplay ? ` (Token ${appt.tokenDisplay})` : ''} here: ${trackUrl}`
    );
    return digits ? `https://wa.me/${digits}?text=${msg}` : `https://wa.me/?text=${msg}`;
  }

  private showCopied(msg: string): void {
    this.copiedMessage = msg;
    setTimeout(() => (this.copiedMessage = ''), 3500);
  }

  resendRxWhatsapp(prescriptionId: string): void {
    this.http
      .post(`${environment.apiUrl}/prescriptions/${prescriptionId}/send-whatsapp`, {})
      .subscribe(() => this.loadQueue());
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }
}
