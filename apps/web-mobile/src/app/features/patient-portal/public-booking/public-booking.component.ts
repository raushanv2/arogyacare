import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Gender } from '@clinic/shared-types';
import { PatientPortalProfile, PublicClinicInfo } from '../../../core/models/clinic.models';
import { PatientPortalService } from '../services/patient-portal.service';

@Component({
  selector: 'app-public-booking',
  standalone: false,
  template: `
    <div class="space-y-4">
      <!-- 3-Step Progress Header -->
      <div class="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
        <div class="flex items-center justify-between text-xs font-semibold mb-2">
          <span [class.text-teal-700]="step >= 1" [class.text-slate-400]="step < 1">1. Doctor</span>
          <span [class.text-teal-700]="step >= 2" [class.text-slate-400]="step < 2">2. Date &amp; Slot</span>
          <span [class.text-teal-700]="step >= 3" [class.text-slate-400]="step < 3">3. Confirm</span>
        </div>
        <div class="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            class="h-full bg-teal-700 transition-all duration-300"
            [style.width.%]="(step / 3) * 100"
          ></div>
        </div>
      </div>

      <!-- STEP 1: Select Specialty & Doctor -->
      <div *ngIf="step === 1" class="space-y-3">
        <div class="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            (click)="selectedSpecialty = ''"
            [ngClass]="selectedSpecialty === '' ? 'bg-teal-700 text-white' : 'bg-white text-slate-700 border border-slate-200'"
            class="rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            All Specialties
          </button>
          <button
            *ngFor="let sp of clinicInfo?.specialties"
            type="button"
            (click)="selectedSpecialty = sp"
            [ngClass]="selectedSpecialty === sp ? 'bg-teal-700 text-white' : 'bg-white text-slate-700 border border-slate-200'"
            class="rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            {{ sp }}
          </button>
        </div>

        <div class="space-y-3">
          <button
            *ngFor="let doc of filteredDoctors"
            type="button"
            (click)="selectDoctor(doc)"
            class="w-full text-left rounded-2xl bg-white border border-slate-200 p-4 shadow-sm hover:border-teal-600 active:scale-[0.99] transition space-y-1.5"
          >
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="font-bold text-slate-900 text-base">{{ doc.user.fullName }}</div>
                <div class="text-xs text-teal-700 font-semibold">{{ doc.specialization }}</div>
                <div class="text-xs text-slate-500">{{ doc.qualification }}</div>
              </div>
              <div class="text-right">
                <div class="text-sm font-bold text-slate-900">INR {{ doc.consultationFee }}</div>
                <div class="text-[11px] text-slate-500">{{ doc.slotDurationMins }} min slot</div>
              </div>
            </div>
          </button>
        </div>
      </div>

      <!-- STEP 2: Pick Date & Slot -->
      <div *ngIf="step === 2" class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs text-slate-500">Selected Doctor</div>
            <div class="font-bold text-slate-900">{{ selectedDoctor?.user?.fullName }}</div>
          </div>
          <button type="button" (click)="step = 1" class="text-xs font-semibold text-teal-700">
            Change
          </button>
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Appointment Date</label>
          <input
            type="date"
            [(ngModel)]="selectedDate"
            [min]="today"
            (change)="loadSlots()"
            class="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
          />
        </div>

        <div *ngIf="onLeave" class="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
          Doctor is unavailable on this date. Please pick another date.
        </div>

        <div *ngIf="!onLeave" class="space-y-2">
          <div class="text-xs font-semibold text-slate-600">Available Slots</div>
          <div class="grid grid-cols-3 sm:grid-cols-4 gap-2">
            <button
              *ngFor="let s of slots"
              type="button"
              [disabled]="s.isBooked"
              (click)="selectedSlot = s.startTime"
              [ngClass]="{
                'bg-teal-700 text-white border-teal-700': selectedSlot === s.startTime,
                'bg-slate-100 text-slate-400 cursor-not-allowed border-slate-200': s.isBooked,
                'bg-white text-slate-800 border-slate-300': !s.isBooked && selectedSlot !== s.startTime
              }"
              class="rounded-xl border py-2.5 text-xs font-semibold"
            >
              {{ s.startTime }}
            </button>
          </div>
          <div *ngIf="slots.length === 0" class="text-xs text-slate-500 py-3">
            No shifts scheduled for this day of week.
          </div>
        </div>

        <div class="flex gap-2 pt-2">
          <button type="button" (click)="step = 1" class="flex-1 rounded-xl border border-slate-300 py-3 text-sm font-semibold text-slate-700">
            Back
          </button>
          <button
            type="button"
            [disabled]="!selectedSlot"
            (click)="step = 3"
            class="flex-1 rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            Continue
          </button>
        </div>
      </div>

      <!-- STEP 3: Patient Details & Confirm -->
      <div *ngIf="step === 3" class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
        <div class="rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900">
          <strong>{{ selectedDoctor?.user?.fullName }}</strong> • {{ selectedDate }} at <strong>{{ selectedSlot }}</strong>
        </div>

        <!-- Quick Family Profile Picker when logged in -->
        <div *ngIf="familyProfiles.length > 0" class="space-y-1.5">
          <div class="text-xs font-semibold text-slate-600">Booking For Family Member:</div>
          <div class="flex gap-2 overflow-x-auto pb-1">
            <button
              *ngFor="let fam of familyProfiles"
              type="button"
              (click)="applyFamilyProfile(fam)"
              [ngClass]="selectedPatientId === fam.id ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'"
              class="rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
            >
              {{ fam.fullName }} ({{ fam.relationToPrimary }})
            </button>
          </div>
        </div>

        <div *ngIf="errorMessage" class="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {{ errorMessage }}
        </div>

        <div class="space-y-3 text-sm">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Mobile Number *</label>
            <input [(ngModel)]="phone" placeholder="+91 98450 11223" class="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Patient Full Name *</label>
            <input [(ngModel)]="fullName" placeholder="Full Name" class="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Age (Years) *</label>
              <input type="number" [(ngModel)]="ageYears" min="0" max="120" class="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Gender *</label>
              <select [(ngModel)]="gender" class="w-full rounded-xl border border-slate-300 px-3 py-2.5">
                <option *ngFor="let g of genders" [value]="g">{{ g }}</option>
              </select>
            </div>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Symptoms / Reason for Visit</label>
            <input [(ngModel)]="chiefComplaint" placeholder="Fever, routine checkup, etc." class="w-full rounded-xl border border-slate-300 px-3 py-2.5" />
          </div>
        </div>

        <div class="flex gap-2 pt-2">
          <button type="button" (click)="step = 2" class="flex-1 rounded-xl border border-slate-300 py-3 text-sm font-semibold text-slate-700">
            Back
          </button>
          <button
            type="button"
            (click)="confirmBooking()"
            [disabled]="submitting || !phone || !fullName"
            class="flex-1 rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            {{ submitting ? 'Booking...' : 'Confirm Booking' }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class PublicBookingComponent implements OnInit {
  step = 1;
  today = new Date().toISOString().slice(0, 10);
  clinicInfo: PublicClinicInfo | null = null;
  selectedSpecialty = '';
  selectedDoctor: PublicClinicInfo['doctors'][number] | null = null;

  selectedDate = this.today;
  onLeave = false;
  slots: Array<{ startTime: string; endTime: string; isBooked: boolean }> = [];
  selectedSlot = '';

  familyProfiles: PatientPortalProfile[] = [];
  selectedPatientId = '';
  phone = '';
  fullName = '';
  ageYears = 30;
  gender = Gender.MALE;
  chiefComplaint = '';
  genders = Object.values(Gender);

  submitting = false;
  errorMessage = '';

  constructor(
    private readonly portalService: PatientPortalService,
    private readonly route: ActivatedRoute,
    private readonly router: Router
  ) {}

  get filteredDoctors() {
    const list = this.clinicInfo?.doctors || [];
    if (!this.selectedSpecialty) return list;
    return list.filter((d) => d.specialization === this.selectedSpecialty);
  }

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const preselectDocId = qp.get('doctorId');
    const preselectPatientId = qp.get('patientId');

    if (this.portalService.phone) {
      this.phone = this.portalService.phone;
    }

    this.portalService.profiles$.subscribe((profiles) => {
      this.familyProfiles = profiles;
      if (preselectPatientId) {
        const match = profiles.find((p) => p.id === preselectPatientId);
        if (match) this.applyFamilyProfile(match);
      }
    });

    this.portalService.getClinicInfo().subscribe((info) => {
      this.clinicInfo = info;
      if (preselectDocId) {
        const doc = info.doctors.find((d) => d.id === preselectDocId);
        if (doc) this.selectDoctor(doc);
      }
    });
  }

  selectDoctor(doc: PublicClinicInfo['doctors'][number]): void {
    this.selectedDoctor = doc;
    this.selectedSlot = '';
    this.step = 2;
    this.loadSlots();
  }

  loadSlots(): void {
    if (!this.selectedDoctor) return;
    this.selectedSlot = '';
    this.portalService.getDoctorSlots(this.selectedDoctor.id, this.selectedDate).subscribe((res) => {
      this.onLeave = res.onLeave;
      this.slots = res.slots;
    });
  }

  applyFamilyProfile(fam: PatientPortalProfile): void {
    this.selectedPatientId = fam.id;
    this.fullName = fam.fullName;
    this.gender = fam.gender;
    if (this.portalService.phone) this.phone = this.portalService.phone;
    const birthYear = new Date(fam.dateOfBirth).getUTCFullYear();
    this.ageYears = Math.max(0, new Date().getUTCFullYear() - birthYear);
  }

  confirmBooking(): void {
    if (!this.selectedDoctor || !this.selectedSlot) return;
    this.submitting = true;
    this.errorMessage = '';

    this.portalService
      .publicBook({
        clinicId: this.selectedDoctor.clinicId,
        doctorId: this.selectedDoctor.id,
        appointmentDate: this.selectedDate,
        startTime: this.selectedSlot,
        phone: this.phone,
        fullName: this.fullName,
        gender: this.gender,
        ageYears: this.ageYears,
        chiefComplaint: this.chiefComplaint || undefined,
        patientId: this.selectedPatientId || undefined,
      })
      .subscribe({
        next: (booked) => {
          this.submitting = false;
          void this.router.navigate(['/portal/track', booked.publicTrackingToken]);
        },
        error: (err) => {
          this.submitting = false;
          this.errorMessage = err?.error?.error?.message || 'Booking failed. Please try another slot.';
        },
      });
  }
}
