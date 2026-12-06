import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class PdfDownloadService {
  constructor(private readonly http: HttpClient) {}

  async extractHttpErrorMessage(
    err: unknown,
    fallback = 'Unable to generate or download PDF'
  ): Promise<string> {
    if (err instanceof HttpErrorResponse) {
      if (err.error instanceof Blob) {
        try {
          const text = (await err.error.text()).trim();
          if (text) {
            try {
              const parsed = JSON.parse(text) as {
                message?: string;
                error?: { message?: string };
              };
              const msg = parsed?.message || parsed?.error?.message;
              if (msg) return msg;
            } catch {
              return text.slice(0, 300);
            }
          }
        } catch {
          // Fall through to HTTP status text / fallback
        }
      } else if (err.error && typeof err.error === 'object') {
        const body = err.error as { message?: string; error?: { message?: string } };
        const msg = body?.message || body?.error?.message;
        if (msg) return msg;
      }
      if (err.status === 401) return 'Session expired. Please log in again.';
      if (err.status === 403) return 'You do not have permission to access this PDF.';
      if (err.status === 404) return 'PDF record was not found.';
      if (err.message) return err.message;
    }

    if (err instanceof Error && err.message) {
      return err.message;
    }
    return fallback;
  }

  /**
   * Fetches an authenticated (or public) PDF via HttpClient (`responseType: 'blob'`),
   * supports both cloud signed-URL JSON (?mode=url) and direct binary PDF streams,
   * and throws a readable Error message if generation or download fails.
   */
  async openOrDownloadPdf(
    url: string,
    options: { filename: string; print?: boolean }
  ): Promise<void> {
    const separator = url.includes('?') ? '&' : '?';
    const requestUrl = `${url}${separator}mode=url`;

    try {
      const resp = await firstValueFrom(
        this.http.get(requestUrl, {
          observe: 'response',
          responseType: 'blob',
        })
      );

      const body = resp.body;
      if (!body || body.size === 0) {
        throw new Error('Server returned an empty PDF document.');
      }

      const contentType = (resp.headers.get('content-type') || body.type || '').toLowerCase();
      if (contentType.includes('application/json')) {
        const text = await body.text();
        const parsed = JSON.parse(text) as {
          success?: boolean;
          message?: string;
          error?: { message?: string };
          data?: { url?: string };
        };
        if (parsed.success === false) {
          throw new Error(parsed.message || parsed.error?.message || 'Unable to generate PDF');
        }
        if (parsed.data?.url) {
          const opened = window.open(parsed.data.url, '_blank');
          if (options.print && opened) {
            setTimeout(() => opened.print(), 900);
          }
          return;
        }
        throw new Error(parsed.message || 'Server returned JSON without a PDF URL.');
      }

      const pdfBlob = new Blob([body], { type: body.type || 'application/pdf' });
      const nav = navigator as Navigator & {
        share?: (data: { title?: string; files?: File[] }) => Promise<void>;
        canShare?: (data: { files?: File[] }) => boolean;
      };

      if (!options.print && typeof window !== 'undefined' && window.cordova && nav.share) {
        const file = new File([pdfBlob], options.filename, { type: 'application/pdf' });
        if (nav.canShare?.({ files: [file] })) {
          await nav.share({ title: options.filename, files: [file] });
          return;
        }
      }

      const blobUrl = URL.createObjectURL(pdfBlob);
      const opened = window.open(blobUrl, '_blank');

      if (options.print) {
        if (opened) {
          setTimeout(() => opened.print(), 700);
        }
      } else if (!opened) {
        const link = document.createElement('a');
        link.href = blobUrl;
        link.target = '_blank';
        link.download = options.filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (err) {
      const msg = await this.extractHttpErrorMessage(err);
      throw new Error(msg);
    }
  }
}
