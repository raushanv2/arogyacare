import { Server as HttpServer } from 'http';
import { AppointmentStatus } from '@prisma/client';
import {
  AppointmentStatus as SharedAppointmentStatus,
  PatientQueueUpdateEvent,
  PrescriptionDeliveryUpdateEvent,
  QueueUpdateEvent,
} from '@clinic/shared-types';
import jwt from 'jsonwebtoken';
import { Server, Socket } from 'socket.io';
import { corsOriginCallback } from '../config/cors';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { AuthUser } from '../middleware/auth';
import { PatientJwtPayload } from '../middleware/patientAuth';

let io: Server | null = null;

export function initSocketServer(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: corsOriginCallback,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.use(async (socket: Socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      socket.handshake.headers.authorization?.replace('Bearer ', '');
    const trackingToken = socket.handshake.auth?.trackingToken as string | undefined;

    if (token) {
      try {
        const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthUser | PatientJwtPayload;
        socket.data.user = decoded;
        return next();
      } catch {
        return next(new Error('Unauthorized: invalid socket token'));
      }
    }

    if (trackingToken) {
      const appt = await prisma.appointment.findUnique({
        where: { publicTrackingToken: trackingToken },
        select: { id: true, doctorId: true, appointmentDate: true, deletedAt: true },
      });
      if (!appt || appt.deletedAt) {
        return next(new Error('Invalid tracking token'));
      }
      socket.data.trackingAppointment = appt;
      return next();
    }

    return next(new Error('Unauthorized: missing socket credentials'));
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as (AuthUser | PatientJwtPayload | undefined);
    const trackingAppt = socket.data.trackingAppointment as
      | { id: string; doctorId: string; appointmentDate: Date }
      | undefined;

    if (user) {
      if ('phone' in user && user.role === 'PATIENT') {
        socket.join(`patient-phone:${user.phone}`);
      } else {
        const staff = user as AuthUser;
        if (staff.clinicId) {
          socket.join(`clinic:${staff.clinicId}`);
        }
        if (staff.doctorProfileId) {
          socket.join(`doctor:${staff.doctorProfileId}`);
        }
      }
      logger.debug({ role: user.role }, 'Authenticated socket client connected');
    }

    if (trackingAppt) {
      const dateStr = trackingAppt.appointmentDate.toISOString().slice(0, 10);
      socket.join(`appointment:${trackingAppt.id}`);
      socket.join(`doctor-queue:${trackingAppt.doctorId}:${dateStr}`);
      logger.debug({ appointmentId: trackingAppt.id }, 'Public tracker socket connected');
    }

    socket.on('join:clinic', (clinicId: string) => {
      if (user && !('phone' in user) && (user.role === 'SUPER_ADMIN' || user.clinicId === clinicId)) {
        socket.join(`clinic:${clinicId}`);
      }
    });

    socket.on('subscribe:tracking', async (tokenToWatch: string) => {
      if (!tokenToWatch) return;
      const appt = await prisma.appointment.findUnique({
        where: { publicTrackingToken: tokenToWatch },
        select: { id: true, doctorId: true, appointmentDate: true, deletedAt: true },
      });
      if (appt && !appt.deletedAt) {
        const dateStr = appt.appointmentDate.toISOString().slice(0, 10);
        socket.join(`appointment:${appt.id}`);
        socket.join(`doctor-queue:${appt.doctorId}:${dateStr}`);
      }
    });

    socket.on('subscribe:doctor-queue', (payload: { doctorId: string; date: string }) => {
      if (payload?.doctorId && payload?.date) {
        socket.join(`doctor-queue:${payload.doctorId}:${payload.date}`);
      }
    });

    socket.on('disconnect', () => {
      logger.debug('Socket client disconnected');
    });
  });

  return io;
}

export function emitQueueUpdate(event: QueueUpdateEvent): void {
  if (!io) return;
  io.to(`clinic:${event.clinicId}`).emit('queue:updated', event);
  if (event.doctorId) {
    io.to(`doctor:${event.doctorId}`).emit('queue:updated', event);
  }
}

export function emitPrescriptionDeliveryUpdate(event: PrescriptionDeliveryUpdateEvent): void {
  if (!io) return;
  io.to(`clinic:${event.clinicId}`).emit('prescription:delivery-updated', event);
  io.to(`appointment:${event.appointmentId}`).emit('prescription:delivery-updated', event);
}

/**
 * Computes live queue position, current active token, and estimated wait minutes
 * for a doctor's daily queue and broadcasts updates to subscribed patient & tracker rooms.
 */
export async function broadcastDoctorQueueState(
  doctorId: string,
  appointmentDate: Date
): Promise<void> {
  if (!io) return;

  const dateStr = appointmentDate.toISOString().slice(0, 10);
  const dayAppointments = await prisma.appointment.findMany({
    where: {
      doctorId,
      appointmentDate,
      deletedAt: null,
      status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
    },
    orderBy: [{ tokenNumber: 'asc' }, { scheduledAt: 'asc' }],
    select: {
      id: true,
      doctorId: true,
      status: true,
      tokenNumber: true,
      tokenDisplay: true,
      slotDurationMins: true,
      patient: { select: { phone: true } },
    },
  });

  const activeQueue = dayAppointments.filter(
    (a) =>
      a.status === AppointmentStatus.WAITING ||
      a.status === AppointmentStatus.VITALS_DONE ||
      a.status === AppointmentStatus.IN_CONSULTATION
  );

  const inConsultation = activeQueue.find((a) => a.status === AppointmentStatus.IN_CONSULTATION);
  const currentToken = inConsultation?.tokenDisplay ?? activeQueue[0]?.tokenDisplay ?? null;
  const nowIso = new Date().toISOString();

  for (const appt of dayAppointments) {
    let patientsAhead = 0;
    if (
      appt.status === AppointmentStatus.WAITING ||
      appt.status === AppointmentStatus.VITALS_DONE
    ) {
      const idx = activeQueue.findIndex((q) => q.id === appt.id);
      patientsAhead = idx > 0 ? idx : 0;
    } else if (appt.status === AppointmentStatus.SCHEDULED) {
      patientsAhead = activeQueue.length;
    }

    const estimatedWaitMinutes = patientsAhead * (appt.slotDurationMins || 15);
    const payload: PatientQueueUpdateEvent = {
      appointmentId: appt.id,
      doctorId,
      appointmentDate: dateStr,
      status: appt.status as unknown as SharedAppointmentStatus,
      tokenDisplay: appt.tokenDisplay,
      currentToken,
      patientsAhead,
      estimatedWaitMinutes,
      updatedAt: nowIso,
    };

    io.to(`appointment:${appt.id}`).emit('patient-queue:updated', payload);
    io.to(`patient-phone:${appt.patient.phone}`).emit('patient-queue:updated', payload);
  }

  io.to(`doctor-queue:${doctorId}:${dateStr}`).emit('doctor-queue:updated', {
    doctorId,
    appointmentDate: dateStr,
    currentToken,
    waitingCount: activeQueue.length,
    updatedAt: nowIso,
  });
}
