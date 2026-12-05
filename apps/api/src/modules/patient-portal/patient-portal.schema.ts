import { Gender, RelationToPrimary } from '@prisma/client';
import { z } from 'zod';

export const publicBookSchema = z.object({
  clinicId: z.string().uuid().optional(),
  doctorId: z.string().uuid(),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm format'),
  phone: z.string().min(7).max(32),
  fullName: z.string().min(2).max(150),
  gender: z.nativeEnum(Gender),
  dateOfBirth: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid dateOfBirth')
    .optional(),
  ageYears: z.coerce.number().int().min(0).max(120).optional(),
  chiefComplaint: z.string().max(500).optional(),
  patientId: z.string().uuid().optional(),
});

export const requestOtpSchema = z.object({
  phone: z.string().min(7).max(32),
});

export const verifyOtpSchema = z.object({
  phone: z.string().min(7).max(32),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const addFamilyMemberSchema = z.object({
  clinicId: z.string().uuid().optional(),
  fullName: z.string().min(2).max(150),
  dateOfBirth: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid dateOfBirth'),
  gender: z.nativeEnum(Gender),
  relationToPrimary: z.nativeEnum(RelationToPrimary).default(RelationToPrimary.OTHER),
  chronicConditions: z.array(z.string().min(1)).default([]),
});
