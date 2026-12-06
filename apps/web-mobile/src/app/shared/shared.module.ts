import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AllergyBannerComponent } from './components/allergy-banner.component';
import { AppShellComponent } from './components/app-shell.component';
import { StatusBadgeComponent } from './components/status-badge.component';
import { WhatsappStatusBadgeComponent } from './components/whatsapp-status-badge.component';

@NgModule({
  declarations: [
    AllergyBannerComponent,
    StatusBadgeComponent,
    WhatsappStatusBadgeComponent,
    AppShellComponent,
  ],
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterModule],
  exports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterModule,
    AllergyBannerComponent,
    StatusBadgeComponent,
    WhatsappStatusBadgeComponent,
    AppShellComponent,
  ],
})
export class SharedModule {}
