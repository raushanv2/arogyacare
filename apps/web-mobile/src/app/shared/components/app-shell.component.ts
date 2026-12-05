import { Component, OnDestroy, OnInit } from '@angular/core';
import { UserRole } from '@clinic/shared-types';
import { Subscription } from 'rxjs';
import { AuthUser } from '../../core/models/clinic.models';
import { AuthService } from '../../core/services/auth.service';
import { CordovaDeviceService } from '../../core/services/cordova-device.service';
import { NetworkStatusService } from '../../core/services/network-status.service';
import { SocketService } from '../../core/services/socket.service';

interface NavItem {
  label: string;
  route: string;
  roles: UserRole[];
  shortLabel: string;
}

@Component({
  selector: 'app-shell',
  standalone: false,
  template: `
    <div class="min-h-screen flex flex-col md:flex-row bg-slate-50">
      <!-- Desktop Sidebar -->
      <aside class="hidden md:flex md:w-64 md:flex-col bg-slate-900 text-slate-100">
        <div class="px-5 py-4 border-b border-slate-800">
          <div class="text-lg font-bold tracking-tight text-teal-400">ArogyaCare</div>
          <div class="text-xs text-slate-400 truncate">{{ user?.clinic?.name || 'Clinic Suite' }}</div>
        </div>
        <nav class="flex-1 px-3 py-4 space-y-1">
          <a
            *ngFor="let item of visibleNavItems"
            [routerLink]="item.route"
            routerLinkActive="bg-teal-700 text-white"
            class="flex items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
          >
            {{ item.label }}
          </a>
        </nav>
        <div class="p-4 border-t border-slate-800 text-xs">
          <div class="font-semibold text-white truncate">{{ user?.fullName }}</div>
          <div class="text-teal-400 mb-3">{{ user?.role }}</div>
          <button
            type="button"
            (click)="logout()"
            class="w-full rounded-md bg-slate-800 px-3 py-2 text-left text-slate-200 hover:bg-slate-700"
          >
            Sign Out
          </button>
        </div>
      </aside>

      <!-- Main Area -->
      <div class="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
        <!-- Top Mobile/Status Bar -->
        <header class="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-20">
          <div class="flex items-center gap-3">
            <span class="md:hidden font-bold text-teal-700">ArogyaCare</span>
            <span
              *ngIf="!isOnline"
              class="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 border border-amber-300"
            >
              Offline Mode (Cached Schedule)
            </span>
            <span
              *ngIf="isOnline"
              class="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200"
            >
              Live Connected
            </span>
          </div>
          <div class="flex items-center gap-3 text-xs">
            <span class="hidden sm:inline text-slate-600">{{ user?.fullName }} ({{ user?.role }})</span>
            <button
              type="button"
              (click)="logout()"
              class="md:hidden rounded border border-slate-300 px-2.5 py-1 text-slate-700"
            >
              Logout
            </button>
          </div>
        </header>

        <main class="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto">
          <router-outlet></router-outlet>
        </main>
      </div>

      <!-- Mobile Bottom Navigation (Cordova & Responsive) -->
      <nav class="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 flex justify-around z-30">
        <a
          *ngFor="let item of visibleNavItems"
          [routerLink]="item.route"
          routerLinkActive="text-teal-700 font-bold"
          class="flex-1 py-2.5 text-center text-[11px] text-slate-600 truncate px-1"
        >
          {{ item.shortLabel }}
        </a>
      </nav>
    </div>
  `,
})
export class AppShellComponent implements OnInit, OnDestroy {
  user: AuthUser | null = null;
  isOnline = true;
  private subs = new Subscription();

  private readonly navItems: NavItem[] = [
    {
      label: 'Dashboard',
      shortLabel: 'Home',
      route: '/dashboard',
      roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.NURSE],
    },
    {
      label: 'Patients',
      shortLabel: 'Patients',
      route: '/patients',
      roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.NURSE],
    },
    {
      label: 'Appointments & Queue',
      shortLabel: 'Queue',
      route: '/appointments',
      roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST, UserRole.NURSE],
    },
    {
      label: 'Billing & Reconciliation',
      shortLabel: 'Billing',
      route: '/billing',
      roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN, UserRole.RECEPTIONIST, UserRole.DOCTOR],
    },
    {
      label: 'Clinic Admin',
      shortLabel: 'Admin',
      route: '/admin',
      roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN],
    },
  ];

  constructor(
    private readonly authService: AuthService,
    private readonly networkStatus: NetworkStatusService,
    private readonly socketService: SocketService,
    private readonly cordovaDevice: CordovaDeviceService
  ) {}

  get visibleNavItems(): NavItem[] {
    return this.navItems.filter((item) => this.authService.hasAnyRole(item.roles));
  }

  ngOnInit(): void {
    this.subs.add(this.authService.currentUser$.subscribe((u) => (this.user = u)));
    this.subs.add(this.networkStatus.isOnline$.subscribe((online) => (this.isOnline = online)));
    this.socketService.connect();
    this.cordovaDevice.registerPushNotifications();
  }

  logout(): void {
    this.socketService.disconnect();
    this.authService.logout();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }
}
