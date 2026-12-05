import crypto from 'crypto';
import { AuditAction, AuditEntityType, Role, StorageProvider } from '@prisma/client';
import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles, resolveClinicId } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { recordAuditLog } from '../../services/audit.service';
import { storageService } from '../../services/storage';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import {
  addAllergySchema,
  createPatientSchema,
  updatePatientSchema,
  uploadDocumentBodySchema,
} from './patients.schema';

export const patientsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024 },
});

patientsRouter.use(authenticate);

// List & search patients (name, phone, patientCode)
patientsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req, req.query.clinicId as string | undefined);
    const q = ((req.query.q as string) || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

    const where = {
      clinicId,
      deletedAt: null,
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q, mode: 'insensitive' as const } },
              { patientCode: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, patients] = await Promise.all([
      prisma.patient.count({ where }),
      prisma.patient.findMany({
        where,
        include: {
          allergies: { where: { isActive: true, deletedAt: null } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({
      success: true,
      data: patients,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  })
);

// Create patient with atomic sequential Patient ID (e.g., CLN-2026-0001)
patientsRouter.post(
  '/',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  validate({ body: createPatientSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const year = new Date().getFullYear();
    const { allergies, email, dateOfBirth, ...rest } = req.body;

    const patient = await prisma.$transaction(async (tx) => {
      const clinic = await tx.clinic.findUniqueOrThrow({
        where: { id: clinicId },
        select: { code: true },
      });

      const seq = await tx.patientSequence.upsert({
        where: { clinicId_year: { clinicId, year } },
        update: { lastNumber: { increment: 1 } },
        create: { clinicId, year, lastNumber: 1 },
      });

      const patientCode = `${clinic.code}-${year}-${String(seq.lastNumber).padStart(4, '0')}`;

      const created = await tx.patient.create({
        data: {
          ...rest,
          email: email || null,
          dateOfBirth: new Date(dateOfBirth),
          clinicId,
          patientCode,
          allergies: allergies?.length
            ? {
                create: allergies.map((a: any) => ({
                  allergenName: a.allergenName.trim(),
                  severity: a.severity,
                  reaction: a.reaction ?? null,
                  notes: a.notes ?? null,
                })),
              }
            : undefined,
        },
        include: {
          allergies: { where: { isActive: true, deletedAt: null } },
        },
      });

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.CREATE,
          entityType: AuditEntityType.PATIENT,
          entityId: created.id,
          patientId: created.id,
          metadata: { patientCode: created.patientCode },
          req,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: patient });
  })
);

// Get patient profile + allergies + medical history + documents (audited READ)
patientsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const patient = await prisma.patient.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
      include: {
        allergies: { where: { isActive: true, deletedAt: null }, orderBy: { createdAt: 'desc' } },
        documents: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          include: { uploadedBy: { select: { id: true, fullName: true } } },
        },
        vitalRecords: {
          where: { deletedAt: null },
          orderBy: { recordedAt: 'desc' },
          take: 10,
        },
        consultations: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: {
            doctor: { include: { user: { select: { fullName: true } } } },
            prescription: { include: { items: true } },
          },
        },
        appointments: {
          where: { deletedAt: null },
          orderBy: { scheduledAt: 'desc' },
          take: 10,
          include: { doctor: { include: { user: { select: { fullName: true } } } } },
        },
      },
    });

    if (!patient) {
      throw new NotFoundError('Patient not found');
    }

    await recordAuditLog({
      clinicId,
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: AuditAction.READ,
      entityType: AuditEntityType.PATIENT,
      entityId: patient.id,
      patientId: patient.id,
      req,
    });

    res.json({ success: true, data: patient });
  })
);

// Update patient demographics / chronic conditions
patientsRouter.patch(
  '/:id',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  validate({ body: updatePatientSchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const existing = await prisma.patient.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundError('Patient not found');
    }

    const { allergies: _allergies, dateOfBirth, email, ...rest } = req.body;
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.patient.update({
        where: { id: existing.id },
        data: {
          ...rest,
          ...(email !== undefined ? { email: email || null } : {}),
          ...(dateOfBirth ? { dateOfBirth: new Date(dateOfBirth) } : {}),
        },
        include: { allergies: { where: { isActive: true, deletedAt: null } } },
      });

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.UPDATE,
          entityType: AuditEntityType.PATIENT,
          entityId: saved.id,
          patientId: saved.id,
          metadata: { updatedFields: Object.keys(req.body) },
          req,
        },
        tx
      );

      return saved;
    });

    res.json({ success: true, data: updated });
  })
);

