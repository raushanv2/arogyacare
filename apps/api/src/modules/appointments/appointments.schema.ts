import { AppointmentStatus, AppointmentType } from '@prisma/client';
import { z } from 'zod';

export const createAppointmentSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm format'),
  type: z.nativeEnum(AppointmentType).default(AppointmentType.BOOKED),
  chiefComplaint: z.string().max(500).optional(),
  checkInImmediately: z.boolean().default(false),
});

export const transitionStatusSchema = z.object({
  status: z.nativeEnum(AppointmentStatus),
  cancellationReason: z.string().max(255).optional(),
});
