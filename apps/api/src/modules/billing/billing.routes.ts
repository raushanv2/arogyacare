import crypto from 'crypto';
import { AuditAction, AuditEntityType, InvoiceStatus, PaymentMode, Role } from '@prisma/client';
import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { recordAuditLog } from '../../services/audit.service';
import { generateInvoicePdf } from '../../services/pdf.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { deliverGeneratedPdf } from '../../utils/pdfResponse';
import { createInvoiceSchema, recordPaymentSchema } from './billing.schema';

export const billingRouter = Router();
billingRouter.use(authenticate);

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// List invoices with filters
billingRouter.get(
  '/invoices',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const status = req.query.status as InvoiceStatus | undefined;
    const patientId = req.query.patientId as string | undefined;
    const dateStr = req.query.date as string | undefined;

    let dateFilter: Record<string, Date> | undefined;
    if (dateStr) {
      const start = new Date(`${dateStr}T00:00:00.000Z`);
      const end = new Date(`${dateStr}T23:59:59.999Z`);
      dateFilter = { gte: start, lte: end };
    }

    const invoices = await prisma.invoice.findMany({
      where: {
        clinicId,
        deletedAt: null,
        ...(status ? { status } : {}),
        ...(patientId ? { patientId } : {}),
        ...(dateFilter ? { invoiceDate: dateFilter } : {}),
      },
      include: {
        patient: { select: { id: true, patientCode: true, fullName: true, phone: true } },
        doctor: { include: { user: { select: { fullName: true } } } },
        items: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'asc' } },
      },
      orderBy: { invoiceDate: 'desc' },
      take: 100,
    });

    res.json({ success: true, data: invoices });
  })
);

