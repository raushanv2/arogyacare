import crypto from 'crypto';
import {
  AppointmentStatus,
  AppointmentType,
  Prisma,
  RelationToPrimary,
  StorageProvider,
} from '@prisma/client';
import { AppointmentStatus as SharedAppointmentStatus } from '@clinic/shared-types';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { prisma } from '../../config/prisma';
import { authenticatePatient } from '../../middleware/patientAuth';
import { validate } from '../../middleware/validate';
import { notificationService } from '../../services/notification.service';
import { buildInvoicePdfFromRecord } from '../../services/pdf.service';
import { storageService } from '../../services/storage';
import { broadcastDoctorQueueState, emitQueueUpdate } from '../../sockets/queue.socket';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  assertValidUuid,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PdfGenerationError,
  UnauthorizedError,
} from '../../utils/errors';
import { deliverGeneratedPdf } from '../../utils/pdfResponse';
import { buildPrescriptionPdfBuffer } from '../consultation/consultation.service';
import { normalizePhone } from '../../utils/phone';
import {
  addFamilyMemberSchema,
  publicBookSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from './patient-portal.schema';
import {
  generateSequentialPatientCode,
  getAppointmentTrackingSnapshot,
  getDoctorAvailableSlots,
  minutesToTime,
  timeToMinutes,
} from './patient-portal.service';

export const publicPortalRouter = Router();
export const patientAuthRouter = Router();
export const patientPortalRouter = Router();

const publicBookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => {
    const phone = typeof req.body?.phone === 'string' ? normalizePhone(req.body.phone) : req.ip;
    return `otp:${phone}`;
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

// ============================================================================
// 1. PUBLIC DISCOVERY & GUEST BOOKING (/api/public/*)
// ============================================================================

publicPortalRouter.get(
  '/clinic-info',
  asyncHandler(async (_req, res) => {
    const [clinics, doctors] = await Promise.all([
      prisma.clinic.findMany({
        where: { isActive: true, deletedAt: null },
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          city: true,
          state: true,
          pincode: true,
          phone: true,
          email: true,
        },
        orderBy: { name: 'asc' },
      }),
      prisma.doctorProfile.findMany({
        where: { isAvailable: true, deletedAt: null },
        select: {
          id: true,
          clinicId: true,
          specialization: true,
          qualification: true,
          consultationFee: true,
          followUpFee: true,
          slotDurationMins: true,
          user: { select: { fullName: true } },
          schedules: {
            where: { isActive: true },
            select: { dayOfWeek: true, startTime: true, endTime: true, slotDurationMins: true },
            orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
          },
        },
        orderBy: { user: { fullName: 'asc' } },
      }),
    ]);

    const specialties = Array.from(new Set(doctors.map((d) => d.specialization)));

    res.json({
      success: true,
      data: { clinics, specialties, doctors },
    });
  })
);

publicPortalRouter.get(
  '/doctors/:doctorId/slots',
  asyncHandler(async (req, res) => {
    const doctorId = String(req.params.doctorId);
    const dateStr = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestError('date must be in YYYY-MM-DD format');
    }

    const slotData = await getDoctorAvailableSlots(doctorId, dateStr);
    res.json({ success: true, data: slotData });
  })
);

