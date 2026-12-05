import { DosageForm, FoodInstruction, Role, ServiceCategory } from '@prisma/client';
import { z } from 'zod';

export const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2).max(150),
  phone: z.string().max(32).optional(),
  role: z.nativeEnum(Role),
  doctorProfile: z
    .object({
      specialization: z.string().min(2).max(120),
      qualification: z.string().min(2).max(180),
      registrationNumber: z.string().min(2).max(64),
      consultationFee: z.number().nonnegative(),
      followUpFee: z.number().nonnegative().default(0),
      slotDurationMins: z.number().refine((v) => [10, 15, 20, 30].includes(v), {
        message: 'slotDurationMins must be 10, 15, 20, or 30',
      }),
    })
    .optional(),
});

export const upsertDoctorScheduleSchema = z.object({
  schedules: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
        slotDurationMins: z
          .number()
          .refine((v) => [10, 15, 20, 30].includes(v))
          .optional(),
        maxPatients: z.number().int().positive().optional(),
        isActive: z.boolean().default(true),
      })
    )
    .min(1),
});

export const createMedicineSchema = z.object({
  brandName: z.string().min(2).max(180),
  genericName: z.string().min(2).max(180),
  composition: z.array(z.string()).default([]),
  drugClass: z.string().max(120).optional(),
  dosageForm: z.nativeEnum(DosageForm).default(DosageForm.TABLET),
  strength: z.string().min(1).max(64),
  defaultFrequency: z.string().max(32).optional(),
  defaultDurationDays: z.number().int().positive().optional(),
  defaultFoodInstruction: z.nativeEnum(FoodInstruction).default(FoodInstruction.AFTER_FOOD),
});

export const createServiceSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(180),
  category: z.nativeEnum(ServiceCategory).default(ServiceCategory.PROCEDURE),
  defaultPrice: z.number().nonnegative(),
  hsnSacCode: z.string().max(16).optional(),
  gstRatePercent: z.number().min(0).max(28).default(0),
});
