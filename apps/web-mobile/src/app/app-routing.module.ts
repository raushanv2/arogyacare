import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { UserRole } from '@clinic/shared-types';
import { AuthGuard } from './core/guards/auth.guard';
import { RoleGuard } from './core/guards/role.guard';
import { AppShellComponent } from './shared/components/app-shell.component';

const routes: Routes = [
  {
    path: 'portal',
    loadChildren: () =>
      import('./features/patient-portal/patient-portal.module').then((m) => m.PatientPortalModule),
  },
  {
    path: 'auth',
    loadChildren: () => import('./features/auth/auth.module').then((m) => m.AuthModule),
  },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [AuthGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadChildren: () =>
          import('./features/dashboard/dashboard.module').then((m) => m.DashboardModule),
      },
      {
        path: 'patients',
        loadChildren: () =>
          import('./features/patients/patients.module').then((m) => m.PatientsModule),
      },
      {
        path: 'appointments',
        loadChildren: () =>
          import('./features/appointments/appointments.module').then((m) => m.AppointmentsModule),
      },
      {
        path: 'consultation',
        canActivate: [RoleGuard],
        data: {
          roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN, UserRole.DOCTOR, UserRole.NURSE],
        },
        loadChildren: () =>
          import('./features/consultation/consultation.module').then((m) => m.ConsultationModule),
      },
      {
        path: 'billing',
        canActivate: [RoleGuard],
        data: {
          roles: [
            UserRole.SUPER_ADMIN,
            UserRole.CLINIC_ADMIN,
            UserRole.RECEPTIONIST,
            UserRole.DOCTOR,
          ],
        },
        loadChildren: () =>
          import('./features/billing/billing.module').then((m) => m.BillingModule),
      },
      {
        path: 'admin',
        canActivate: [RoleGuard],
        data: { roles: [UserRole.SUPER_ADMIN, UserRole.CLINIC_ADMIN] },
        loadChildren: () =>
          import('./features/admin/admin.module').then((m) => m.AdminModule),
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { useHash: true })],
  exports: [RouterModule],
})
export class AppRoutingModule {}
