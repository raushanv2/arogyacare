import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { normalizeMetaWhatsappPhone } from '../../utils/phone';

const META_MEDIA_TTL_MS = 25 * 24 * 60 * 60 * 1000; // Re-upload if older than 25 days (Meta expires media at 30d)
const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export class WhatsAppApiError extends Error {
  public readonly metaCode?: number;

  constructor(message: string, metaCode?: number) {
    super(message);
    this.metaCode = metaCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface SendPrescriptionWhatsappParams {
  toPhone: string;
  pdfBuffer: Buffer;
  filename: string;
  patientName: string;
  doctorName: string;
  clinicName: string;
  followUpDate?: Date | null;
  lastWhatsappInboundAt?: Date | null;
  existingMediaId?: string | null;
  existingMediaUploadedAt?: Date | null;
}

export interface SendPrescriptionWhatsappResult {
  whatsappMediaId: string;
  whatsappMediaUploadedAt: Date;
  whatsappMessageId: string;
  mode: 'template' | 'session_document';
}

export class WhatsAppCloudService {
  private get baseUrl(): string {
    return `https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}`;
  }

  public isConfigured(): boolean {
    return Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
  }

  public isWithin24HourWindow(lastInboundAt?: Date | null): boolean {
    if (!lastInboundAt) return false;
    return Date.now() - lastInboundAt.getTime() < CUSTOMER_SERVICE_WINDOW_MS;
  }

  public isMediaReusable(mediaId?: string | null, uploadedAt?: Date | null): boolean {
    if (!mediaId || !uploadedAt) return false;
    return Date.now() - uploadedAt.getTime() < META_MEDIA_TTL_MS;
  }

  /**
   * Maps template body variables safely so blank parameters are never sent to Meta Graph API.
   */
  public buildTemplateBodyParameters(params: {
    patientName: string;
    doctorName: string;
    clinicName: string;
    followUpDate?: Date | null;
  }): Array<{ type: 'text'; text: string }> {
    const followUpText = params.followUpDate
      ? params.followUpDate.toISOString().slice(0, 10)
      : 'As advised';

    const rawValues = [
      params.patientName,
      params.doctorName,
      params.clinicName,
      followUpText,
    ];

    return rawValues
      .map((val) => (val || '').replace(/[\r\n\t]+/g, ' ').trim())
      .filter((val) => val.length > 0)
      .map((text) => ({ type: 'text' as const, text }));
  }

  /**
   * Uploads a PDF buffer directly to Meta WhatsApp Media API (`multipart/form-data`)
   * and returns the Meta `media_id`.
   */
  async uploadDocumentMedia(pdfBuffer: Buffer, filename: string): Promise<string> {
    if (!this.isConfigured()) {
      throw new WhatsAppApiError(
        'Meta WhatsApp Cloud API credentials (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID) are not configured'
      );
    }

    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', 'application/pdf');
    form.append('file', new Blob([new Uint8Array(pdfBuffer)], { type: 'application/pdf' }), filename);

    const response = await fetch(`${this.baseUrl}/media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
      },
      body: form,
    });

    const json = (await response.json()) as {
      id?: string;
      error?: { code?: number; message?: string };
    };

    if (!response.ok || !json.id) {
      const code = json.error?.code;
      const msg = json.error?.message || `Media upload failed with HTTP ${response.status}`;
      throw new WhatsAppApiError(code ? `Meta #${code}: ${msg}` : msg, code);
    }

    return json.id;
  }

  /**
   * Dispatches a prescription PDF via Meta WhatsApp Cloud API.
   * Uses utility template with DOCUMENT header by default, or direct session document when inside 24h window.
   */
  async sendPrescriptionPdf(
    params: SendPrescriptionWhatsappParams
  ): Promise<SendPrescriptionWhatsappResult> {
    if (!this.isConfigured()) {
      throw new WhatsAppApiError(
        'Meta WhatsApp Cloud API credentials (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID) are not configured'
      );
    }

    const to = normalizeMetaWhatsappPhone(params.toPhone);
    if (!/^\d{10,15}$/.test(to)) {
      throw new WhatsAppApiError(`Invalid WhatsApp destination phone number: ${params.toPhone}`);
    }

    let mediaId = params.existingMediaId || '';
    let uploadedAt = params.existingMediaUploadedAt || new Date();

    if (!this.isMediaReusable(mediaId, uploadedAt)) {
      mediaId = await this.uploadDocumentMedia(params.pdfBuffer, params.filename);
      uploadedAt = new Date();
    }

    const useSessionDoc =
      env.WHATSAPP_USE_SESSION_IF_OPEN &&
      this.isWithin24HourWindow(params.lastWhatsappInboundAt);

    const payload = useSessionDoc
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'document',
          document: {
            id: mediaId,
            filename: params.filename,
            caption: `Prescription from ${params.doctorName} (${params.clinicName})`,
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'template',
          template: {
            name: env.WHATSAPP_RX_TEMPLATE_NAME,
            language: { code: env.WHATSAPP_RX_TEMPLATE_LANG },
            components: [
              {
                type: 'header',
                parameters: [
                  {
                    type: 'document',
                    document: {
                      id: mediaId,
                      filename: params.filename,
                    },
                  },
                ],
              },
              {
                type: 'body',
                parameters: this.buildTemplateBodyParameters({
                  patientName: params.patientName,
                  doctorName: params.doctorName,
                  clinicName: params.clinicName,
                  followUpDate: params.followUpDate,
                }),
              },
            ],
          },
        };

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const json = (await response.json()) as {
      messages?: Array<{ id: string }>;
      error?: { code?: number; message?: string; error_data?: { details?: string } };
    };

    const messageId = json.messages?.[0]?.id;
    if (!response.ok || !messageId) {
      const code = json.error?.code;
      const details = json.error?.error_data?.details ? ` (${json.error.error_data.details})` : '';
      const msg = (json.error?.message || `Message send failed with HTTP ${response.status}`) + details;
      logger.warn({ to, code, msg }, 'Meta WhatsApp message send failed');
      throw new WhatsAppApiError(code ? `Meta #${code}: ${msg}` : msg, code);
    }

    return {
      whatsappMediaId: mediaId,
      whatsappMediaUploadedAt: uploadedAt,
      whatsappMessageId: messageId,
      mode: useSessionDoc ? 'session_document' : 'template',
    };
  }
}

export const whatsappCloudService = new WhatsAppCloudService();
