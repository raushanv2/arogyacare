import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { corsOriginCallback } from './config/cors';
import { env } from './config/env';
import { httpLogger } from './config/logger';
import { prisma } from './config/prisma';
import { swaggerSpec } from './config/swagger';
import { errorHandler } from './middleware/errorHandler';
import { globalRateLimiter } from './middleware/rateLimiter';
import { adminRouter } from './modules/admin/admin.routes';
import { appointmentsRouter } from './modules/appointments/appointments.routes';
import { authRouter } from './modules/auth/auth.routes';
import { billingRouter } from './modules/billing/billing.routes';
import {
  consultationRouter,
  medicinesSearchRouter,
  prescriptionsActionRouter,
} from './modules/consultation/consultation.routes';
import { emrRouter } from './modules/emr/emr.routes';
import {
  patientAuthRouter,
  patientPortalRouter,
  publicPortalRouter,
} from './modules/patient-portal/patient-portal.routes';
import { patientsRouter } from './modules/patients/patients.routes';
import { whatsappWebhookRouter } from './modules/whatsapp/whatsapp.webhook.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: corsOriginCallback,
      credentials: true,
    })
  );
  app.use(compression());
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        // Capture raw payload buffer for Meta X-Hub-Signature-256 HMAC verification
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(httpLogger);
  app.use(globalRateLimiter);

  const healthCheckHandler = async (_req: express.Request, res: express.Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: 'ok',
        db: 'connected',
        storage: env.STORAGE_PROVIDER,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'error',
        db: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  };

  app.get('/health', healthCheckHandler);
  app.get('/api/health', healthCheckHandler);

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  const api = express.Router();
  api.use('/auth', authRouter);
  api.use('/admin', adminRouter);
  api.use('/patients', patientsRouter);
  api.use('/appointments', appointmentsRouter);
  api.use('/emr', emrRouter);
  api.use('/medicines', medicinesSearchRouter);
  api.use('/consultations', consultationRouter);
  api.use('/prescriptions', prescriptionsActionRouter);
  api.use('/billing', billingRouter);
  api.use('/public', publicPortalRouter);
  api.use('/patient-auth', patientAuthRouter);
  api.use('/patient', patientPortalRouter);

  app.use(env.API_PREFIX, api);

  // Unified consultation/prescription, EMR, billing, patient portal, and webhook routes mounted at /api/*
  app.use('/api/emr', emrRouter);
  app.use('/api/billing', billingRouter);
  app.use('/api/medicines', medicinesSearchRouter);
  app.use('/api/consultations', consultationRouter);
  app.use('/api/prescriptions', prescriptionsActionRouter);
  app.use('/api/public', publicPortalRouter);
  app.use('/api/patient-auth', patientAuthRouter);
  app.use('/api/patient', patientPortalRouter);
  app.use('/api/webhooks/whatsapp', whatsappWebhookRouter);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: 'Endpoint not found' },
    });
  });

  app.use(errorHandler);

  return app;
}