publicPortalRouter.post(
  '/book',
  publicBookLimiter,
  validate({ body: publicBookSchema }),
  asyncHandler(async (req, res) => {
    const {
      doctorId,
      appointmentDate,
      startTime,
      phone: rawPhone,
      fullName,
      gender,
      dateOfBirth,
      ageYears,
      chiefComplaint,
      patientId,
    } = req.body;

    const normalizedPhone = normalizePhone(rawPhone);
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, isAvailable: true, deletedAt: null },
      include: { user: { select: { fullName: true } } },
    });
    if (!doctor) throw new NotFoundError('Selected doctor is unavailable');

    const clinicId = req.body.clinicId || doctor.clinicId;
    const dateObj = new Date(`${appointmentDate}T00:00:00.000Z`);
    const slotDuration = doctor.slotDurationMins;
    const startMins = timeToMinutes(startTime);
    const endTime = minutesToTime(startMins + slotDuration);
    const scheduledAt = new Date(`${appointmentDate}T${startTime}:00.000Z`);
    const activeSlotKey = `${doctorId}_${scheduledAt.toISOString()}`;

    const resolvedDob = dateOfBirth
      ? new Date(dateOfBirth)
      : new Date(Date.UTC(new Date().getUTCFullYear() - (ageYears ?? 30), 0, 1));

    const booked = await prisma.$transaction(
      async (tx) => {
        const existingSameDay = await tx.appointment.findMany({
          where: {
            doctorId,
            appointmentDate: dateObj,
            deletedAt: null,
            status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
          },
          select: { startTime: true, endTime: true },
        });

        const endMins = startMins + slotDuration;
        const overlaps = existingSameDay.some((appt) => {
          return startMins < timeToMinutes(appt.endTime) && endMins > timeToMinutes(appt.startTime);
        });
        if (overlaps) {
          throw new ConflictError('Selected time slot is no longer available');
        }

        let patient = patientId
          ? await tx.patient.findFirst({
              where: { id: patientId, phone: normalizedPhone, deletedAt: null },
            })
          : await tx.patient.findFirst({
              where: {
                clinicId,
                phone: normalizedPhone,
                fullName: { equals: fullName.trim(), mode: 'insensitive' },
                deletedAt: null,
              },
            });

        if (!patient) {
          const patientCode = await generateSequentialPatientCode(tx, clinicId);
          patient = await tx.patient.create({
            data: {
              clinicId,
              patientCode,
              fullName: fullName.trim(),
              dateOfBirth: resolvedDob,
              gender,
              phone: normalizedPhone,
              relationToPrimary: RelationToPrimary.SELF,
              portalEnabled: true,
            },
          });
        }

        const appointment = await tx.appointment.create({
          data: {
            clinicId,
            patientId: patient.id,
            doctorId,
            bookedById: null,
            appointmentDate: dateObj,
            startTime,
            endTime,
            scheduledAt,
            slotDurationMins: slotDuration,
            activeSlotKey,
            type: AppointmentType.BOOKED,
            status: AppointmentStatus.SCHEDULED,
            chiefComplaint: chiefComplaint ?? null,
          },
          include: {
            patient: { select: { id: true, patientCode: true, fullName: true, phone: true } },
            doctor: { include: { user: { select: { fullName: true } } } },
          },
        });

        return appointment;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    emitQueueUpdate({
      clinicId,
      appointmentId: booked.id,
      doctorId,
      tokenDisplay: booked.tokenDisplay,
      previousStatus: SharedAppointmentStatus.SCHEDULED,
      newStatus: SharedAppointmentStatus.SCHEDULED,
      updatedAt: new Date().toISOString(),
    });
    void broadcastDoctorQueueState(doctorId, dateObj);

    void notificationService.sendAppointmentConfirmation({
      clinicId,
      patientId: booked.patient.id,
      appointmentId: booked.id,
      toPhone: normalizedPhone,
      patientName: booked.patient.fullName,
      doctorName: doctor.user.fullName,
      date: appointmentDate,
      time: startTime,
      trackingToken: booked.publicTrackingToken,
      tokenDisplay: booked.tokenDisplay,
    });

    res.status(201).json({
      success: true,
      data: {
        appointmentId: booked.id,
        publicTrackingToken: booked.publicTrackingToken,
        appointmentDate,
        startTime: booked.startTime,
        endTime: booked.endTime,
        status: booked.status,
        patient: booked.patient,
        doctorName: doctor.user.fullName,
      },
    });
  })
);