// Create GST invoice (with role-restricted discounts & optional split initial payments)
billingRouter.post(
  '/invoices',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST),
  validate({ body: createInvoiceSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const {
      patientId,
      appointmentId,
      doctorId,
      items,
      discountPercent,
      discountReason,
      isInterState,
      notes,
      initialPayments,
    } = req.body;

    const [clinic, patient] = await Promise.all([
      prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } }),
      prisma.patient.findFirst({ where: { id: patientId, clinicId, deletedAt: null } }),
    ]);
    if (!patient) throw new NotFoundError('Patient not found');

    // Enforce role-restricted discount cap
    const clinicSettings = (clinic.settings as Record<string, unknown> | null) ?? {};
    const maxReceptionistDiscount = Number(clinicSettings.maxReceptionistDiscountPercent ?? 10);
    if (req.user!.role === Role.RECEPTIONIST && discountPercent > maxReceptionistDiscount) {
      throw new ForbiddenError(
        `Receptionists may apply up to ${maxReceptionistDiscount}% discount. Higher discounts require Clinic Admin approval.`
      );
    }

    const subtotal = round2(
      items.reduce((sum: number, it: any) => sum + it.quantity * it.unitPrice, 0)
    );
    const discountAmount = round2((subtotal * discountPercent) / 100);
    const taxableAmount = round2(Math.max(0, subtotal - discountAmount));

    let totalTaxAmount = 0;
    const computedItems = items.map((it: any, idx: number) => {
      const lineGross = round2(it.quantity * it.unitPrice);
      const lineDiscount = subtotal > 0 ? round2((lineGross / subtotal) * discountAmount) : 0;
      const lineTaxable = round2(Math.max(0, lineGross - lineDiscount));
      const taxAmount = round2((lineTaxable * it.gstRatePercent) / 100);
      totalTaxAmount = round2(totalTaxAmount + taxAmount);

      return {
        serviceId: it.serviceId ?? null,
        description: it.description,
        category: it.category,
        hsnSacCode: it.hsnSacCode ?? null,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discountAmount: lineDiscount,
        gstRatePercent: it.gstRatePercent,
        taxAmount,
        lineTotal: round2(lineTaxable + taxAmount),
        sortOrder: idx,
      };
    });

    const cgstAmount = isInterState ? 0 : round2(totalTaxAmount / 2);
    const sgstAmount = isInterState ? 0 : round2(totalTaxAmount - cgstAmount);
    const igstAmount = isInterState ? totalTaxAmount : 0;
    const grandTotal = round2(taxableAmount + totalTaxAmount);

    const initialPaidTotal = round2(
      (initialPayments || []).reduce((sum: number, p: any) => sum + p.amount, 0)
    );
    if (initialPaidTotal > grandTotal + 0.01) {
      throw new BadRequestError('Total payment amount cannot exceed invoice grand total');
    }

    const balanceDue = round2(Math.max(0, grandTotal - initialPaidTotal));
    const status: InvoiceStatus =
      balanceDue === 0
        ? InvoiceStatus.PAID
        : initialPaidTotal > 0
          ? InvoiceStatus.PARTIALLY_PAID
          : InvoiceStatus.ISSUED;

    const year = new Date().getFullYear();

    const invoice = await prisma.$transaction(async (tx) => {
      const seq = await tx.invoiceSequence.upsert({
        where: { clinicId_year: { clinicId, year } },
        update: { lastNumber: { increment: 1 } },
        create: { clinicId, year, lastNumber: 1 },
      });
      const invoiceNumber = `INV-${year}-${String(seq.lastNumber).padStart(4, '0')}`;

      const created = await tx.invoice.create({
        data: {
          clinicId,
          invoiceNumber,
          patientId,
          appointmentId: appointmentId ?? null,
          doctorId: doctorId ?? null,
          createdById: req.user!.userId,
          status,
          subtotal,
          discountAmount,
          discountPercent,
          discountReason: discountReason ?? null,
          discountApprovedById: discountPercent > 0 ? req.user!.userId : null,
          taxableAmount,
          cgstAmount,
          sgstAmount,
          igstAmount,
          totalTaxAmount,
          grandTotal,
          paidAmount: initialPaidTotal,
          balanceDue,
          notes: notes ?? null,
          items: { create: computedItems },
          payments: initialPayments?.length
            ? {
                create: initialPayments.map((p: any) => ({
                  clinicId,
                  patientId,
                  receivedById: req.user!.userId,
                  receiptNumber: `RCP-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
                  amount: p.amount,
                  mode: p.mode,
                  referenceNumber: p.referenceNumber ?? null,
                  notes: p.notes ?? null,
                })),
              }
            : undefined,
        },
        include: {
          patient: { select: { id: true, patientCode: true, fullName: true, phone: true } },
          items: true,
          payments: true,
        },
      });

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.CREATE,
          entityType: AuditEntityType.INVOICE,
          entityId: created.id,
          patientId,
          metadata: { invoiceNumber, grandTotal, paidAmount: initialPaidTotal },
          req,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: invoice });
  })
);

// Record partial or split payments against an existing invoice
billingRouter.post(
  '/invoices/:id/payments',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST),
  validate({ body: recordPaymentSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const invoice = await prisma.invoice.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
    });
    if (!invoice) throw new NotFoundError('Invoice not found');
    if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.REFUNDED) {
      throw new BadRequestError(`Cannot record payment for ${invoice.status} invoice`);
    }

    const incomingTotal = round2(
      req.body.payments.reduce((sum: number, p: any) => sum + p.amount, 0)
    );
    const currentBalance = Number(invoice.balanceDue);
    if (incomingTotal > currentBalance + 0.01) {
      throw new BadRequestError(`Payment (${incomingTotal}) exceeds remaining balance (${currentBalance})`);
    }

    const year = new Date().getFullYear();

    const updated = await prisma.$transaction(async (tx) => {
      for (const p of req.body.payments) {
        const payment = await tx.payment.create({
          data: {
            clinicId,
            invoiceId: invoice.id,
            patientId: invoice.patientId,
            receivedById: req.user!.userId,
            receiptNumber: `RCP-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            amount: p.amount,
            mode: p.mode,
            referenceNumber: p.referenceNumber ?? null,
            notes: p.notes ?? null,
          },
        });

        await recordAuditLog(
          {
            clinicId,
            actorId: req.user!.userId,
            actorRole: req.user!.role,
            action: AuditAction.CREATE,
            entityType: AuditEntityType.PAYMENT,
            entityId: payment.id,
            patientId: invoice.patientId,
            metadata: { invoiceId: invoice.id, amount: p.amount, mode: p.mode },
            req,
          },
          tx
        );
      }

      const newPaid = round2(Number(invoice.paidAmount) + incomingTotal);
      const newBalance = round2(Math.max(0, Number(invoice.grandTotal) - newPaid));
      const newStatus = newBalance === 0 ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

      return tx.invoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: newPaid,
          balanceDue: newBalance,
          status: newStatus,
        },
        include: {
          patient: { select: { id: true, patientCode: true, fullName: true, phone: true } },
          items: { orderBy: { sortOrder: 'asc' } },
          payments: { orderBy: { paidAt: 'asc' } },
        },
      });
    });

    res.json({ success: true, data: updated });
  })
);

