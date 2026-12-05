import { PaymentMode, ServiceCategory } from '@prisma/client';
import { z } from 'zod';

export const invoiceItemInputSchema = z.object({
  serviceId: z.string().uuid().optional().nullable(),
  description: z.string().min(2).max(255),
  category: z.nativeEnum(ServiceCategory).default(ServiceCategory.PROCEDURE),
  hsnSacCode: z.string().max(16).optional().nullable(),
  quantity: z.number().int().min(1).max(1000).default(1),
  unitPrice: z.number().nonnegative(),
  gstRatePercent: z.number().min(0).max(28).default(0),
});

export const createInvoiceSchema = z.object({
  patientId: z.string().uuid(),
  appointmentId: z.string().uuid().optional().nullable(),
  doctorId: z.string().uuid().optional().nullable(),
  items: z.array(invoiceItemInputSchema).min(1),
  discountPercent: z.number().min(0).max(100).default(0),
  discountReason: z.string().max(255).optional().nullable(),
  isInterState: z.boolean().default(false),
  notes: z.string().max(1000).optional().nullable(),
  initialPayments: z
    .array(
      z.object({
        amount: z.number().positive(),
        mode: z.nativeEnum(PaymentMode),
        referenceNumber: z.string().max(120).optional().nullable(),
        notes: z.string().max(255).optional().nullable(),
      })
    )
    .optional(),
});

export const recordPaymentSchema = z.object({
  payments: z
    .array(
      z.object({
        amount: z.number().positive(),
        mode: z.nativeEnum(PaymentMode),
        referenceNumber: z.string().max(120).optional().nullable(),
        notes: z.string().max(255).optional().nullable(),
      })
    )
    .min(1),
});
