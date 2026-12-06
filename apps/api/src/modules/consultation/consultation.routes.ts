import { DosageForm, FoodInstruction, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { NotFoundError } from '../../utils/errors';
import {
  dispatchPrescriptionWhatsapp,
  saveConsultationAndDeliverPrescription,
} from './consultation.service';

export const consultationRouter = Router();
export const prescriptionsActionRouter = Router();

consultationRouter.use(authenticate);
prescriptionsActionRouter.use(authenticate);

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