publicPortalRouter.get(
  '/track/:trackingToken',
  asyncHandler(async (req, res) => {
    const snapshot = await getAppointmentTrackingSnapshot(String(req.params.trackingToken));
    res.json({ success: true, data: snapshot });
  })
);

publicPortalRouter.post(
  '/track/:trackingToken/arrive',
  asyncHandler(async (req, res) => {
    const trackingToken = String(req.params.trackingToken);
    const appt = await prisma.appointment.findUnique({
      where: { publicTrackingToken: trackingToken },
    });
    if (!appt || appt.deletedAt) throw new NotFoundError('Appointment not found');

    if (appt.status !== AppointmentStatus.SCHEDULED) {
      const snapshot = await getAppointmentTrackingSnapshot(trackingToken);
      res.json({ success: true, data: snapshot });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const tokenSeq = await tx.queueTokenSequence.upsert({
        where: { clinicId_queueDate: { clinicId: appt.clinicId, queueDate: appt.appointmentDate } },
        update: { lastToken: { increment: 1 } },
        create: { clinicId: appt.clinicId, queueDate: appt.appointmentDate, lastToken: 1 },
      });
      const tokenNumber = tokenSeq.lastToken;
      const tokenDisplay = `T-${String(tokenNumber).padStart(3, '0')}`;

      return tx.appointment.update({
        where: { id: appt.id },
        data: {
          status: AppointmentStatus.WAITING,
          tokenNumber,
          tokenDisplay,
          checkedInAt: new Date(),
        },
      });
    });

    emitQueueUpdate({
      clinicId: updated.clinicId,
      appointmentId: updated.id,
      doctorId: updated.doctorId,
      tokenDisplay: updated.tokenDisplay,
      previousStatus: SharedAppointmentStatus.SCHEDULED,
      newStatus: SharedAppointmentStatus.WAITING,
      updatedAt: new Date().toISOString(),
    });
    await broadcastDoctorQueueState(updated.doctorId, updated.appointmentDate);

    const snapshot = await getAppointmentTrackingSnapshot(trackingToken);
    res.json({ success: true, data: snapshot });
  })
);

