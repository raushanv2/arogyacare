import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, finalize, retry, throwError, timer } from 'rxjs';
import { ColdStartService } from '../services/cold-start.service';

@Injectable()
export class ColdStartInterceptor implements HttpInterceptor {
  private activeRequests = 0;

  constructor(private readonly coldStartService: ColdStartService) {}

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    this.activeRequests += 1;
    let settled = false;

    const slowTimer = setTimeout(() => {
      if (!settled) {
        this.coldStartService.setWakingUp(true);
      }
    }, 3000);

    return next.handle(req).pipe(
      retry({
        count: 2,
        delay: (error: unknown, retryCount: number) => {
          if (
            error instanceof HttpErrorResponse &&
            (error.status === 502 || error.status === 503 || error.status === 504 || error.status === 0)
          ) {
            this.coldStartService.setWakingUp(true);
            return timer(retryCount * 2000);
          }
          return throwError(() => error);
        },
      }),
      finalize(() => {
        settled = true;
        clearTimeout(slowTimer);
        this.activeRequests = Math.max(0, this.activeRequests - 1);
        if (this.activeRequests === 0) {
          this.coldStartService.setWakingUp(false);
        }
      })
    );
  }
}
