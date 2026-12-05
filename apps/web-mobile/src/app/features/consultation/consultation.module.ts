import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';
import { ConsultationWorkspaceComponent } from './consultation-workspace/consultation-workspace.component';

const routes: Routes = [{ path: ':appointmentId', component: ConsultationWorkspaceComponent }];

@NgModule({
  declarations: [ConsultationWorkspaceComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class ConsultationModule {}
