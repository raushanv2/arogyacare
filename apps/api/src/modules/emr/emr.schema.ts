import { DosageForm, FoodInstruction } from '@prisma/client';
import { z } from 'zod';

export const upsertVitalsSchema = z.object({
  appointmentId: z.string().uuid(),
  systolicBp: z.number().int().min(40).max(300).optional(),
  diastolicBp: z.number().int().min(20).max(200).optional(),
  pulseBpm: z.number().int().min(20).max(250).optional(),
  temperatureF: z.number().min(85).max(115).optional(),
  spo2Percent: z.number().int().min(50).max(100).optional(),
  heightCm: z.number().min(30).max(260).optional(),
  weightKg: z.number().min(0.5).max(400).optional(),
  respiratoryRate: z.number().int().min(5).max(80).optional(),
  bloodGlucoseMgDl: z.number().int().min(10).max(1000).optional(),
  notes: z.string().max(1000).optional(),
});

export const prescriptionItemInputSchema = z.object({
  medicineId: z.string().uuid().optional().nullable(),
  drugName: z.string().min(1).max(180),
  genericName: z.string().max(180).optional().nullable(),
  strength: z.string().min(1).max(64),
  dosageForm: z.nativeEnum(DosageForm).default(DosageForm.TABLET),
  frequency: z.string().min(1).max(32), // e.g., 1-0-1
  durationDays: z.number().int().min(1).max(365),
  quantity: z.number().int().positive().optional().nullable(),
  foodInstruction: z.nativeEnum(FoodInstruction).default(FoodInstruction.AFTER_FOOD),
  instructions: z.string().max(300).optional().nullable(),
});

export const saveConsultationSchema = z.object({
  appointmentId: z.string().uuid(),
  chiefComplaints: z.string().min(2).max(2000),
  historyOfPresentIllness: z.string().max(3000).optional().nullable(),
  examinationNotes: z.string().max(3000).optional().nullable(),
  diagnosisTags: z.array(z.string().min(1)).default([]),
  clinicalSummary: z.string().max(3000).optional().nullable(),
  advice: z.string().max(2000).optional().nullable(),
  followUpDate: z.string().optional().nullable(),
  followUpNotes: z.string().max(500).optional().nullable(),
  finalize: z.boolean().default(false),
  sendToWhatsapp: z.boolean().default(false),
  prescription: z
    .object({
      items: z.array(prescriptionItemInputSchema).default([]),
      notes: z.string().max(1000).optional().nullable(),
      allergyOverrideAck: z.boolean().default(false),
      allergyOverrideReason: z.string().max(500).optional().nullable(),
    })
    .optional(),
});

export const checkAllergiesSchema = z.object({
  items: z.array(
    z.object({
      medicineId: z.string().uuid().optional().nullable(),
      drugName: z.string().min(1),
      genericName: z.string().optional().nullable(),
    })
  ),
});
