import { AppointmentStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { NotFoundError } from '../../utils/errors';

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export async function generateSequentialPatientCode(
  tx: Prisma.TransactionClient,
  clinicId: string
): Promise<string> {
  const year = new Date().getFullYear();
  const clinic = await tx.clinic.findUniqueOrThrow({
    where: { id: clinicId },
    select: { code: true },
  });

  const seq = await tx.patientSequence.upsert({
    where: { clinicId_year: { clinicId, year } },
    update: { lastNumber: { increment: 1 } },
    create: { clinicId, year, lastNumber: 1 },
  });

  return `${clinic.code}-${year}-${String(seq.lastNumber).padStart(4, '0')}`;
}

export async function getDoctorAvailableSlots(doctorId: string, dateStr: string) {
  const doctor = await prisma.doctorProfile.findFirst({
    where: { id: doctorId, isAvailable: true, deletedAt: null },
    include: { schedules: { where: { isActive: true } } },
  });
  if (!doctor) {
    throw new NotFoundError('Doctor not found or unavailable');
  }

  const dateObj = new Date(`${dateStr}T00:00:00.000Z`);
  const dayOfWeek = dateObj.getUTCDay();

  const leave = await prisma.doctorLeave.findFirst({
    where: { doctorId, leaveDate: dateObj, isFullDay: true },
  });
  if (leave) {
    return { date: dateStr, slotDurationMins: doctor.slotDurationMins, onLeave: true, slots: [] };
  }

  const daySchedules = doctor.schedules.filter((s) => s.dayOfWeek === dayOfWeek);
  const booked = await prisma.appointment.findMany({
    where: {
      doctorId,
      appointmentDate: dateObj,
      deletedAt: null,
      status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
    },
    select: { startTime: true },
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

  return {
    date: dateStr,
    slotDurationMins: doctor.slotDurationMins,
    onLeave: false,
    slots,
  };
}

export async function getAppointmentTrackingSnapshot(trackingToken: string) {
  const appt = await prisma.appointment.findUnique({
    where: { publicTrackingToken: trackingToken },
    include: {
      clinic: {
        select: { id: true, name: true, code: true, address: true, city: true, phone: true },
      },
      patient: {
        select: { id: true, patientCode: true, fullName: true, phone: true },
      },
      doctor: {
        include: { user: { select: { fullName: true } } },
      },
      consultation: {
        select: {
          id: true,
          isFinalized: true,
          advice: true,
          followUpDate: true,
          prescription: { select: { id: true, prescriptionNumber: true, issuedAt: true } },
        },
      },
      invoices: {
        where: { deletedAt: null },
        select: { id: true, invoiceNumber: true, status: true, grandTotal: true },
        take: 1,
      },
    },
  });

  if (!appt || appt.deletedAt) {
    throw new NotFoundError('Tracking link is invalid or expired');
  }

  const dayQueue = await prisma.appointment.findMany({
    where: {
      doctorId: appt.doctorId,
      appointmentDate: appt.appointmentDate,
      deletedAt: null,
      status: {
        in: [
          AppointmentStatus.WAITING,
          AppointmentStatus.VITALS_DONE,
          AppointmentStatus.IN_CONSULTATION,
        ],
      },
    },
    orderBy: [{ tokenNumber: 'asc' }, { scheduledAt: 'asc' }],
    select: { id: true, status: true, tokenDisplay: true },
  });

  const inConsultation = dayQueue.find((a) => a.status === AppointmentStatus.IN_CONSULTATION);
  const currentToken = inConsultation?.tokenDisplay ?? dayQueue[0]?.tokenDisplay ?? null;

  let patientsAhead = 0;
  if (
    appt.status === AppointmentStatus.WAITING ||
    appt.status === AppointmentStatus.VITALS_DONE
  ) {
    const idx = dayQueue.findIndex((q) => q.id === appt.id);
    patientsAhead = idx > 0 ? idx : 0;
  } else if (appt.status === AppointmentStatus.SCHEDULED) {
    patientsAhead = dayQueue.length;
  }

  const estimatedWaitMinutes = patientsAhead * (appt.slotDurationMins || 15);
  const prescription = appt.consultation?.prescription ?? null;
  const invoice = appt.invoices[0] ?? null;

  return {
    appointmentId: appt.id,
    publicTrackingToken: appt.publicTrackingToken,
    appointmentDate: appt.appointmentDate.toISOString().slice(0, 10),
    startTime: appt.startTime,
    endTime: appt.endTime,
    status: appt.status,
    tokenNumber: appt.tokenNumber,
    tokenDisplay: appt.tokenDisplay,
    currentToken,
    patientsAhead,
    estimatedWaitMinutes,
    clinic: appt.clinic,
    doctor: {
      id: appt.doctor.id,
      fullName: appt.doctor.user.fullName,
      specialization: appt.doctor.specialization,
      qualification: appt.doctor.qualification,
    },
    patient: {
      id: appt.patient.id,
      patientCode: appt.patient.patientCode,
      fullName: appt.patient.fullName,
    },
    downloads:
      appt.status === AppointmentStatus.COMPLETED
        ? {
            prescriptionId: prescription?.id ?? null,
            prescriptionNumber: prescription?.prescriptionNumber ?? null,
            invoiceId: invoice?.id ?? null,
            invoiceNumber: invoice?.invoiceNumber ?? null,
          }
        : null,
  };
}
