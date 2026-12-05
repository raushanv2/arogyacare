import { DevicePlatform } from '@prisma/client';
import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const registerDeviceTokenSchema = z.object({
  platform: z.nativeEnum(DevicePlatform),
  token: z.string().min(10).max(512),
});
