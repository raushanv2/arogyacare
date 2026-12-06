import crypto from 'crypto';
import { NotificationStatus, WhatsappDeliveryStatus } from '@prisma/client';
import { WhatsappDeliveryStatus as SharedDeliveryStatus } from '@clinic/shared-types';
import { Request, Response, Router } from 'express';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { prisma } from '../../config/prisma';
import { emitPrescriptionDeliveryUpdate } from '../../sockets/queue.socket';
import { asyncHandler } from '../../utils/asyncHandler';
import { normalizePhone } from '../../utils/phone';

export const whatsappWebhookRouter = Router();

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

function verifyMetaSignature(req: RawBodyRequest): boolean {
  if (!env.WHATSAPP_APP_SECRET) {
    return true;
  }

  const signature = req.get('x-hub-signature-256');
  if (!signature || !signature.startsWith('sha256=') || !req.rawBody) {
    return false;
  }

  const expected = `sha256=${crypto
    .createHmac('sha256', env.WHATSAPP_APP_SECRET)
    .update(req.rawBody)
    .digest('hex')}`;

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * GET /api/webhooks/whatsapp — Meta Webhook Verification Challenge
 */
whatsappWebhookRouter.get('/', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN && token === env.WHATSAPP_VERIFY_TOKEN) {
    res.status(200).send(String(challenge || ''));
    return;
  }

  res.sendStatus(403);
});

/**
 * POST /api/webhooks/whatsapp — Meta Delivery Receipts (`statuses`) & Inbound (`messages`)
 */
whatsappWebhookRouter.post(
  '/',
  asyncHandler(async (req: RawBodyRequest, res: Response) => {
    if (!verifyMetaSignature(req)) {
      logger.warn('Rejected WhatsApp webhook with invalid X-Hub-Signature-256');
      res.sendStatus(401);
      return;
    }

    const body = req.body as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            statuses?: Array<{
              id: string;
              status: 'sent' | 'delivered' | 'read' | 'failed';
              timestamp?: string;
              errors?: Array<{ code?: number; title?: string; message?: string }>;
            }>;
            messages?: Array<{
              from: string;
              timestamp?: string;
            }>;
          };
        }>;
      }>;
    };

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        if (!value) continue;

        // 1. Process delivery status updates
        for (const st of value.statuses || []) {
          const eventTime = st.timestamp
            ? new Date(Number(st.timestamp) * 1000)
            : new Date();

          const mappedStatus: WhatsappDeliveryStatus | null =
            st.status === 'sent'
              ? WhatsappDeliveryStatus.SENT
              : st.status === 'delivered'
                ? WhatsappDeliveryStatus.DELIVERED
                : st.status === 'read'
                  ? WhatsappDeliveryStatus.READ
                  : st.status === 'failed'
                    ? WhatsappDeliveryStatus.FAILED
                    : null;

          if (!mappedStatus) continue;

          const errInfo = st.errors?.[0];
          const errorMsg = errInfo
            ? `Meta #${errInfo.code || ''}: ${errInfo.message || errInfo.title || 'Delivery failed'}`
            : null;

          const rx = await prisma.prescription.findFirst({
            where: { whatsappMessageId: st.id, deletedAt: null },
            include: { consultation: { select: { appointmentId: true } } },
          });

          if (rx) {
            const updatedRx = await prisma.prescription.update({
              where: { id: rx.id },
              data: {
                deliveryStatus: mappedStatus,
                ...(mappedStatus === WhatsappDeliveryStatus.SENT ? { sentAt: eventTime } : {}),
                ...(mappedStatus === WhatsappDeliveryStatus.DELIVERED ? { deliveredAt: eventTime } : {}),
                ...(mappedStatus === WhatsappDeliveryStatus.READ
                  ? { deliveredAt: rx.deliveredAt ?? eventTime, readAt: eventTime }
                  : {}),
                ...(mappedStatus === WhatsappDeliveryStatus.FAILED ? { deliveryError: errorMsg } : {}),
              },
            });

            emitPrescriptionDeliveryUpdate({
              clinicId: updatedRx.clinicId,
              prescriptionId: updatedRx.id,
              appointmentId: rx.consultation.appointmentId,
              patientId: updatedRx.patientId,
              deliveryStatus: updatedRx.deliveryStatus as unknown as SharedDeliveryStatus,
              deliveryError: updatedRx.deliveryError,
              whatsappMessageId: updatedRx.whatsappMessageId,
              sentAt: updatedRx.sentAt?.toISOString() ?? null,
              deliveredAt: updatedRx.deliveredAt?.toISOString() ?? null,
              readAt: updatedRx.readAt?.toISOString() ?? null,
              updatedAt: new Date().toISOString(),
            });
          }

          await prisma.notificationLog.updateMany({
            where: { externalMessageId: st.id },
            data: {
              ...(mappedStatus === WhatsappDeliveryStatus.SENT
                ? { status: NotificationStatus.SENT, sentAt: eventTime }
                : {}),
              ...(mappedStatus === WhatsappDeliveryStatus.DELIVERED
                ? { status: NotificationStatus.SENT, deliveredAt: eventTime }
                : {}),
              ...(mappedStatus === WhatsappDeliveryStatus.READ
                ? { status: NotificationStatus.SENT, readAt: eventTime }
                : {}),
              ...(mappedStatus === WhatsappDeliveryStatus.FAILED
                ? { status: NotificationStatus.FAILED, errorMessage: errorMsg }
                : {}),
            },
          });
        }

        // 2. Process inbound customer messages (opens 24-hour Customer Service Window)
        for (const msg of value.messages || []) {
          if (!msg.from) continue;
          const normalized = normalizePhone(msg.from);
          const last10 = msg.from.replace(/\D/g, '').slice(-10);
          const inboundTime = msg.timestamp
            ? new Date(Number(msg.timestamp) * 1000)
            : new Date();

          await prisma.patient.updateMany({
            where: {
              deletedAt: null,
              OR: [
                { phone: normalized },
                { phone: msg.from },
                ...(last10.length === 10 ? [{ phone: { endsWith: last10 } }] : []),
              ],
            },
            data: { lastWhatsappInboundAt: inboundTime },
          });
        }
      }
    }

    res.sendStatus(200);
  })
);
