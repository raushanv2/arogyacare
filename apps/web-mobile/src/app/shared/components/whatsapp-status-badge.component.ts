import { Component, Input } from '@angular/core';
import { WhatsappDeliveryStatus } from '@clinic/shared-types';

@Component({
  selector: 'app-whatsapp-status-badge',
  standalone: false,
  template: `
    <span
      [ngClass]="badgeClass"
      [title]="errorMessage || label"
      class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
    >
      <span>{{ label }}</span>
    </span>
  `,
})
export class WhatsappStatusBadgeComponent {
  @Input() status: WhatsappDeliveryStatus | string = WhatsappDeliveryStatus.NOT_SENT;
  @Input() errorMessage?: string | null;

  get label(): string {
    switch (this.status) {
      case WhatsappDeliveryStatus.QUEUED:
        return 'WhatsApp: Queued...';
      case WhatsappDeliveryStatus.SENT:
        return 'WhatsApp: Sent ✓';
      case WhatsappDeliveryStatus.DELIVERED:
        return 'WhatsApp: Delivered ✓✓';
      case WhatsappDeliveryStatus.READ:
        return 'WhatsApp: Read ✓✓';
      case WhatsappDeliveryStatus.FAILED:
        return 'WhatsApp: Failed ⚠';
      default:
        return 'WhatsApp: Not Sent';
    }
  }

  get badgeClass(): string {
    switch (this.status) {
      case WhatsappDeliveryStatus.QUEUED:
        return 'bg-amber-50 text-amber-800 border-amber-300';
      case WhatsappDeliveryStatus.SENT:
        return 'bg-slate-100 text-slate-800 border-slate-300';
      case WhatsappDeliveryStatus.DELIVERED:
        return 'bg-emerald-50 text-emerald-800 border-emerald-300';
      case WhatsappDeliveryStatus.READ:
        return 'bg-sky-100 text-sky-700 border-sky-300';
      case WhatsappDeliveryStatus.FAILED:
        return 'bg-red-50 text-red-700 border-red-300';
      default:
        return 'bg-slate-50 text-slate-500 border-slate-200';
    }
  }
}
