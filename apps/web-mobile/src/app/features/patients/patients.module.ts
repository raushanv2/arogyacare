import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';
import { PatientDetailComponent } from './patient-detail/patient-detail.component';
import { PatientListComponent } from './patient-list/patient-list.component';

const routes: Routes = [
  { path: '', component: PatientListComponent },
  { path: ':id', component: PatientDetailComponent },
];

@NgModule({
  declarations: [PatientListComponent, PatientDetailComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class PatientsModule {}
