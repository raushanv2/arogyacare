import { Component, Input } from '@angular/core';
import { PatientAllergy } from '../../core/models/clinic.models';

@Component({
  selector: 'app-allergy-banner',
  standalone: false,
  template: `
    <div
      *ngIf="allergies && allergies.length > 0"
      class="allergy-pulse rounded-lg border-2 border-red-400 bg-red-50 px-3 py-2 text-red-900"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center rounded bg-red-600 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
          Allergy Alert
        </span>
        <span
          *ngFor="let a of allergies"
          class="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-900 border border-red-300"
        >
          {{ a.allergenName }} ({{ a.severity }})
          <span *ngIf="a.reaction" class="font-normal text-red-700">- {{ a.reaction }}</span>
        </span>
      </div>
    </div>
  `,
})
export class AllergyBannerComponent {
  @Input() allergies: PatientAllergy[] = [];
}
