import { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';

export interface NotificationDispatchRequest {
  clinicId?: string | null;
  patientId?: string | null;
  appointmentId?: string | null;
  toPhone: string;
  channel: NotificationChannel;
  templateType: string;
  message: string;
  payload?: Record<string, unknown>;
}

export interface NotificationProvider {
  send(req: NotificationDispatchRequest): Promise<{ ok: boolean; errorMessage?: string }>;
}

class ConsoleNotificationProvider implements NotificationProvider {
  async send(req: NotificationDispatchRequest): Promise<{ ok: boolean; errorMessage?: string }> {
    logger.info(
      {
        channel: req.channel,
        toPhone: req.toPhone,
        templateType: req.templateType,
        message: req.message,
        payload: req.payload,
      },
      '[DEV NOTIFICATION] Dispatched patient notification'
    );
    return { ok: true };
  }
}

class WebhookNotificationProvider implements NotificationProvider {
  async send(req: NotificationDispatchRequest): Promise<{ ok: boolean; errorMessage?: string }> {
    if (!env.NOTIFICATION_WEBHOOK_URL) {
      return { ok: false, errorMessage: 'NOTIFICATION_WEBHOOK_URL is not configured' };
    }

    try {
      const response = await fetch(env.NOTIFICATION_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.NOTIFICATION_WEBHOOK_SECRET
            ? { Authorization: `Bearer ${env.NOTIFICATION_WEBHOOK_SECRET}` }
            : {}),
        },
        body: JSON.stringify({
          to: req.toPhone,
          channel: req.channel,
          templateType: req.templateType,
          message: req.message,
          payload: req.payload ?? {},
        }),
      });

      if (!response.ok) {
        return { ok: false, errorMessage: `Webhook returned HTTP ${response.status}` };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        errorMessage: err instanceof Error ? err.message : 'Webhook request failed',
      };
    }
  }
}

class NotificationService {
  private readonly provider: NotificationProvider;

  constructor() {
    this.provider =
      env.NOTIFICATION_PROVIDER === 'webhook'
        ? new WebhookNotificationProvider()
        : new ConsoleNotificationProvider();
  }

  async dispatch(req: NotificationDispatchRequest): Promise<void> {
    const result = await this.provider.send(req);

    if (req.patientId) {
      try {
        await prisma.notificationLog.create({
          data: {
            clinicId: req.clinicId ?? null,
            patientId: req.patientId,
            appointmentId: req.appointmentId ?? null,
            channel: req.channel,
            templateType: req.templateType,
            status: result.ok ? NotificationStatus.SENT : NotificationStatus.FAILED,
            payload: (req.payload ?? { message: req.message }) as Prisma.InputJsonValue,
            errorMessage: result.errorMessage ?? null,
            sentAt: result.ok ? new Date() : null,
          },
        });
      } catch (err) {
        logger.error({ err, req }, 'Failed to persist NotificationLog');
      }
    }
  }

  async sendOtp(phone: string, otp: string): Promise<void> {
    await this.dispatch({
      toPhone: phone,
      channel: NotificationChannel.SMS,
      templateType: 'PATIENT_LOGIN_OTP',
      message: `Your ArogyaCare Clinic verification OTP is ${otp}. Valid for 10 minutes.`,
      payload: env.NODE_ENV === 'development' ? { otp } : {},
    });
  }

  async sendAppointmentConfirmation(params: {
    clinicId: string;
    patientId: string;
    appointmentId: string;
    toPhone: string;
    patientName: string;
    doctorName: string;
    date: string;
    time: string;
    trackingToken: string;
    tokenDisplay?: string | null;
  }): Promise<void> {
    await this.dispatch({
      clinicId: params.clinicId,
      patientId: params.patientId,
      appointmentId: params.appointmentId,
      toPhone: params.toPhone,
      channel: NotificationChannel.WHATSAPP,
      templateType: 'APPOINTMENT_CONFIRMATION',
      message: `Hello ${params.patientName}, your appointment with ${params.doctorName} on ${params.date} at ${params.time} is confirmed.${params.tokenDisplay ? ` Token: ${params.tokenDisplay}.` : ''} Track live queue: /#/portal/track/${params.trackingToken}`,
      payload: {
        trackingToken: params.trackingToken,
        tokenDisplay: params.tokenDisplay ?? null,
        date: params.date,
        time: params.time,
      },
    });
  }
}

export const notificationService = new NotificationService();
