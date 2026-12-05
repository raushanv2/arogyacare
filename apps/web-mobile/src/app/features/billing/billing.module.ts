import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';
import { BillingDashboardComponent } from './billing-dashboard/billing-dashboard.component';

const routes: Routes = [{ path: '', component: BillingDashboardComponent }];

@NgModule({
  declarations: [BillingDashboardComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class BillingModule {}
