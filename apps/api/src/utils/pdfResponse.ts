import { Request, Response } from 'express';
import { storageService } from '../services/storage';

/**
 * Delivers a generated PDF either via S3 signed/public cloud URL (when STORAGE_PROVIDER=s3)
 * or directly as a PDF binary response in local development.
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
  if (storageService.isCloud) {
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
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${params.filename}"`);
  res.send(params.pdfBuffer);
}
