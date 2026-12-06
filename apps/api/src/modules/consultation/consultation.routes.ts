import { DosageForm, FoodInstruction, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { assertValidUuid, NotFoundError, PdfGenerationError } from '../../utils/errors';
import { deliverGeneratedPdf } from '../../utils/pdfResponse';
import {
  buildPrescriptionPdfBuffer,
  dispatchPrescriptionWhatsapp,
  saveConsultationAndDeliverPrescription,
} from './consultation.service';

export const consultationRouter = Router();
export const prescriptionsActionRouter = Router();
export const medicinesSearchRouter = Router();

consultationRouter.use(authenticate);
prescriptionsActionRouter.use(authenticate);
medicinesSearchRouter.use(authenticate);

/**
 * GET /api/medicines?q=...
 * Search clinic + global medicine catalog for e-Rx autocomplete.
 */
medicinesSearchRouter.get(
  '/',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR, Role.NURSE),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const q = ((req.query.q as string) || '').trim();

    const medicines = await prisma.medicineCatalog.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        OR: [{ clinicId: null }, { clinicId }],
        ...(q
          ? {
              AND: [
                {
                  OR: [
                    { brandName: { contains: q, mode: 'insensitive' } },
                    { genericName: { contains: q, mode: 'insensitive' } },
                    { drugClass: { contains: q, mode: 'insensitive' } },
                  ],
                },
              ],
            }
          : {}),
      },
      take: 30,
      orderBy: { brandName: 'asc' },
    });

    res.json({ success: true, data: medicines });
  })
);

/**
 * GET /api/consultations/:appointmentId/prescription
 * Fetch appointment context + existing consultation & prescription (items + WhatsApp delivery status).
 */
consultationRouter.get(
  '/:appointmentId/prescription',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR, Role.NURSE, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const appointmentId = String(req.params.appointmentId);

    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId, deletedAt: null },
      include: {
        patient: {
          select: {
            id: true,
            patientCode: true,
            fullName: true,
            phone: true,
            gender: true,
            dateOfBirth: true,
            bloodGroup: true,
            chronicConditions: true,
            whatsappOptIn: true,
            allergies: { where: { isActive: true, deletedAt: null } },
          },
        },
        doctor: {
          include: { user: { select: { id: true, fullName: true } } },
        },
        vitalRecord: true,
        consultation: {
          include: {
            prescription: {
              include: { items: { orderBy: { sortOrder: 'asc' } } },
            },
          },
        },
      },
    });

    if (!appointment) throw new NotFoundError('Appointment not found');

    res.json({
      success: true,
      data: {
        appointment,
        consultation: appointment.consultation ?? null,
        prescription: appointment.consultation?.prescription ?? null,
      },
    });
  })
);

const unifiedPrescriptionBodySchema = z.object({
  chiefComplaints: z.string().min(2).max(2000),
  historyOfPresentIllness: z.string().max(3000).optional().nullable(),
  examinationNotes: z.string().max(3000).optional().nullable(),
  diagnosisTags: z.array(z.string().min(1)).default([]),
  clinicalSummary: z.string().max(3000).optional().nullable(),
  advice: z.string().max(2000).optional().nullable(),
  followUpDate: z.string().optional().nullable(),
  followUpNotes: z.string().max(500).optional().nullable(),
  finalize: z.boolean().default(true),
  sendToWhatsapp: z.boolean().default(true),
  notes: z.string().max(1000).optional().nullable(),
  allergyOverrideAck: z.boolean().default(false),
  allergyOverrideReason: z.string().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        medicineId: z.string().uuid().optional().nullable(),
        drugName: z.string().min(1).max(180),
        genericName: z.string().max(180).optional().nullable(),
        strength: z.string().min(1).max(64),
        dosageForm: z.nativeEnum(DosageForm).default(DosageForm.TABLET),
        frequency: z.string().min(1).max(32),
        durationDays: z.number().int().min(1).max(365),
        quantity: z.number().int().positive().optional().nullable(),
        foodInstruction: z.nativeEnum(FoodInstruction).default(FoodInstruction.AFTER_FOOD),
        instructions: z.string().max(300).optional().nullable(),
      })
    )
    .default([]),
});

/**
 * Unified Endpoint: POST /api/consultations/:appointmentId/prescription
 * Saves consultation + prescription, generates & uploads PDF, and sends via WhatsApp Cloud API.
 */
consultationRouter.post(
  '/:appointmentId/prescription',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR),
  validate({ body: unifiedPrescriptionBodySchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const appointmentId = String(req.params.appointmentId);
    const {
      chiefComplaints,
      historyOfPresentIllness,
      examinationNotes,
      diagnosisTags,
      clinicalSummary,
      advice,
      followUpDate,
      followUpNotes,
      finalize,
      sendToWhatsapp,
      items,
      notes,
      allergyOverrideAck,
      allergyOverrideReason,
    } = req.body;

    const data = await saveConsultationAndDeliverPrescription({
      clinicId,
      appointmentId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      doctorProfileId: req.user!.doctorProfileId,
      chiefComplaints,
      historyOfPresentIllness,
      examinationNotes,
      diagnosisTags,
      clinicalSummary,
      advice,
      followUpDate,
      followUpNotes,
      finalize,
      sendToWhatsapp,
      prescription: {
        items,
        notes,
        allergyOverrideAck,
        allergyOverrideReason,
      },
      req,
    });

    res.status(201).json({ success: true, data });
  })
);

/**
 * Manual Send / Retry Endpoint: POST /api/prescriptions/:id/send-whatsapp
 */
prescriptionsActionRouter.post(
  '/:id/send-whatsapp',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR, Role.RECEPTIONIST),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const prescriptionId = String(req.params.id);

    const existing = await prisma.prescription.findFirst({
      where: { id: prescriptionId, clinicId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('Prescription not found');

    const updated = await dispatchPrescriptionWhatsapp({
      prescriptionId: existing.id,
      actorUserId: req.user!.userId,
    });

    res.json({ success: true, data: updated });
  })
);

/**
 * GET /api/prescriptions/:id/pdf
 * Stream or return signed cloud URL for the generated prescription PDF.
 */
prescriptionsActionRouter.get(
  '/:id/pdf',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR, Role.RECEPTIONIST, Role.NURSE),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const prescriptionId = assertValidUuid(req.params.id, 'prescription ID');

    const existing = await prisma.prescription.findFirst({
      where: { id: prescriptionId, clinicId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('Prescription not found');

    let built: Awaited<ReturnType<typeof buildPrescriptionPdfBuffer>>;
    try {
      built = await buildPrescriptionPdfBuffer(existing.id);
    } catch (err) {
      if (err instanceof PdfGenerationError || err instanceof NotFoundError) throw err;
      throw new PdfGenerationError(
        err instanceof Error ? `Failed to build prescription PDF: ${err.message}` : 'Failed to build prescription PDF'
      );
    }

    await deliverGeneratedPdf(req, res, {
      storageKey: built.storageKey,
      filename: built.filename,
      pdfBuffer: built.pdfBuffer,
    });
  })
);