publicPortalRouter.get(
  '/track/:trackingToken/prescription-pdf',
  asyncHandler(async (req, res) => {
    const trackingToken = String(req.params.trackingToken || '').trim();
    if (!trackingToken || trackingToken === 'undefined' || trackingToken === 'null') {
      throw new BadRequestError('Invalid tracking token');
    }

    const appt = await prisma.appointment.findUnique({
      where: { publicTrackingToken: trackingToken },
      select: {
        deletedAt: true,
        consultation: {
          select: {
            prescription: { select: { id: true, deletedAt: true } },
          },
        },
      },
    });
    if (!appt || appt.deletedAt || !appt.consultation?.prescription || appt.consultation.prescription.deletedAt) {
      throw new NotFoundError('Signed prescription is not yet available');
    }

    let built: Awaited<ReturnType<typeof buildPrescriptionPdfBuffer>>;
    try {
      built = await buildPrescriptionPdfBuffer(appt.consultation.prescription.id);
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

// ============================================================================
// 2. PATIENT OTP AUTHENTICATION (/api/patient-auth/*)
// ============================================================================

patientAuthRouter.post(
  '/request-otp',
  otpRequestLimiter,
  validate({ body: requestOtpSchema }),
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body.phone);

    // Enforce strict max 3 OTP requests per 10 mins per phone at DB level
    const tenMinsAgo = new Date(Date.now() - 10 * 60 * 1000);
    const recentCount = await prisma.otpVerification.count({
      where: { phone, createdAt: { gte: tenMinsAgo } },
    });
    if (recentCount >= 3) {
      throw new BadRequestError('Too many OTP requests for this number. Please wait 10 minutes.');
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');

    await prisma.otpVerification.create({
      data: {
        phone,
        otpHash,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    if (env.NODE_ENV === 'development') {
      logger.info({ phone, otp }, '[DEV PATIENT OTP] Generated verification code');
    }
    await notificationService.sendOtp(phone, otp);

    res.json({
      success: true,
      data: {
        phone,
        sent: true,
        expiresInSeconds: 600,
        ...(env.NODE_ENV === 'development' || env.DEMO_OTP_MODE ? { devOtp: otp } : {}),
      },
    });
  })
);

patientAuthRouter.post(
  '/verify-otp',
  validate({ body: verifyOtpSchema }),
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const otpHash = crypto.createHash('sha256').update(req.body.otp).digest('hex');

    const latestOtp = await prisma.otpVerification.findFirst({
      where: { phone, verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestOtp || latestOtp.expiresAt < new Date()) {
      throw new UnauthorizedError('OTP expired or not found. Please request a new OTP.');
    }

    if (latestOtp.attempts >= 5) {
      throw new UnauthorizedError('Maximum OTP attempts exceeded. Please request a new OTP.');
    }

    if (latestOtp.otpHash !== otpHash) {
      await prisma.otpVerification.update({
        where: { id: latestOtp.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedError('Invalid OTP code');
    }

    await prisma.otpVerification.update({
      where: { id: latestOtp.id },
      data: { verifiedAt: new Date() },
    });

    const profiles = await prisma.patient.findMany({
      where: { phone, portalEnabled: true, deletedAt: null },
      select: {
        id: true,
        clinicId: true,
        patientCode: true,
        fullName: true,
        dateOfBirth: true,
        gender: true,
        bloodGroup: true,
        relationToPrimary: true,
        chronicConditions: true,
        allergies: { where: { isActive: true, deletedAt: null } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const accessToken = jwt.sign(
      {
        role: 'PATIENT',
        phone,
        primaryPatientId: profiles[0]?.id ?? null,
      },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      data: {
        accessToken,
        phone,
        profiles,
      },
    });
  })
);

// ============================================================================
// 3. AUTHENTICATED PATIENT HEALTH VAULT & FAMILY (/api/patient/*)
// ============================================================================

patientPortalRouter.use(authenticatePatient);

patientPortalRouter.post(
  '/family-members',
  validate({ body: addFamilyMemberSchema }),
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const { fullName, dateOfBirth, gender, relationToPrimary, chronicConditions } = req.body;

    let clinicId = req.body.clinicId as string | undefined;
    if (!clinicId) {
      const existingProfile = await prisma.patient.findFirst({
        where: { phone, deletedAt: null },
        select: { clinicId: true },
      });
      if (existingProfile) {
        clinicId = existingProfile.clinicId;
      } else {
        const defaultClinic = await prisma.clinic.findFirst({
          where: { isActive: true, deletedAt: null },
          select: { id: true },
        });
        if (!defaultClinic) throw new NotFoundError('No active clinic found');
        clinicId = defaultClinic.id;
      }
    }

    const member = await prisma.$transaction(async (tx) => {
      const patientCode = await generateSequentialPatientCode(tx, clinicId!);
      return tx.patient.create({
        data: {
          clinicId: clinicId!,
          patientCode,
          fullName: fullName.trim(),
          dateOfBirth: new Date(dateOfBirth),
          gender,
          phone,
          relationToPrimary,
          chronicConditions,
          portalEnabled: true,
        },
        include: { allergies: { where: { isActive: true, deletedAt: null } } },
      });
    });

    res.status(201).json({ success: true, data: member });
  })
);

patientPortalRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const profiles = await prisma.patient.findMany({
      where: { phone, portalEnabled: true, deletedAt: null },
      include: {
        allergies: { where: { isActive: true, deletedAt: null } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const profileIds = profiles.map((p) => p.id);
    if (profileIds.length === 0) {
      res.json({
        success: true,
        data: { phone, profiles: [], upcomingAppointments: [], recentVisits: [] },
      });
      return;
    }

    const todayStart = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

    const [upcomingRaw, recentVisits] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          patientId: { in: profileIds },
          deletedAt: null,
          appointmentDate: { gte: todayStart },
          status: {
            in: [
              AppointmentStatus.SCHEDULED,
              AppointmentStatus.WAITING,
              AppointmentStatus.VITALS_DONE,
              AppointmentStatus.IN_CONSULTATION,
            ],
          },
        },
        include: {
          patient: { select: { id: true, patientCode: true, fullName: true, relationToPrimary: true } },
          doctor: { include: { user: { select: { fullName: true } } } },
          clinic: { select: { id: true, name: true, city: true } },
        },
        orderBy: [{ appointmentDate: 'asc' }, { startTime: 'asc' }],
      }),
      prisma.appointment.findMany({
        where: {
          patientId: { in: profileIds },
          deletedAt: null,
          status: AppointmentStatus.COMPLETED,
        },
        include: {
          patient: { select: { id: true, patientCode: true, fullName: true } },
          doctor: { include: { user: { select: { fullName: true } } } },
          consultation: {
            select: {
              id: true,
              chiefComplaints: true,
              diagnosisTags: true,
              prescription: { select: { id: true, prescriptionNumber: true } },
            },
          },
        },
        orderBy: { scheduledAt: 'desc' },
        take: 15,
      }),
    ]);

    const upcomingAppointments = await Promise.all(
      upcomingRaw.map(async (appt) => {
        const snapshot = await getAppointmentTrackingSnapshot(appt.publicTrackingToken);
        return {
          ...appt,
          liveQueue: {
            currentToken: snapshot.currentToken,
            patientsAhead: snapshot.patientsAhead,
            estimatedWaitMinutes: snapshot.estimatedWaitMinutes,
          },
        };
      })
    );

    res.json({
      success: true,
      data: {
        phone,
        profiles,
        upcomingAppointments,
        recentVisits,
      },
    });
  })
);

patientPortalRouter.get(
  '/records/:patientId',
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const patientId = String(req.params.patientId);

    const patient = await prisma.patient.findFirst({
      where: { id: patientId, deletedAt: null },
      include: {
        allergies: { where: { isActive: true, deletedAt: null } },
        documents: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
        },
        vitalRecords: {
          where: { deletedAt: null },
          orderBy: { recordedAt: 'desc' },
          take: 25,
        },
        consultations: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          include: {
            doctor: { include: { user: { select: { fullName: true } } } },
            appointment: { select: { appointmentDate: true, startTime: true, tokenDisplay: true } },
            prescription: { include: { items: { orderBy: { sortOrder: 'asc' } } } },
          },
        },
        invoices: {
          where: { deletedAt: null },
          orderBy: { invoiceDate: 'desc' },
          include: {
            items: true,
            payments: true,
          },
        },
      },
    });

    if (!patient) throw new NotFoundError('Patient record not found');
    if (patient.phone !== phone) {
      throw new ForbiddenError('Access denied: patient record does not belong to your verified mobile number');
    }

    res.json({ success: true, data: patient });
  })
);

patientPortalRouter.post(
  '/appointments/:id/arrive',
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const apptId = String(req.params.id);

    const existing = await prisma.appointment.findFirst({
      where: { id: apptId, deletedAt: null },
      include: { patient: { select: { phone: true, fullName: true } } },
    });

    if (!existing) throw new NotFoundError('Appointment not found');
    if (existing.patient.phone !== phone) {
      throw new ForbiddenError('Access denied: appointment does not belong to your mobile number');
    }

    if (existing.status !== AppointmentStatus.SCHEDULED) {
      throw new BadRequestError(`Appointment cannot self check-in from status ${existing.status}`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const tokenSeq = await tx.queueTokenSequence.upsert({
        where: {
          clinicId_queueDate: { clinicId: existing.clinicId, queueDate: existing.appointmentDate },
        },
        update: { lastToken: { increment: 1 } },
        create: {
          clinicId: existing.clinicId,
          queueDate: existing.appointmentDate,
          lastToken: 1,
        },
      });
      const tokenNumber = tokenSeq.lastToken;
      const tokenDisplay = `T-${String(tokenNumber).padStart(3, '0')}`;

      return tx.appointment.update({
        where: { id: existing.id },
        data: {
          status: AppointmentStatus.WAITING,
          tokenNumber,
          tokenDisplay,
          checkedInAt: new Date(),
        },
      });
    });

    emitQueueUpdate({
      clinicId: updated.clinicId,
      appointmentId: updated.id,
      doctorId: updated.doctorId,
      tokenDisplay: updated.tokenDisplay,
      previousStatus: SharedAppointmentStatus.SCHEDULED,
      newStatus: SharedAppointmentStatus.WAITING,
      updatedAt: new Date().toISOString(),
    });
    await broadcastDoctorQueueState(updated.doctorId, updated.appointmentDate);

    const snapshot = await getAppointmentTrackingSnapshot(updated.publicTrackingToken);
    res.json({ success: true, data: snapshot });
  })
);

