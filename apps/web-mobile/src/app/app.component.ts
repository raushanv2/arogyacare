import { Component } from '@angular/core';
import { ColdStartService } from './core/services/cold-start.service';

@Component({
  selector: 'app-root',
  standalone: false,
  template: `
    <div
      *ngIf="coldStartService.isWakingUp$ | async"
      class="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md rounded-xl bg-slate-900/95 text-white px-4 py-3 shadow-xl border border-teal-500/40 flex items-center gap-3 text-xs font-medium"
    >
      <span class="inline-block h-3 w-3 rounded-full bg-teal-400 animate-ping"></span>
      <span>Waking up clinic server, please wait ~30 seconds...</span>
    </div>
    <router-outlet></router-outlet>
  `,
})
export class AppComponent {
  constructor(public readonly coldStartService: ColdStartService) {}
}
