import { AppointmentStatus, AuditAction, AuditEntityType, Role } from '@prisma/client';
import { AppointmentStatus as SharedAppointmentStatus } from '@clinic/shared-types';
import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { recordAuditLog } from '../../services/audit.service';
import { broadcastDoctorQueueState, emitQueueUpdate } from '../../sockets/queue.socket';
import { asyncHandler } from '../../utils/asyncHandler';
import { assertValidUuid, NotFoundError, PdfGenerationError } from '../../utils/errors';
import { deliverGeneratedPdf } from '../../utils/pdfResponse';
import {
  buildPrescriptionPdfBuffer,
  detectAllergyConflicts,
  saveConsultationAndDeliverPrescription,
} from '../consultation/consultation.service';
import {
  checkAllergiesSchema,
  saveConsultationSchema,
  upsertVitalsSchema,
} from './emr.schema';

export const emrRouter = Router();
emrRouter.use(authenticate);

function calculateBmi(heightCm?: number, weightKg?: number): number | null {
  if (!heightCm || !weightKg || heightCm <= 0) return null;
  const meters = heightCm / 100;
  return Number((weightKg / (meters * meters)).toFixed(1));
}

// Record or update vitals for an appointment (Nurse / Doctor)
emrRouter.post(
  '/vitals',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.NURSE, Role.DOCTOR),
  validate({ body: upsertVitalsSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const { appointmentId, heightCm, weightKg, ...rest } = req.body;

    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId, deletedAt: null },
    });
    if (!appointment) throw new NotFoundError('Appointment not found');

    const bmi = calculateBmi(heightCm, weightKg);

    const vitals = await prisma.$transaction(async (tx) => {
      const saved = await tx.vitalRecord.upsert({
        where: { appointmentId },
        update: {
          ...rest,
          heightCm: heightCm ?? null,
          weightKg: weightKg ?? null,
          bmi,
          recordedById: req.user!.userId,
          recordedAt: new Date(),
        },
        create: {
          clinicId,
          appointmentId,
          patientId: appointment.patientId,
          recordedById: req.user!.userId,
          ...rest,
          heightCm: heightCm ?? null,
          weightKg: weightKg ?? null,
          bmi,
        },
      });

      if (
        appointment.status === AppointmentStatus.WAITING ||
        appointment.status === AppointmentStatus.SCHEDULED
      ) {
        await tx.appointment.update({
          where: { id: appointmentId },
          data: { status: AppointmentStatus.VITALS_DONE, vitalsDoneAt: new Date() },
        });
      }

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.CREATE,
          entityType: AuditEntityType.VITALS,
          entityId: saved.id,
          patientId: appointment.patientId,
          metadata: { appointmentId, bmi },
          req,
        },
        tx
      );

      return saved;
    });

    if (
      appointment.status === AppointmentStatus.WAITING ||
      appointment.status === AppointmentStatus.SCHEDULED
    ) {
      emitQueueUpdate({
        clinicId,
        appointmentId: appointment.id,
        doctorId: appointment.doctorId,
        tokenDisplay: appointment.tokenDisplay,
        previousStatus: appointment.status as unknown as SharedAppointmentStatus,
        newStatus: SharedAppointmentStatus.VITALS_DONE,
        updatedAt: new Date().toISOString(),
      });
      void broadcastDoctorQueueState(appointment.doctorId, appointment.appointmentDate);
    }

    res.status(201).json({ success: true, data: vitals });
  })
);

// Real-time allergy conflict check endpoint
emrRouter.post(
  '/patients/:patientId/check-allergies',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR, Role.NURSE),
  validate({ body: checkAllergiesSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const patient = await prisma.patient.findFirst({
      where: { id: String(req.params.patientId), clinicId, deletedAt: null },
    });
    if (!patient) throw new NotFoundError('Patient not found');

    const conflicts = await detectAllergyConflicts(patient.id, req.body.items);
    res.json({ success: true, data: { hasConflicts: conflicts.length > 0, conflicts } });
  })
);

// Save consultation & e-Prescription (Doctor)
emrRouter.post(
  '/consultations',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR),
  validate({ body: saveConsultationSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const data = await saveConsultationAndDeliverPrescription({
      clinicId,
      appointmentId: req.body.appointmentId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      doctorProfileId: req.user!.doctorProfileId,
      chiefComplaints: req.body.chiefComplaints,
      historyOfPresentIllness: req.body.historyOfPresentIllness,
      examinationNotes: req.body.examinationNotes,
      diagnosisTags: req.body.diagnosisTags,
      clinicalSummary: req.body.clinicalSummary,
      advice: req.body.advice,
      followUpDate: req.body.followUpDate,
      followUpNotes: req.body.followUpNotes,
      finalize: req.body.finalize,
      sendToWhatsapp: req.body.sendToWhatsapp,
      prescription: req.body.prescription,
      req,
    });

    res.status(201).json({
      success: true,
      data,
    });
  })
);

// Fetch consultation by appointment ID
emrRouter.get(
  '/appointments/:appointmentId/consultation',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const consultation = await prisma.consultation.findFirst({
      where: { appointmentId: String(req.params.appointmentId), clinicId, deletedAt: null },
      include: {
        prescription: { include: { items: { orderBy: { sortOrder: 'asc' } } } },
      },
    });
    res.json({ success: true, data: consultation });
  })
);

// Generate & download A4 Prescription PDF with QR verification
emrRouter.get(
  '/prescriptions/:prescriptionId/pdf',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const prescriptionId = assertValidUuid(req.params.prescriptionId, 'prescription ID');
    const rx = await prisma.prescription.findFirst({
      where: { id: prescriptionId, clinicId, deletedAt: null },
      select: { id: true, patientId: true },
    });

    if (!rx) throw new NotFoundError('Prescription not found');

    let built: Awaited<ReturnType<typeof buildPrescriptionPdfBuffer>>;
    try {
      built = await buildPrescriptionPdfBuffer(rx.id);
    } catch (err) {
      if (err instanceof PdfGenerationError || err instanceof NotFoundError) throw err;
      throw new PdfGenerationError(
        err instanceof Error ? `Failed to build prescription PDF: ${err.message}` : 'Failed to build prescription PDF'
      );
    }

    await recordAuditLog({
      clinicId,
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: AuditAction.PRINT,
      entityType: AuditEntityType.PRESCRIPTION,
      entityId: rx.id,
      patientId: rx.patientId,
      req,
    });

    await deliverGeneratedPdf(req, res, {
      storageKey: built.storageKey,
      filename: built.filename,
      pdfBuffer: built.pdfBuffer,
    });
  })
);
