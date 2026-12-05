import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-status-badge',
  standalone: false,
  template: `
    <span [ngClass]="badgeClass" class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold">
      {{ label }}
    </span>
  `,
})
export class StatusBadgeComponent {
  @Input() status = '';

  get label(): string {
    return this.status.replace(/_/g, ' ');
  }

  get badgeClass(): string {
    switch (this.status) {
      case 'WAITING':
        return 'bg-amber-100 text-amber-800 border border-amber-300';
      case 'VITALS_DONE':
        return 'bg-sky-100 text-sky-800 border border-sky-300';
      case 'IN_CONSULTATION':
        return 'bg-indigo-100 text-indigo-800 border border-indigo-300';
      case 'COMPLETED':
      case 'PAID':
        return 'bg-emerald-100 text-emerald-800 border border-emerald-300';
      case 'PARTIALLY_PAID':
        return 'bg-orange-100 text-orange-800 border border-orange-300';
      case 'NO_SHOW':
      case 'CANCELLED':
      case 'VOID':
        return 'bg-rose-100 text-rose-800 border border-rose-300';
      default:
        return 'bg-slate-100 text-slate-700 border border-slate-300';
    }
  }
}
