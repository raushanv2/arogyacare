import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { PatientAuthGuard } from '../../core/guards/patient-auth.guard';
import { SharedModule } from '../../shared/shared.module';
import { HealthVaultComponent } from './health-vault/health-vault.component';
import { LiveTrackerComponent } from './live-tracker/live-tracker.component';
import { PatientHomeComponent } from './patient-home/patient-home.component';
import { PatientLoginComponent } from './patient-login/patient-login.component';
import { PortalShellComponent } from './portal-shell/portal-shell.component';
import { PublicBookingComponent } from './public-booking/public-booking.component';

const routes: Routes = [
  {
    path: '',
    component: PortalShellComponent,
    children: [
      { path: '', redirectTo: 'book', pathMatch: 'full' },
      { path: 'book', component: PublicBookingComponent },
      { path: 'track', component: LiveTrackerComponent },
      { path: 'track/:token', component: LiveTrackerComponent },
      { path: 'login', component: PatientLoginComponent },
      { path: 'home', component: PatientHomeComponent, canActivate: [PatientAuthGuard] },
      { path: 'vault', component: HealthVaultComponent, canActivate: [PatientAuthGuard] },
    ],
  },
];

@NgModule({
  declarations: [
    PortalShellComponent,
    PublicBookingComponent,
    LiveTrackerComponent,
    PatientLoginComponent,
    PatientHomeComponent,
    HealthVaultComponent,
  ],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class PatientPortalModule {}
