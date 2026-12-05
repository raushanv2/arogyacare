import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { PatientPortalService } from '../services/patient-portal.service';

@Component({
  selector: 'app-patient-login',
  standalone: false,
  template: `
    <div class="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm space-y-4 max-w-md mx-auto">
      <div>
        <h1 class="text-xl font-bold text-slate-900">Patient Portal OTP Login</h1>
        <p class="text-xs text-slate-500 mt-1">
          Access family profiles, prescriptions, lab reports, and live tokens using your registered mobile number.
        </p>
      </div>

      <div *ngIf="errorMessage" class="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
        {{ errorMessage }}
      </div>

      <div *ngIf="devOtpHint" class="rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900">
        Dev Mode OTP: <strong>{{ devOtpHint }}</strong>
      </div>

      <div *ngIf="!otpSent" class="space-y-3">
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Mobile Number</label>
          <input
            [(ngModel)]="phone"
            placeholder="+91 98450 11223"
            class="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm"
          />
        </div>
        <button
          type="button"
          (click)="sendOtp()"
          [disabled]="loading || !phone"
          class="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {{ loading ? 'Sending OTP...' : 'Send 6-Digit OTP' }}
        </button>
      </div>

      <div *ngIf="otpSent" class="space-y-3">
        <div class="text-xs text-slate-600">OTP sent to <strong>{{ normalizedPhone }}</strong></div>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Enter 6-Digit OTP</label>
          <input
            [(ngModel)]="otp"
            maxlength="6"
            placeholder="123456"
            class="w-full rounded-xl border border-slate-300 px-3 py-3 text-center text-lg tracking-widest font-bold"
          />
        </div>
        <button
          type="button"
          (click)="verifyOtp()"
          [disabled]="loading || otp.length !== 6"
          class="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {{ loading ? 'Verifying...' : 'Verify & Continue' }}
        </button>
        <button type="button" (click)="otpSent = false" class="w-full text-xs font-semibold text-slate-500 py-1">
          Change Mobile Number
        </button>
      </div>
    </div>
  `,
})
export class PatientLoginComponent {
  phone = '+919845011223';
  normalizedPhone = '';
  otp = '';
  otpSent = false;
  loading = false;
  errorMessage = '';
  devOtpHint = '';

  constructor(
    private readonly portalService: PatientPortalService,
    private readonly router: Router
  ) {}

  sendOtp(): void {
    this.loading = true;
    this.errorMessage = '';
    this.portalService.requestOtp(this.phone).subscribe({
      next: (res) => {
        this.loading = false;
        this.otpSent = true;
        this.normalizedPhone = res.phone;
        this.devOtpHint = res.devOtp || '';
      },
      error: (err) => {
        this.loading = false;
        this.errorMessage = err?.error?.error?.message || 'Unable to send OTP';
      },
    });
  }

  verifyOtp(): void {
    this.loading = true;
    this.errorMessage = '';
    this.portalService.verifyOtp(this.normalizedPhone || this.phone, this.otp).subscribe({
      next: () => {
        this.loading = false;
        void this.router.navigate(['/portal/home']);
      },
      error: (err) => {
        this.loading = false;
        this.errorMessage = err?.error?.error?.message || 'Invalid OTP';
      },
    });
  }
}
