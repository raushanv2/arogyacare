import { AuditAction, AuditEntityType, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { recordAuditLog } from '../../services/audit.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import {
  createMedicineSchema,
  createServiceSchema,
  createUserSchema,
  upsertDoctorScheduleSchema,
} from './admin.schema';

export const adminRouter = Router();

adminRouter.use(authenticate);

// List clinic staff & doctors
adminRouter.get(
  '/users',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const roleFilter = req.query.role as Role | undefined;

    const users = await prisma.user.findMany({
      where: {
        clinicId,
        deletedAt: null,
        ...(roleFilter ? { role: roleFilter } : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        doctorProfile: {
          include: { schedules: { where: { isActive: true }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] } },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    res.json({ success: true, data: users });
  })
);

// Create clinic user (and doctor profile if role === DOCTOR)
adminRouter.post(
  '/users',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN),
  validate({ body: createUserSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const { email, password, fullName, phone, role, doctorProfile } = req.body;

    if (role === Role.SUPER_ADMIN && req.user!.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenError('Only SUPER_ADMIN can create another SUPER_ADMIN');
    }
    if (role === Role.DOCTOR && !doctorProfile) {
      throw new BadRequestError('doctorProfile is required when creating a DOCTOR user');
    }

    const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          clinicId: role === Role.SUPER_ADMIN ? null : clinicId,
          email: email.toLowerCase().trim(),
          passwordHash,
          fullName,
          phone,
          role,
        },
      });

      if (role === Role.DOCTOR && doctorProfile) {
        await tx.doctorProfile.create({
          data: {
            userId: user.id,
            clinicId,
            specialization: doctorProfile.specialization,
            qualification: doctorProfile.qualification,
            registrationNumber: doctorProfile.registrationNumber,
            consultationFee: doctorProfile.consultationFee,
            followUpFee: doctorProfile.followUpFee,
            slotDurationMins: doctorProfile.slotDurationMins,
          },
        });
      }

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.CREATE,
          entityType: AuditEntityType.USER,
          entityId: user.id,
          metadata: { role, email: user.email },
          req,
        },
        tx
      );

      return user;
    });

    res.status(201).json({
      success: true,
      data: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        role: created.role,
      },
    });
  })
);

// List doctors with schedules for appointment booking
adminRouter.get(
  '/doctors',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const doctors = await prisma.doctorProfile.findMany({
      where: { clinicId, deletedAt: null },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
        schedules: { where: { isActive: true }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] },
      },
      orderBy: { user: { fullName: 'asc' } },
    });

    res.json({ success: true, data: doctors });
  })
);

// Replace a doctor's weekly duty schedule
adminRouter.put(
  '/doctors/:doctorId/schedules',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR),
  validate({ body: upsertDoctorScheduleSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const doctorId = String(req.params.doctorId);

    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, clinicId, deletedAt: null },
    });
    if (!doctor) {
      throw new NotFoundError('Doctor profile not found');
    }
    if (req.user!.role === Role.DOCTOR && req.user!.doctorProfileId !== doctor.id) {
      throw new ForbiddenError('Doctors can only update their own schedule');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.doctorSchedule.deleteMany({ where: { doctorId } });
      await tx.doctorSchedule.createMany({
        data: req.body.schedules.map((s: any) => ({
          doctorId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          slotDurationMins: s.slotDurationMins ?? doctor.slotDurationMins,
          maxPatients: s.maxPatients ?? null,
          isActive: s.isActive,
        })),
      });
      return tx.doctorSchedule.findMany({
        where: { doctorId },
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      });
    });

    res.json({ success: true, data: updated });
  })
);

// Medicine catalog search & creation
adminRouter.get(
  '/medicines',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const q = ((req.query.q as string) || '').trim();

    const medicines = await prisma.medicineCatalog.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        OR: [{ clinicId: null }, { clinicId }],
        ...(q
          ? {
              AND: [
                {
                  OR: [
                    { brandName: { contains: q, mode: 'insensitive' } },
                    { genericName: { contains: q, mode: 'insensitive' } },
                  ],
                },
              ],
            }
          : {}),
      },
      take: 50,
      orderBy: { brandName: 'asc' },
    });

    res.json({ success: true, data: medicines });
  })
);

adminRouter.post(
  '/medicines',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR),
  validate({ body: createMedicineSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const med = await prisma.medicineCatalog.create({
      data: {
        ...req.body,
        clinicId,
      },
    });
    res.status(201).json({ success: true, data: med });
  })
);

// Service catalog (procedures / lab / consultation charges)
adminRouter.get(
  '/services',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const services = await prisma.serviceCatalog.findMany({
      where: { clinicId, deletedAt: null, isActive: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    res.json({ success: true, data: services });
  })
);

adminRouter.post(
  '/services',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN),
  validate({ body: createServiceSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const svc = await prisma.serviceCatalog.create({
      data: {
        ...req.body,
        clinicId,
      },
    });
    res.status(201).json({ success: true, data: svc });
  })
);

// Immutable Audit Log viewer (Admin only)
adminRouter.get(
  '/audit-logs',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const entityType = req.query.entityType as AuditEntityType | undefined;
    const patientId = req.query.patientId as string | undefined;

    const where = {
      clinicId,
      ...(entityType ? { entityType } : {}),
      ...(patientId ? { patientId } : {}),
    };

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: {
          actor: { select: { id: true, fullName: true, email: true, role: true } },
          patient: { select: { id: true, patientCode: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({
      success: true,
      data: logs,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  })
);
