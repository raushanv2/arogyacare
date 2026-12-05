import crypto from 'crypto';
import { AppointmentStatus, AuditAction, AuditEntityType, Role } from '@prisma/client';
import { AppointmentStatus as SharedAppointmentStatus } from '@clinic/shared-types';
import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { recordAuditLog } from '../../services/audit.service';
import { generatePrescriptionPdf } from '../../services/pdf.service';
import { broadcastDoctorQueueState, emitQueueUpdate } from '../../sockets/queue.socket';
import { asyncHandler } from '../../utils/asyncHandler';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { deliverGeneratedPdf } from '../../utils/pdfResponse';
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

async function detectAllergyConflicts(
  patientId: string,
  items: Array<{ medicineId?: string | null; drugName: string; genericName?: string | null }>
) {
  const allergies = await prisma.patientAllergy.findMany({
    where: { patientId, isActive: true, deletedAt: null },
  });
  if (allergies.length === 0 || items.length === 0) return [];

  const medIds = items.map((i) => i.medicineId).filter((id): id is string => Boolean(id));
  const catalogMeds = medIds.length
    ? await prisma.medicineCatalog.findMany({ where: { id: { in: medIds } } })
    : [];
  const medMap = new Map(catalogMeds.map((m) => [m.id, m]));

  const conflicts: Array<{
    drugName: string;
    allergenName: string;
    severity: string;
    reaction: string | null;
  }> = [];

  for (const item of items) {
    const med = item.medicineId ? medMap.get(item.medicineId) : undefined;
    const searchableTerms = [
      item.drugName,
      item.genericName || '',
      med?.genericName || '',
      med?.drugClass || '',
      ...(med?.composition || []),
    ]
      .join(' ')
      .toLowerCase();

    for (const allergy of allergies) {
      const allergen = allergy.allergenName.trim().toLowerCase();
      if (allergen && searchableTerms.includes(allergen)) {
        conflicts.push({
          drugName: item.drugName,
          allergenName: allergy.allergenName,
          severity: allergy.severity,
          reaction: allergy.reaction,
        });
      }
    }
  }

  return conflicts;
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
    const {
      appointmentId,
      chiefComplaints,
      historyOfPresentIllness,
      examinationNotes,
      diagnosisTags,
      clinicalSummary,
      advice,
      followUpDate,
      followUpNotes,
      finalize,
      prescription,
    } = req.body;

    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId, deletedAt: null },
    });
    if (!appointment) throw new NotFoundError('Appointment not found');

    if (req.user!.role === Role.DOCTOR && req.user!.doctorProfileId !== appointment.doctorId) {
      throw new ForbiddenError('Only the assigned doctor can author this consultation');
    }

    if (prescription?.items?.length) {
      const conflicts = await detectAllergyConflicts(appointment.patientId, prescription.items);
      if (conflicts.length > 0 && !prescription.allergyOverrideAck) {
        throw new ConflictError('Allergy conflict detected in prescription items', { conflicts });
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const consultation = await tx.consultation.upsert({
        where: { appointmentId },
        update: {
          chiefComplaints,
          historyOfPresentIllness: historyOfPresentIllness ?? null,
          examinationNotes: examinationNotes ?? null,
          diagnosisTags,
          clinicalSummary: clinicalSummary ?? null,
          advice: advice ?? null,
          followUpDate: followUpDate ? new Date(followUpDate) : null,
          followUpNotes: followUpNotes ?? null,
          isFinalized: finalize,
          finalizedAt: finalize ? now : null,
        },
        create: {
          clinicId,
          appointmentId,
          patientId: appointment.patientId,
          doctorId: appointment.doctorId,
          chiefComplaints,
          historyOfPresentIllness: historyOfPresentIllness ?? null,
          examinationNotes: examinationNotes ?? null,
          diagnosisTags,
          clinicalSummary: clinicalSummary ?? null,
          advice: advice ?? null,
          followUpDate: followUpDate ? new Date(followUpDate) : null,
          followUpNotes: followUpNotes ?? null,
          isFinalized: finalize,
          finalizedAt: finalize ? now : null,
        },
      });

      let savedRx = null;
      if (prescription) {
        const existingRx = await tx.prescription.findUnique({
          where: { consultationId: consultation.id },
        });

        if (existingRx) {
          await tx.prescriptionItem.deleteMany({ where: { prescriptionId: existingRx.id } });
          savedRx = await tx.prescription.update({
            where: { id: existingRx.id },
            data: {
              allergyOverrideAck: prescription.allergyOverrideAck,
              allergyOverrideReason: prescription.allergyOverrideReason ?? null,
              notes: prescription.notes ?? null,
              items: {
                create: prescription.items.map((item: any, idx: number) => ({
                  medicineId: item.medicineId ?? null,
                  drugName: item.drugName,
                  genericName: item.genericName ?? null,
                  strength: item.strength,
                  dosageForm: item.dosageForm,
                  frequency: item.frequency,
                  durationDays: item.durationDays,
                  quantity: item.quantity ?? null,
                  foodInstruction: item.foodInstruction,
                  instructions: item.instructions ?? null,
                  sortOrder: idx,
                })),
              },
            },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          });
        } else {
          const year = now.getFullYear();
          const rxNumber = `RX-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const verificationCode = crypto.randomUUID();
          savedRx = await tx.prescription.create({
            data: {
              clinicId,
              consultationId: consultation.id,
              patientId: appointment.patientId,
              doctorId: appointment.doctorId,
              prescriptionNumber: rxNumber,
              verificationCode,
              allergyOverrideAck: prescription.allergyOverrideAck,
              allergyOverrideReason: prescription.allergyOverrideReason ?? null,
              notes: prescription.notes ?? null,
              items: {
                create: prescription.items.map((item: any, idx: number) => ({
                  medicineId: item.medicineId ?? null,
                  drugName: item.drugName,
                  genericName: item.genericName ?? null,
                  strength: item.strength,
                  dosageForm: item.dosageForm,
                  frequency: item.frequency,
                  durationDays: item.durationDays,
                  quantity: item.quantity ?? null,
                  foodInstruction: item.foodInstruction,
                  instructions: item.instructions ?? null,
                  sortOrder: idx,
                })),
              },
            },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          });
        }
      }

      const nextApptStatus = finalize
        ? AppointmentStatus.COMPLETED
        : AppointmentStatus.IN_CONSULTATION;

      await tx.appointment.update({
        where: { id: appointmentId },
        data: {
          status: nextApptStatus,
          ...(nextApptStatus === AppointmentStatus.IN_CONSULTATION && !appointment.consultationStartedAt
            ? { consultationStartedAt: now }
            : {}),
          ...(nextApptStatus === AppointmentStatus.COMPLETED ? { completedAt: now } : {}),
        },
      });

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.CREATE,
          entityType: AuditEntityType.CONSULTATION,
          entityId: consultation.id,
          patientId: appointment.patientId,
          metadata: { appointmentId, finalize, rxId: savedRx?.id ?? null },
          req,
        },
        tx
      );

      return { consultation, prescription: savedRx, nextApptStatus };
    });

    emitQueueUpdate({
      clinicId,
      appointmentId: appointment.id,
      doctorId: appointment.doctorId,
      tokenDisplay: appointment.tokenDisplay,
      previousStatus: appointment.status as unknown as SharedAppointmentStatus,
      newStatus: result.nextApptStatus as unknown as SharedAppointmentStatus,
      updatedAt: new Date().toISOString(),
    });
    void broadcastDoctorQueueState(appointment.doctorId, appointment.appointmentDate);

    res.status(201).json({
      success: true,
      data: { consultation: result.consultation, prescription: result.prescription },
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
    const rx = await prisma.prescription.findFirst({
      where: { id: String(req.params.prescriptionId), clinicId, deletedAt: null },
      include: {
        clinic: true,
        patient: { include: { allergies: { where: { isActive: true, deletedAt: null } } } },
        doctor: { include: { user: { select: { fullName: true } } } },
        consultation: {
          include: {
            appointment: { include: { vitalRecord: true } },
          },
        },
        items: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (!rx) throw new NotFoundError('Prescription not found');

    const ageYears = Math.max(
      0,
      Math.floor((Date.now() - rx.patient.dateOfBirth.getTime()) / (365.25 * 24 * 60 * 60 * 1000))
    );

    const vitals = rx.consultation.appointment.vitalRecord;
    const pdfBuffer = await generatePrescriptionPdf({
      clinic: rx.clinic,
      doctor: {
        fullName: rx.doctor.user.fullName,
        qualification: rx.doctor.qualification,
        specialization: rx.doctor.specialization,
        registrationNumber: rx.doctor.registrationNumber,
      },
      patient: {
        patientCode: rx.patient.patientCode,
        fullName: rx.patient.fullName,
        ageYears,
        gender: rx.patient.gender,
        phone: rx.patient.phone,
        bloodGroup: rx.patient.bloodGroup,
        allergies: rx.patient.allergies.map((a) => `${a.allergenName} (${a.severity})`),
      },
      vitals: vitals
        ? {
            systolicBp: vitals.systolicBp,
            diastolicBp: vitals.diastolicBp,
            pulseBpm: vitals.pulseBpm,
            temperatureF: vitals.temperatureF?.toString() ?? null,
            spo2Percent: vitals.spo2Percent,
            weightKg: vitals.weightKg?.toString() ?? null,
            bmi: vitals.bmi?.toString() ?? null,
          }
        : null,
      prescription: {
        prescriptionNumber: rx.prescriptionNumber,
        verificationCode: rx.verificationCode,
        issuedAt: rx.issuedAt,
        chiefComplaints: rx.consultation.chiefComplaints,
        diagnosisTags: rx.consultation.diagnosisTags,
        examinationNotes: rx.consultation.examinationNotes,
        advice: rx.consultation.advice,
        followUpDate: rx.consultation.followUpDate,
        items: rx.items.map((item) => ({
          drugName: item.drugName,
          genericName: item.genericName,
          strength: item.strength,
          dosageForm: item.dosageForm,
          frequency: item.frequency,
          durationDays: item.durationDays,
          foodInstruction: item.foodInstruction,
          instructions: item.instructions,
        })),
      },
    });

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
      storageKey: `${clinicId}/prescriptions/${rx.prescriptionNumber}.pdf`,
      filename: `${rx.prescriptionNumber}.pdf`,
      pdfBuffer,
    });
  })
);
