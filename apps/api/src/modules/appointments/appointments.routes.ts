import { AppointmentStatus, AuditAction, AuditEntityType, Prisma, Role } from '@prisma/client';
import { Router } from 'express';
import { AppointmentStatus as SharedAppointmentStatus } from '@clinic/shared-types';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { recordAuditLog } from '../../services/audit.service';
import { broadcastDoctorQueueState, emitQueueUpdate } from '../../sockets/queue.socket';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { createAppointmentSchema, transitionStatusSchema } from './appointments.schema';

export const appointmentsRouter = Router();
appointmentsRouter.use(authenticate);

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const VALID_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  SCHEDULED: [AppointmentStatus.WAITING, AppointmentStatus.NO_SHOW, AppointmentStatus.CANCELLED],
  WAITING: [
    AppointmentStatus.VITALS_DONE,
    AppointmentStatus.IN_CONSULTATION,
    AppointmentStatus.NO_SHOW,
    AppointmentStatus.CANCELLED,
  ],
  VITALS_DONE: [
    AppointmentStatus.IN_CONSULTATION,
    AppointmentStatus.NO_SHOW,
    AppointmentStatus.CANCELLED,
  ],
  IN_CONSULTATION: [AppointmentStatus.COMPLETED],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

// Compute available slots for a doctor on a date
appointmentsRouter.get(
  '/slots',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const doctorId = req.query.doctorId as string;
    const dateStr = req.query.date as string;

    if (!doctorId || !dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestError('doctorId and date (YYYY-MM-DD) are required');
    }

    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, clinicId, deletedAt: null },
      include: { schedules: { where: { isActive: true } } },
    });
    if (!doctor) throw new NotFoundError('Doctor not found');

    const dateObj = new Date(`${dateStr}T00:00:00.000Z`);
    const dayOfWeek = dateObj.getUTCDay();

    const leave = await prisma.doctorLeave.findFirst({
      where: { doctorId, leaveDate: dateObj, isFullDay: true },
    });
    if (leave) {
      res.json({ success: true, data: { date: dateStr, slots: [], onLeave: true, reason: leave.reason } });
      return;
    }

    const daySchedules = doctor.schedules.filter((s) => s.dayOfWeek === dayOfWeek);
    const booked = await prisma.appointment.findMany({
      where: {
        doctorId,
        appointmentDate: dateObj,
        deletedAt: null,
        status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
      },
      select: { startTime: true, endTime: true },
    });

    const bookedStarts = new Set(booked.map((b) => b.startTime));
    const slots: Array<{ startTime: string; endTime: string; isBooked: boolean }> = [];

    for (const sched of daySchedules) {
      const step = sched.slotDurationMins || doctor.slotDurationMins;
      let cursor = timeToMinutes(sched.startTime);
      const end = timeToMinutes(sched.endTime);

      while (cursor + step <= end) {
        const startTime = minutesToTime(cursor);
        const endTime = minutesToTime(cursor + step);
        slots.push({
          startTime,
          endTime,
          isBooked: bookedStarts.has(startTime),
        });
        cursor += step;
      }
    }

    res.json({ success: true, data: { date: dateStr, slotDurationMins: doctor.slotDurationMins, slots } });
  })
);

// List appointments & live queue board for a date (defaults to today)
appointmentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const dateStr = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const doctorId = req.query.doctorId as string | undefined;
    const status = req.query.status as AppointmentStatus | undefined;

    const dateObj = new Date(`${dateStr}T00:00:00.000Z`);

    const appointments = await prisma.appointment.findMany({
      where: {
        clinicId,
        appointmentDate: dateObj,
        deletedAt: null,
        ...(doctorId ? { doctorId } : {}),
        ...(status ? { status } : {}),
      },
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
            allergies: { where: { isActive: true, deletedAt: null } },
          },
        },
        doctor: {
          include: {
            user: { select: { id: true, fullName: true } },
          },
        },
        vitalRecord: true,
        consultation: {
          select: {
            id: true,
            isFinalized: true,
            prescription: {
              select: {
                id: true,
                prescriptionNumber: true,
                deliveryStatus: true,
                deliveryError: true,
                whatsappMessageId: true,
                sentAt: true,
                deliveredAt: true,
                readAt: true,
              },
            },
          },
        },
      },
      orderBy: [{ tokenNumber: 'asc' }, { scheduledAt: 'asc' }],
    });

    res.json({ success: true, data: appointments });
  })
);