// Patient-scoped PDF & Document downloads
patientPortalRouter.get(
  '/prescriptions/:prescriptionId/pdf',
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const prescriptionId = assertValidUuid(req.params.prescriptionId, 'prescription ID');
    const rx = await prisma.prescription.findFirst({
      where: { id: prescriptionId, deletedAt: null },
      select: { id: true, patient: { select: { phone: true } } },
    });
    if (!rx) throw new NotFoundError('Prescription not found');
    if (rx.patient.phone !== phone) throw new ForbiddenError('Access denied');

    let built: Awaited<ReturnType<typeof buildPrescriptionPdfBuffer>>;
    try {
      built = await buildPrescriptionPdfBuffer(rx.id);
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

patientPortalRouter.get(
  '/invoices/:invoiceId/pdf',
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const invoiceId = assertValidUuid(req.params.invoiceId, 'invoice ID');
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, deletedAt: null },
      include: {
        clinic: true,
        patient: true,
        doctor: { include: { user: { select: { fullName: true } } } },
        items: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'asc' } },
      },
    });
    if (!invoice) throw new NotFoundError('Invoice not found');
    if (invoice.patient.phone !== phone) throw new ForbiddenError('Access denied');

    let pdfBuffer: Buffer;
    try {
      pdfBuffer = await buildInvoicePdfFromRecord(invoice);
    } catch (err) {
      if (err instanceof PdfGenerationError) throw err;
      throw new PdfGenerationError(
        err instanceof Error ? `Failed to build invoice PDF: ${err.message}` : 'Failed to build invoice PDF'
      );
    }

    await deliverGeneratedPdf(req, res, {
      storageKey: `${invoice.clinicId}/invoices/${invoice.invoiceNumber}.pdf`,
      filename: `${invoice.invoiceNumber}.pdf`,
      pdfBuffer,
    });
  })
);

patientPortalRouter.get(
  '/documents/:docId/download',
  asyncHandler(async (req, res) => {
    const phone = req.patientUser!.phone;
    const doc = await prisma.medicalDocument.findFirst({
      where: { id: String(req.params.docId), deletedAt: null },
      include: { patient: { select: { phone: true } } },
    });
    if (!doc) throw new NotFoundError('Document not found');
    if (doc.patient.phone !== phone) throw new ForbiddenError('Access denied');

    if (doc.storageProvider === StorageProvider.S3 && storageService.isCloud) {
      const signedUrl = await storageService.getSignedDownloadUrl(
        doc.storageKey,
        undefined,
        doc.originalName
      );
      if (signedUrl) {
        if (req.query.mode === 'url') {
          res.json({ success: true, data: { url: signedUrl, filename: doc.originalName } });
          return;
        }
        res.redirect(302, signedUrl);
        return;
      }
    }

    const stream = await storageService.getObjectStream(doc.storageKey);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.originalName)}"`);
    stream.pipe(res);
  })
);