// Add drug allergy
patientsRouter.post(
  '/:id/allergies',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR, Role.NURSE),
  validate({ body: addAllergySchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const patient = await prisma.patient.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
    });
    if (!patient) throw new NotFoundError('Patient not found');

    const allergy = await prisma.patientAllergy.create({
      data: {
        patientId: patient.id,
        allergenName: req.body.allergenName.trim(),
        severity: req.body.severity,
        reaction: req.body.reaction ?? null,
        notes: req.body.notes ?? null,
      },
    });

    await recordAuditLog({
      clinicId,
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: AuditAction.UPDATE,
      entityType: AuditEntityType.PATIENT,
      entityId: patient.id,
      patientId: patient.id,
      metadata: { addedAllergy: allergy.allergenName, severity: allergy.severity },
      req,
    });

    res.status(201).json({ success: true, data: allergy });
  })
);

// Soft-delete / deactivate allergy
patientsRouter.delete(
  '/:id/allergies/:allergyId',
  requireRoles(Role.SUPER_ADMIN, Role.CLINIC_ADMIN, Role.DOCTOR),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const patient = await prisma.patient.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
    });
    if (!patient) throw new NotFoundError('Patient not found');

    await prisma.patientAllergy.updateMany({
      where: { id: String(req.params.allergyId), patientId: patient.id },
      data: { isActive: false, deletedAt: new Date() },
    });

    res.json({ success: true, data: { removed: true } });
  })
);

// Upload medical document (Lab report, ID proof, scan from Cordova camera, etc.)
patientsRouter.post(
  '/:id/documents',
  upload.single('file'),
  validate({ body: uploadDocumentBodySchema }),
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    if (!req.file) {
      throw new BadRequestError('File attachment is required');
    }

    const patient = await prisma.patient.findFirst({
      where: { id: String(req.params.id), clinicId, deletedAt: null },
    });
    if (!patient) throw new NotFoundError('Patient not found');

    const ext = path.extname(req.file.originalname) || '.bin';
    const key = `${clinicId}/patients/${patient.id}/${crypto.randomUUID()}${ext}`;
    const stored = await storageService.putObject({
      key,
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
    });

    const doc = await prisma.$transaction(async (tx) => {
      const created = await tx.medicalDocument.create({
        data: {
          clinicId,
          patientId: patient.id,
          uploadedById: req.user!.userId,
          title: req.body.title,
          category: req.body.category,
          originalName: req.file!.originalname,
          mimeType: req.file!.mimetype,
          fileSizeBytes: stored.sizeBytes,
          storageProvider: stored.provider as StorageProvider,
          storageKey: stored.key,
          checksum: stored.checksum,
        },
      });

      await recordAuditLog(
        {
          clinicId,
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: AuditAction.CREATE,
          entityType: AuditEntityType.MEDICAL_DOCUMENT,
          entityId: created.id,
          patientId: patient.id,
          metadata: { title: created.title, category: created.category },
          req,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { ...doc, url: stored.url ?? null } });
  })
);

// Download medical document (cloud signed/public URL redirect when S3, or local stream)
patientsRouter.get(
  '/:id/documents/:docId/download',
  asyncHandler(async (req, res) => {
    const clinicId = resolveClinicId(req);
    const doc = await prisma.medicalDocument.findFirst({
      where: {
        id: String(req.params.docId),
        patientId: String(req.params.id),
        clinicId,
        deletedAt: null,
      },
    });
    if (!doc) throw new NotFoundError('Document not found');

    await recordAuditLog({
      clinicId,
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: AuditAction.READ,
      entityType: AuditEntityType.MEDICAL_DOCUMENT,
      entityId: doc.id,
      patientId: doc.patientId,
      req,
    });

    if (doc.storageProvider === StorageProvider.S3 && storageService.isCloud) {
      const signedUrl = await storageService.getSignedDownloadUrl(
        doc.storageKey,
        undefined,
        doc.originalName
      );
      if (signedUrl) {
        if (req.query.mode === 'url') {
          res.json({ success: true, data: { url: signedUrl, filename: doc.originalName } });
          return;
        }
        res.redirect(302, signedUrl);
        return;
      }
    }

    const stream = await storageService.getObjectStream(doc.storageKey);

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.originalName)}"`);
    stream.pipe(res);
  })
);
