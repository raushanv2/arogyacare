import { Component } from '@angular/core';
import { PatientPortalService } from '../services/patient-portal.service';

@Component({
  selector: 'app-portal-shell',
  standalone: false,
  template: `
    <div class="min-h-screen flex flex-col bg-slate-50 pb-20 sm:pb-8">
      <!-- Patient Portal Header -->
      <header class="bg-teal-800 text-white px-4 py-3 shadow-sm sticky top-0 z-20">
        <div class="max-w-3xl mx-auto flex items-center justify-between">
          <a routerLink="/portal/book" class="flex items-center gap-2">
            <span class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 font-bold text-sm">AC</span>
            <div>
              <div class="text-sm font-bold leading-tight">ArogyaCare Patient Portal</div>
              <div class="text-[11px] text-teal-100">Self-Service Booking &amp; Health Vault</div>
            </div>
          </a>
          <div class="flex items-center gap-2 text-xs">
            <a
              *ngIf="!portalService.isLoggedIn"
              routerLink="/portal/login"
              class="rounded-lg bg-white text-teal-900 px-3 py-1.5 font-semibold"
            >
              OTP Login
            </a>
            <button
              *ngIf="portalService.isLoggedIn"
              type="button"
              (click)="portalService.logout()"
              class="rounded-lg border border-white/30 px-3 py-1.5 font-medium hover:bg-white/10"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <!-- Main Mobile-First Container -->
      <main class="flex-1 w-full max-w-3xl mx-auto p-4">
        <router-outlet></router-outlet>
      </main>

      <!-- Single-Hand Mobile Bottom Navigation -->
      <nav class="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 flex justify-around z-30 shadow-lg sm:static sm:max-w-3xl sm:mx-auto sm:w-full sm:rounded-xl sm:border sm:mt-4">
        <a
          routerLink="/portal/book"
          routerLinkActive="text-teal-700 font-bold bg-teal-50/70"
          class="flex-1 py-3 text-center text-xs text-slate-600"
        >
          Book Visit
        </a>
        <a
          routerLink="/portal/track"
          routerLinkActive="text-teal-700 font-bold bg-teal-50/70"
          class="flex-1 py-3 text-center text-xs text-slate-600"
        >
          Live Queue
        </a>
        <a
          routerLink="/portal/home"
          routerLinkActive="text-teal-700 font-bold bg-teal-50/70"
          class="flex-1 py-3 text-center text-xs text-slate-600"
        >
          Family Home
        </a>
        <a
          routerLink="/portal/vault"
          routerLinkActive="text-teal-700 font-bold bg-teal-50/70"
          class="flex-1 py-3 text-center text-xs text-slate-600"
        >
          Health Vault
        </a>
      </nav>
    </div>
  `,
})
export class PortalShellComponent {
  constructor(public readonly portalService: PatientPortalService) {}
}