// Fetch single appointment with patient, allergies, vitals, and consultation/Rx status
appointmentsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const appt = await prisma.appointment.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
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
            allergies: { where: { isActive: true, deletedAt: null } },
          },
        },
        doctor: {
          include: {
            user: { select: { id: true, fullName: true } },
          },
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
    if (!appt) throw new NotFoundError('Appointment not found');
    res.json({ success: true, data: appt });
  })
);

// Book appointment (or Walk-in with immediate check-in) with DB-level double-booking protection
appointmentsRouter.post(
  '/',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  validate({ body: createAppointmentSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const { patientId, doctorId, appointmentDate, startTime, type, chiefComplaint, checkInImmediately } =
      req.body;

    const [patient, doctor] = await Promise.all([
      prisma.patient.findFirst({ where: { id: patientId, clinicId, deletedAt: null } }),
      prisma.doctorProfile.findFirst({ where: { id: doctorId, clinicId, deletedAt: null } }),
    ]);

    if (!patient) throw new NotFoundError('Patient not found');
    if (!doctor) throw new NotFoundError('Doctor not found');

    const dateObj = new Date(`${appointmentDate}T00:00:00.000Z`);
    const slotDuration = doctor.slotDurationMins;
    const startMins = timeToMinutes(startTime);
    const endTime = minutesToTime(startMins + slotDuration);
    const scheduledAt = new Date(`${appointmentDate}T${startTime}:00.000Z`);
    const activeSlotKey = `${doctorId}_${scheduledAt.toISOString()}`;

    const created = await prisma.$transaction(
      async (tx) => {
        // Check overlapping time slots for the same doctor on that date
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
        const hasOverlap = existingSameDay.some((appt) => {
          const exStart = timeToMinutes(appt.startTime);
          const exEnd = timeToMinutes(appt.endTime);
          return startMins < exEnd && endMins > exStart;
        });

        if (hasOverlap) {
          throw new ConflictError('Selected time slot overlaps with an existing appointment');
        }

        let tokenNumber: number | null = null;
        let tokenDisplay: string | null = null;
        let status: AppointmentStatus = AppointmentStatus.SCHEDULED;
        let checkedInAt: Date | null = null;

        if (checkInImmediately) {
          const tokenSeq = await tx.queueTokenSequence.upsert({
            where: { clinicId_queueDate: { clinicId, queueDate: dateObj } },
            update: { lastToken: { increment: 1 } },
            create: { clinicId, queueDate: dateObj, lastToken: 1 },
          });
          tokenNumber = tokenSeq.lastToken;
          tokenDisplay = `T-${String(tokenNumber).padStart(3, '0')}`;
          status = AppointmentStatus.WAITING;
          checkedInAt = new Date();
        }

        const appointment = await tx.appointment.create({
          data: {
            clinicId,
            patientId,
            doctorId,
            bookedById: req.user!.userId,
            appointmentDate: dateObj,
            startTime,
            endTime,
            scheduledAt,
            slotDurationMins: slotDuration,
            activeSlotKey,
            type,
            status,
            tokenNumber,
            tokenDisplay,
            chiefComplaint: chiefComplaint ?? null,
            checkedInAt,
          },
          include: {
            patient: {
              select: {
                id: true,
                patientCode: true,
                fullName: true,
                allergies: { where: { isActive: true, deletedAt: null } },
              },
            },
            doctor: { include: { user: { select: { fullName: true } } } },
          },
        });

        await recordAuditLog(
          {
            clinicId,
            actorId: req.user!.userId,
            actorRole: req.user!.role,
            action: AuditAction.CREATE,
            entityType: AuditEntityType.APPOINTMENT,
            entityId: appointment.id,
            patientId,
            metadata: { doctorId, appointmentDate, startTime, status },
            req,
          },
          tx
        );

        return appointment;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    if (created.status === AppointmentStatus.WAITING) {
      emitQueueUpdate({
        clinicId,
        appointmentId: created.id,
        doctorId: created.doctorId,
        tokenDisplay: created.tokenDisplay,
        previousStatus: SharedAppointmentStatus.SCHEDULED,
        newStatus: SharedAppointmentStatus.WAITING,
        updatedAt: new Date().toISOString(),
      });
      void broadcastDoctorQueueState(created.doctorId, created.appointmentDate);
    }

    res.status(201).json({ success: true, data: created });
  })
);

// Transition appointment status + generate check-in token + broadcast via Socket.io
appointmentsRouter.patch(
  '/:id/status',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  validate({ body: transitionStatusSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const { status: nextStatus, cancellationReason } = req.body as {
      status: AppointmentStatus;
      cancellationReason?: string;
    };

    const existing = await prisma.appointment.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Appointment not found');

    if (!VALID_TRANSITIONS[existing.status].includes(nextStatus)) {
      throw new BadRequestError(`Invalid status transition from ${existing.status} to ${nextStatus}`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const now = new Date();
      let tokenNumber = existing.tokenNumber;
      let tokenDisplay = existing.tokenDisplay;

      if (nextStatus === AppointmentStatus.WAITING && !tokenNumber) {
        const tokenSeq = await tx.queueTokenSequence.upsert({
          where: { clinicId_queueDate: { clinicId, queueDate: existing.appointmentDate } },
          update: { lastToken: { increment: 1 } },
          create: { clinicId, queueDate: existing.appointmentDate, lastToken: 1 },
        });
        tokenNumber = tokenSeq.lastToken;
        tokenDisplay = `T-${String(tokenNumber).padStart(3, '0')}`;
      }

      const releaseSlot =
        nextStatus === AppointmentStatus.CANCELLED || nextStatus === AppointmentStatus.NO_SHOW;

      const saved = await tx.appointment.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          tokenNumber,
          tokenDisplay,
          ...(releaseSlot ? { activeSlotKey: null } : {}),
          ...(nextStatus === AppointmentStatus.WAITING ? { checkedInAt: now } : {}),
          ...(nextStatus === AppointmentStatus.VITALS_DONE ? { vitalsDoneAt: now } : {}),
          ...(nextStatus === AppointmentStatus.IN_CONSULTATION ? { consultationStartedAt: now } : {}),
          ...(nextStatus === AppointmentStatus.COMPLETED ? { completedAt: now } : {}),
          ...(nextStatus === AppointmentStatus.CANCELLED
            ? { cancelledAt: now, cancellationReason: cancellationReason ?? null }
            : {}),
        },
        include: {
          patient: {
            select: {
              id: true,
              patientCode: true,
              fullName: true,
              allergies: { where: { isActive: true, deletedAt: null } },
            },
          },
          doctor: { include: { user: { select: { fullName: true } } } },
        },
      });

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.UPDATE,
          entityType: AuditEntityType.APPOINTMENT,
          entityId: saved.id,
          patientId: saved.patientId,
          metadata: { from: existing.status, to: nextStatus, tokenDisplay },
          req,
        },
        tx
      );

      return saved;
    });

    emitQueueUpdate({
      clinicId,
      appointmentId: updated.id,
      doctorId: updated.doctorId,
      tokenDisplay: updated.tokenDisplay,
      previousStatus: existing.status as unknown as SharedAppointmentStatus,
      newStatus: nextStatus as unknown as SharedAppointmentStatus,
      updatedAt: new Date().toISOString(),
    });
    void broadcastDoctorQueueState(updated.doctorId, updated.appointmentDate);

    res.json({ success: true, data: updated });
  })
);
