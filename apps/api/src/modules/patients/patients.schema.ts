import { AllergySeverity, BloodGroup, DocumentCategory, Gender } from '@prisma/client';
import { z } from 'zod';

const allergyInputSchema = z.object({
  allergenName: z.string().min(2).max(150),
  severity: z.nativeEnum(AllergySeverity).default(AllergySeverity.MODERATE),
  reaction: z.string().max(255).optional(),
  notes: z.string().max(1000).optional(),
});

export const createPatientSchema = z.object({
  fullName: z.string().min(2).max(150),
  dateOfBirth: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid dateOfBirth'),
  gender: z.nativeEnum(Gender),
  phone: z.string().min(7).max(32),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().max(500).optional(),
  bloodGroup: z.nativeEnum(BloodGroup).default(BloodGroup.UNKNOWN),
  chronicConditions: z.array(z.string().min(1)).default([]),
  allergies: z.array(allergyInputSchema).default([]),
  emergencyContactName: z.string().max(150).optional(),
  emergencyContactPhone: z.string().max(32).optional(),
  emergencyContactRelation: z.string().max(64).optional(),
  notes: z.string().max(2000).optional(),
});

export const updatePatientSchema = createPatientSchema.partial();

export const addAllergySchema = allergyInputSchema;

export const uploadDocumentBodySchema = z.object({
  title: z.string().min(2).max(200),
  category: z.nativeEnum(DocumentCategory).default(DocumentCategory.LAB_REPORT),
});
