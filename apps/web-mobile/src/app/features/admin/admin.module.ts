import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';
import { AdminPanelComponent } from './admin-panel/admin-panel.component';

const routes: Routes = [{ path: '', component: AdminPanelComponent }];

@NgModule({
  declarations: [AdminPanelComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class AdminModule {}
