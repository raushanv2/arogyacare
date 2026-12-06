import { Request, Response } from 'express';
import { logger } from '../config/logger';
import { storageService } from '../services/storage';

/**
 * Delivers a generated PDF either via S3 signed/public cloud URL (when STORAGE_PROVIDER=s3)
 * or directly as an inline PDF binary response. Falls back cleanly to direct PDF streaming
 * if cloud storage is unconfigured or upload/signing throws.
 */
export async function deliverGeneratedPdf(
  req: Request,
  res: Response,
  params: {
    storageKey: string;
    filename: string;
    pdfBuffer: Buffer;
  }
): Promise<void> {
  if (!Buffer.isBuffer(params.pdfBuffer) || params.pdfBuffer.length === 0) {
    res.status(500).json({
      success: false,
      stage: 'PDF_ERROR',
      message: 'Generated PDF buffer is empty',
      error: {
        code: 'PDF_ERROR',
        message: 'Generated PDF buffer is empty',
      },
    });
    return;
  }

  if (storageService.isCloud) {
    try {
      await storageService.putObject({
        key: params.storageKey,
        buffer: params.pdfBuffer,
        mimeType: 'application/pdf',
      });

      const signedUrl = await storageService.getSignedDownloadUrl(
        params.storageKey,
        undefined,
        params.filename
      );

      if (signedUrl) {
        if (req.query.mode === 'url') {
          res.json({ success: true, data: { url: signedUrl, filename: params.filename } });
          return;
        }
        res.redirect(302, signedUrl);
        return;
      }
    } catch (err) {
      logger.warn(
        { err, storageKey: params.storageKey, filename: params.filename },
        'Cloud PDF upload/signing failed; falling back to direct binary PDF stream'
      );
    }
  }

  try {
    const safeFilename = params.filename.replace(/["\r\n]/g, '_');
    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
    res.setHeader('Content-Length', String(params.pdfBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(params.pdfBuffer);
  } catch (err) {
    logger.error({ err, filename: params.filename }, 'Failed to stream generated PDF response');
    if (!res.headersSent) {
      const msg = err instanceof Error ? err.message : 'Unable to stream PDF response';
      res.status(500).json({
        success: false,
        stage: 'PDF_ERROR',
        message: msg,
        error: {
          code: 'PDF_ERROR',
          message: msg,
        },
      });
    }
  }
}
