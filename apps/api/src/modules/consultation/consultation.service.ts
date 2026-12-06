import crypto from 'crypto';
import {
  AppointmentStatus,
  AuditAction,
  AuditEntityType,
  NotificationChannel,
  NotificationStatus,
  Role,
  WhatsappDeliveryStatus,
} from '@prisma/client';
import {
  AppointmentStatus as SharedAppointmentStatus,
  WhatsappDeliveryStatus as SharedDeliveryStatus,
} from '@clinic/shared-types';
import { Request } from 'express';
import { Readable } from 'stream';
import { logger } from '../../config/logger';
import { prisma } from '../../config/prisma';
import { recordAuditLog } from '../../services/audit.service';
import { computeAgeYears, generatePrescriptionPdf } from '../../services/pdf.service';
import { storageService } from '../../services/storage';
import {
  broadcastDoctorQueueState,
  emitPrescriptionDeliveryUpdate,
  emitQueueUpdate,
} from '../../sockets/queue.socket';
import { ConflictError, ForbiddenError, NotFoundError, PdfGenerationError } from '../../utils/errors';
import { whatsappCloudService } from '../whatsapp/whatsapp.service';

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function detectAllergyConflicts(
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

export async function buildPrescriptionPdfBuffer(prescriptionId: string) {
  const rx = await prisma.prescription.findFirst({
    where: { id: prescriptionId, deletedAt: null },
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

  const ageYears = computeAgeYears(rx.patient?.dateOfBirth);
  const vitals = rx.consultation?.appointment?.vitalRecord ?? null;

  const pdfBuffer = await generatePrescriptionPdf({
    clinic: rx.clinic,
    doctor: {
      fullName: rx.doctor?.user?.fullName ?? 'Attending Doctor',
      qualification: rx.doctor?.qualification,
      specialization: rx.doctor?.specialization,
      registrationNumber: rx.doctor?.registrationNumber,
    },
    patient: {
      patientCode: rx.patient.patientCode,
      fullName: rx.patient.fullName,
      ageYears,
      gender: rx.patient.gender,
      phone: rx.patient.phone,
      bloodGroup: rx.patient.bloodGroup,
      allergies: (rx.patient.allergies || []).map((a) => `${a.allergenName} (${a.severity})`),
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
      chiefComplaints: rx.consultation?.chiefComplaints ?? '',
      diagnosisTags: rx.consultation?.diagnosisTags ?? [],
      examinationNotes: rx.consultation?.examinationNotes,
      advice: rx.consultation?.advice,
      followUpDate: rx.consultation?.followUpDate,
      items: (rx.items || []).map((item) => ({
        drugName: item.drugName,
        genericName: item.genericName,
        strength: item.strength,
        dosageForm: item.dosageForm,
        frequency: item.frequency,
        durationDays: item.durationDays,
        quantity: item.quantity,
        foodInstruction: item.foodInstruction,
        instructions: item.instructions,
      })),
    },
  });

  const issued = rx.issuedAt ? new Date(rx.issuedAt) : new Date();
  const datePart = Number.isNaN(issued.getTime()) ? new Date().toISOString().slice(0, 10) : issued.toISOString().slice(0, 10);
  const filename = `Prescription_${rx.patient.patientCode}_${datePart}.pdf`;
  const storageKey = `${rx.clinicId}/prescriptions/${rx.prescriptionNumber}.pdf`;

  return { rx, pdfBuffer, filename, storageKey };
}

export async function dispatchPrescriptionWhatsapp(params: {
  prescriptionId: string;
  actorUserId: string;
  pdfBuffer?: Buffer;
}) {
  const { rx, pdfBuffer: builtBuffer, filename, storageKey } = await (async () => {
    const loaded = await prisma.prescription.findFirst({
      where: { id: params.prescriptionId, deletedAt: null },
      include: {
        clinic: true,
        patient: true,
        doctor: { include: { user: { select: { fullName: true } } } },
        consultation: true,
      },
    });
    if (!loaded) throw new NotFoundError('Prescription not found');

    if (params.pdfBuffer) {
      const datePart = loaded.issuedAt.toISOString().slice(0, 10);
      return {
        rx: loaded,
        pdfBuffer: params.pdfBuffer,
        filename: `Prescription_${loaded.patient.patientCode}_${datePart}.pdf`,
        storageKey: loaded.pdfStorageKey || `${loaded.clinicId}/prescriptions/${loaded.prescriptionNumber}.pdf`,
      };
    }

    if (loaded.pdfStorageKey) {
      try {
        const stream = await storageService.getObjectStream(loaded.pdfStorageKey);
        const existingBuffer = await streamToBuffer(stream);
        const datePart = loaded.issuedAt.toISOString().slice(0, 10);
        return {
          rx: loaded,
          pdfBuffer: existingBuffer,
          filename: `Prescription_${loaded.patient.patientCode}_${datePart}.pdf`,
          storageKey: loaded.pdfStorageKey,
        };
      } catch {
        // Regenerate PDF if missing in storage (e.g. local disk restart)
      }
    }

    const regenerated = await buildPrescriptionPdfBuffer(loaded.id);
    let storedKey: string | null = regenerated.storageKey;
    let storedUrl: string = `/api/v1/prescriptions/${loaded.id}/pdf`;

    try {
      const stored = await storageService.putObject({
        key: regenerated.storageKey,
        buffer: regenerated.pdfBuffer,
        mimeType: 'application/pdf',
      });
      storedKey = stored.key;
      storedUrl = stored.url ?? storedUrl;
    } catch (storageErr) {
      logger.warn(
        { err: storageErr, prescriptionId: loaded.id },
        'Storage upload failed during WhatsApp dispatch; continuing with in-memory PDF buffer'
      );
      storedKey = null;
    }

    await prisma.prescription.update({
      where: { id: loaded.id },
      data: {
        pdfStorageKey: storedKey,
        pdfUrl: storedUrl,
      },
    });
    return {
      rx: loaded,
      pdfBuffer: regenerated.pdfBuffer,
      filename: regenerated.filename,
      storageKey: storedKey || regenerated.storageKey,
    };
  })();

  if (!rx.patient.phone || !rx.patient.whatsappOptIn) {
    const reason = !rx.patient.phone
      ? 'Patient has no phone number on file'
      : 'Patient has opted out of WhatsApp delivery';

    const failed = await prisma.prescription.update({
      where: { id: rx.id },
      data: {
        deliveryStatus: WhatsappDeliveryStatus.FAILED,
        deliveryError: reason,
        sentByUserId: params.actorUserId,
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });

    emitPrescriptionDeliveryUpdate({
      clinicId: rx.clinicId,
      prescriptionId: rx.id,
      appointmentId: rx.consultation.appointmentId,
      patientId: rx.patientId,
      deliveryStatus: SharedDeliveryStatus.FAILED,
      deliveryError: reason,
      updatedAt: new Date().toISOString(),
    });

    return failed;
  }

  // Mark QUEUED first & notify UI
  await prisma.prescription.update({
    where: { id: rx.id },
    data: {
      deliveryStatus: WhatsappDeliveryStatus.QUEUED,
      deliveryError: null,
      sentByUserId: params.actorUserId,
    },
  });

  emitPrescriptionDeliveryUpdate({
    clinicId: rx.clinicId,
    prescriptionId: rx.id,
    appointmentId: rx.consultation.appointmentId,
    patientId: rx.patientId,
    deliveryStatus: SharedDeliveryStatus.QUEUED,
    updatedAt: new Date().toISOString(),
  });

  try {
    const result = await whatsappCloudService.sendPrescriptionPdf({
      toPhone: rx.patient.phone,
      pdfBuffer: builtBuffer,
      filename,
      patientName: rx.patient.fullName,
      doctorName: rx.doctor.user.fullName,
      clinicName: rx.clinic.name,
      followUpDate: rx.consultation.followUpDate,
      lastWhatsappInboundAt: rx.patient.lastWhatsappInboundAt,
      existingMediaId: rx.whatsappMediaId,
      existingMediaUploadedAt: rx.whatsappMediaUploadedAt,
    });

    const sentAt = new Date();
    const updated = await prisma.prescription.update({
      where: { id: rx.id },
      data: {
        pdfStorageKey: storageKey,
        whatsappMediaId: result.whatsappMediaId,
        whatsappMediaUploadedAt: result.whatsappMediaUploadedAt,
        whatsappMessageId: result.whatsappMessageId,
        deliveryStatus: WhatsappDeliveryStatus.SENT,
        deliveryError: null,
        sentAt,
        sentByUserId: params.actorUserId,
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });

    await prisma.notificationLog.create({
      data: {
        clinicId: rx.clinicId,
        patientId: rx.patientId,
        appointmentId: rx.consultation.appointmentId,
        channel: NotificationChannel.WHATSAPP,
        templateType: 'CLINIC_PRESCRIPTION_PDF',
        status: NotificationStatus.SENT,
        externalMessageId: result.whatsappMessageId,
        payload: {
          prescriptionId: rx.id,
          prescriptionNumber: rx.prescriptionNumber,
          mode: result.mode,
          mediaId: result.whatsappMediaId,
        },
        sentAt,
      },
    });

    emitPrescriptionDeliveryUpdate({
      clinicId: rx.clinicId,
      prescriptionId: rx.id,
      appointmentId: rx.consultation.appointmentId,
      patientId: rx.patientId,
      deliveryStatus: SharedDeliveryStatus.SENT,
      whatsappMessageId: result.whatsappMessageId,
      sentAt: sentAt.toISOString(),
      updatedAt: new Date().toISOString(),
    });

    return updated;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'WhatsApp delivery failed';
    logger.error({ err, prescriptionId: rx.id }, 'Failed to send prescription via WhatsApp');

    const failed = await prisma.prescription.update({
      where: { id: rx.id },
      data: {
        deliveryStatus: WhatsappDeliveryStatus.FAILED,
        deliveryError: errorMessage.slice(0, 490),
        sentByUserId: params.actorUserId,
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });

    await prisma.notificationLog.create({
      data: {
        clinicId: rx.clinicId,
        patientId: rx.patientId,
        appointmentId: rx.consultation.appointmentId,
        channel: NotificationChannel.WHATSAPP,
        templateType: 'CLINIC_PRESCRIPTION_PDF',
        status: NotificationStatus.FAILED,
        errorMessage: errorMessage.slice(0, 490),
        payload: {
          prescriptionId: rx.id,
          prescriptionNumber: rx.prescriptionNumber,
        },
      },
    });

    emitPrescriptionDeliveryUpdate({
      clinicId: rx.clinicId,
      prescriptionId: rx.id,
      appointmentId: rx.consultation.appointmentId,
      patientId: rx.patientId,
      deliveryStatus: SharedDeliveryStatus.FAILED,
      deliveryError: errorMessage.slice(0, 490),
      updatedAt: new Date().toISOString(),
    });

    return failed;
  }
}

export interface SaveConsultationAndPrescriptionInput {
  clinicId: string;
  appointmentId: string;
  actorUserId: string;
  actorRole: Role;
  doctorProfileId?: string | null;
  chiefComplaints: string;
  historyOfPresentIllness?: string | null;
  examinationNotes?: string | null;
  diagnosisTags: string[];
  clinicalSummary?: string | null;
  advice?: string | null;
  followUpDate?: string | null;
  followUpNotes?: string | null;
  finalize: boolean;
  sendToWhatsapp?: boolean;
  prescription?: {
    items: Array<{
      medicineId?: string | null;
      drugName: string;
      genericName?: string | null;
      strength: string;
      dosageForm: any;
      frequency: string;
      durationDays: number;
      quantity?: number | null;
      foodInstruction: any;
      instructions?: string | null;
    }>;
    notes?: string | null;
    allergyOverrideAck?: boolean;
    allergyOverrideReason?: string | null;
  };
  req?: Request;
}

export async function saveConsultationAndDeliverPrescription(
  input: SaveConsultationAndPrescriptionInput
) {
  const appointment = await prisma.appointment.findFirst({
    where: { id: input.appointmentId, clinicId: input.clinicId, deletedAt: null },
  });
  if (!appointment) throw new NotFoundError('Appointment not found');

  if (input.actorRole === Role.DOCTOR && input.doctorProfileId !== appointment.doctorId) {
    throw new ForbiddenError('Only the assigned doctor can author this consultation');
  }

  if (input.prescription?.items?.length) {
    const conflicts = await detectAllergyConflicts(appointment.patientId, input.prescription.items);
    if (conflicts.length > 0 && !input.prescription.allergyOverrideAck) {
      throw new ConflictError('Allergy conflict detected in prescription items', { conflicts });
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const consultation = await tx.consultation.upsert({
      where: { appointmentId: input.appointmentId },
      update: {
        chiefComplaints: input.chiefComplaints,
        historyOfPresentIllness: input.historyOfPresentIllness ?? null,
        examinationNotes: input.examinationNotes ?? null,
        diagnosisTags: input.diagnosisTags,
        clinicalSummary: input.clinicalSummary ?? null,
        advice: input.advice ?? null,
        followUpDate: input.followUpDate ? new Date(input.followUpDate) : null,
        followUpNotes: input.followUpNotes ?? null,
        isFinalized: input.finalize,
        finalizedAt: input.finalize ? now : null,
      },
      create: {
        clinicId: input.clinicId,
        appointmentId: input.appointmentId,
        patientId: appointment.patientId,
        doctorId: appointment.doctorId,
        chiefComplaints: input.chiefComplaints,
        historyOfPresentIllness: input.historyOfPresentIllness ?? null,
        examinationNotes: input.examinationNotes ?? null,
        diagnosisTags: input.diagnosisTags,
        clinicalSummary: input.clinicalSummary ?? null,
        advice: input.advice ?? null,
        followUpDate: input.followUpDate ? new Date(input.followUpDate) : null,
        followUpNotes: input.followUpNotes ?? null,
        isFinalized: input.finalize,
        finalizedAt: input.finalize ? now : null,
      },
    });

    let savedRx = null;
    if (input.prescription) {
      const existingRx = await tx.prescription.findUnique({
        where: { consultationId: consultation.id },
      });

      if (existingRx) {
        await tx.prescriptionItem.deleteMany({ where: { prescriptionId: existingRx.id } });
        savedRx = await tx.prescription.update({
          where: { id: existingRx.id },
          data: {
            allergyOverrideAck: Boolean(input.prescription.allergyOverrideAck),
            allergyOverrideReason: input.prescription.allergyOverrideReason ?? null,
            notes: input.prescription.notes ?? null,
            whatsappMediaId: null, // Invalidate cached media since Rx content was updated
            whatsappMediaUploadedAt: null,
            items: {
              create: input.prescription.items.map((item, idx) => ({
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
            clinicId: input.clinicId,
            consultationId: consultation.id,
            patientId: appointment.patientId,
            doctorId: appointment.doctorId,
            prescriptionNumber: rxNumber,
            verificationCode,
            allergyOverrideAck: Boolean(input.prescription.allergyOverrideAck),
            allergyOverrideReason: input.prescription.allergyOverrideReason ?? null,
            notes: input.prescription.notes ?? null,
            deliveryStatus: WhatsappDeliveryStatus.NOT_SENT,
            items: {
              create: input.prescription.items.map((item, idx) => ({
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

    const nextApptStatus = input.finalize
      ? AppointmentStatus.COMPLETED
      : AppointmentStatus.IN_CONSULTATION;

    await tx.appointment.update({
      where: { id: input.appointmentId },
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
        clinicId: input.clinicId,
        actorId: input.actorUserId,
        actorRole: input.actorRole,
        action: AuditAction.CREATE,
        entityType: AuditEntityType.CONSULTATION,
        entityId: consultation.id,
        patientId: appointment.patientId,
        metadata: {
          appointmentId: input.appointmentId,
          finalize: input.finalize,
          rxId: savedRx?.id ?? null,
          sendToWhatsapp: Boolean(input.sendToWhatsapp),
        },
        req: input.req,
      },
      tx
    );

    return { consultation, prescription: savedRx, nextApptStatus };
  });

  emitQueueUpdate({
    clinicId: input.clinicId,
    appointmentId: appointment.id,
    doctorId: appointment.doctorId,
    tokenDisplay: appointment.tokenDisplay,
    previousStatus: appointment.status as unknown as SharedAppointmentStatus,
    newStatus: result.nextApptStatus as unknown as SharedAppointmentStatus,
    updatedAt: new Date().toISOString(),
  });
  void broadcastDoctorQueueState(appointment.doctorId, appointment.appointmentDate);

  let finalPrescription = result.prescription;
  if (finalPrescription) {
    // 2. Generate PDF & 3. Upload to configured cloud/local storage with graceful fallback
    let built: Awaited<ReturnType<typeof buildPrescriptionPdfBuffer>>;
    try {
      built = await buildPrescriptionPdfBuffer(finalPrescription.id);
    } catch (err) {
      logger.error({ err, prescriptionId: finalPrescription.id }, 'PDF build failed during Rx save');
      if (err instanceof PdfGenerationError) throw err;
      throw new PdfGenerationError(
        err instanceof Error ? `PDF generation failed: ${err.message}` : 'PDF generation failed'
      );
    }

    let pdfStorageKey: string | null = built.storageKey;
    let pdfUrl: string = `/api/v1/prescriptions/${finalPrescription.id}/pdf`;

    try {
      const stored = await storageService.putObject({
        key: built.storageKey,
        buffer: built.pdfBuffer,
        mimeType: 'application/pdf',
      });
      pdfStorageKey = stored.key;
      pdfUrl = stored.url ?? pdfUrl;
    } catch (storageErr) {
      logger.warn(
        { err: storageErr, prescriptionId: finalPrescription.id, storageKey: built.storageKey },
        'Storage upload failed after saving Rx; falling back to direct API PDF route'
      );
      pdfStorageKey = null;
    }

    finalPrescription = await prisma.prescription.update({
      where: { id: finalPrescription.id },
      data: {
        pdfStorageKey,
        pdfUrl,
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });

    // 4. Non-blocking WhatsApp dispatch if requested
    if (input.sendToWhatsapp && input.finalize) {
      finalPrescription = await dispatchPrescriptionWhatsapp({
        prescriptionId: finalPrescription.id,
        actorUserId: input.actorUserId,
        pdfBuffer: built.pdfBuffer,
      });
    }
  }

  return {
    consultation: result.consultation,
    prescription: finalPrescription,
  };
}