// Generate & download GST Invoice / Receipt PDF
billingRouter.get(
  '/invoices/:id/pdf',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const invoice = await prisma.invoice.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
      include: {
        clinic: true,
        patient: true,
        doctor: { include: { user: { select: { fullName: true } } } },
        items: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'asc' } },
      },
    });
    if (!invoice) throw new NotFoundError('Invoice not found');

    const pdfBuffer = await generateInvoicePdf({
      clinic: invoice.clinic,
      patient: {
        patientCode: invoice.patient.patientCode,
        fullName: invoice.patient.fullName,
        phone: invoice.patient.phone,
        address: invoice.patient.address,
      },
      doctorName: invoice.doctor?.user.fullName ?? null,
      invoice: {
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: invoice.invoiceDate,
        status: invoice.status,
        subtotal: invoice.subtotal.toFixed(2),
        discountAmount: invoice.discountAmount.toFixed(2),
        taxableAmount: invoice.taxableAmount.toFixed(2),
        cgstAmount: invoice.cgstAmount.toFixed(2),
        sgstAmount: invoice.sgstAmount.toFixed(2),
        igstAmount: invoice.igstAmount.toFixed(2),
        totalTaxAmount: invoice.totalTaxAmount.toFixed(2),
        grandTotal: invoice.grandTotal.toFixed(2),
        paidAmount: invoice.paidAmount.toFixed(2),
        balanceDue: invoice.balanceDue.toFixed(2),
        items: invoice.items.map((item) => ({
          description: item.description,
          hsnSacCode: item.hsnSacCode,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toFixed(2),
          gstRatePercent: item.gstRatePercent.toFixed(2),
          taxAmount: item.taxAmount.toFixed(2),
          lineTotal: item.lineTotal.toFixed(2),
        })),
        payments: invoice.payments.map((p) => ({
          receiptNumber: p.receiptNumber,
          paidAt: p.paidAt,
          mode: p.mode,
          amount: p.amount.toFixed(2),
          referenceNumber: p.referenceNumber,
        })),
      },
    });

    await recordAuditLog({
      clinicId,
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: AuditAction.PRINT,
      entityType: AuditEntityType.INVOICE,
      entityId: invoice.id,
      patientId: invoice.patientId,
      req,
    });

    await deliverGeneratedPdf(req, res, {
      storageKey: `${clinicId}/invoices/${invoice.invoiceNumber}.pdf`,
      filename: `${invoice.invoiceNumber}.pdf`,
      pdfBuffer,
    });
  })
);

// End-of-day collection summary report filterable by date, doctorId, paymentMode
billingRouter.get(
  '/reports/daily-reconciliation',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const dateStr = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const doctorId = req.query.doctorId as string | undefined;
    const paymentMode = req.query.mode as PaymentMode | undefined;

    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${dateStr}T23:59:59.999Z`);

    const payments = await prisma.payment.findMany({
      where: {
        clinicId,
        paidAt: { gte: start, lte: end },
        ...(paymentMode ? { mode: paymentMode } : {}),
        ...(doctorId ? { invoice: { doctorId } } : {}),
      },
      include: {
        invoice: {
          select: {
            invoiceNumber: true,
            grandTotal: true,
            balanceDue: true,
            doctorId: true,
            doctor: { include: { user: { select: { fullName: true } } } },
          },
        },
        patient: { select: { patientCode: true, fullName: true } },
        receivedBy: { select: { fullName: true } },
      },
      orderBy: { paidAt: 'desc' },
    });

    const byMode: Record<string, number> = { CASH: 0, UPI: 0, CARD: 0, BANK_TRANSFER: 0 };
    const byDoctor: Record<string, { doctorName: string; totalCollected: number; count: number }> = {};
    let totalCollected = 0;

    for (const p of payments) {
      const amt = p.isRefund ? -Number(p.amount) : Number(p.amount);
      totalCollected = round2(totalCollected + amt);
      byMode[p.mode] = round2((byMode[p.mode] || 0) + amt);

      const docKey = p.invoice.doctorId || 'UNASSIGNED';
      const docName = p.invoice.doctor?.user.fullName || 'General / Procedure Only';
      if (!byDoctor[docKey]) {
        byDoctor[docKey] = { doctorName: docName, totalCollected: 0, count: 0 };
      }
      byDoctor[docKey].totalCollected = round2(byDoctor[docKey].totalCollected + amt);
      byDoctor[docKey].count += 1;
    }

    res.json({
      success: true,
      data: {
        date: dateStr,
        totalCollected,
        transactionCount: payments.length,
        byMode,
        byDoctor: Object.values(byDoctor),
        transactions: payments,
      },
    });
  })
);
