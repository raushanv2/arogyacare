import { Component } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-login',
  standalone: false,
  template: `
    <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-teal-900 via-slate-900 to-slate-800 px-4">
      <div class="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
        <div class="mb-6 text-center">
          <h1 class="text-2xl font-bold text-slate-900">ArogyaCare Clinic</h1>
          <p class="mt-1 text-sm text-slate-500">Multi-role Clinical &amp; Practice Suite</p>
        </div>

        <div *ngIf="errorMessage" class="mb-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
          {{ errorMessage }}
        </div>

        <form [formGroup]="form" (ngSubmit)="submit()" class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              formControlName="email"
              placeholder="dr.arjun@arogyacare.in"
              class="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1">Password</label>
            <input
              type="password"
              formControlName="password"
              placeholder="••••••••"
              class="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            [disabled]="loading || form.invalid"
            class="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {{ loading ? 'Signing in...' : 'Sign In' }}
          </button>
        </form>

        <div class="mt-6 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
          <div class="font-semibold text-slate-700">Seeded Demo Accounts (Password: Clinic&#64;2026!)</div>
          <div>Admin: admin&#64;arogyacare.in | Doctor: dr.arjun&#64;arogyacare.in</div>
          <div>Reception: reception&#64;arogyacare.in | Nurse: nurse&#64;arogyacare.in</div>
        </div>

        <div class="mt-4 pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
          <a routerLink="/portal/book" class="font-semibold text-teal-700 hover:underline">
            Patient Self-Booking &rarr;
          </a>
          <a routerLink="/portal/login" class="font-semibold text-slate-600 hover:underline">
            Patient OTP Login
          </a>
        </div>
      </div>
    </div>
  `,
})
export class LoginComponent {
  loading = false;
  errorMessage = '';

  form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  constructor(
    private readonly fb: FormBuilder,
    private readonly authService: AuthService,
    private readonly router: Router
  ) {}

  submit(): void {
    if (this.form.invalid) return;
    this.loading = true;
    this.errorMessage = '';

    const { email, password } = this.form.getRawValue();
    this.authService.login(email!, password!).subscribe({
      next: () => {
        this.loading = false;
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.loading = false;
        this.errorMessage = err?.error?.error?.message || 'Unable to sign in. Check credentials.';
      },
    });
  }
}
