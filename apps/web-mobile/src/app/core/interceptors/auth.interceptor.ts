import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, catchError, filter, switchMap, take, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const PATIENT_TOKEN_KEY = 'clinic_patient_token';
export const PATIENT_PHONE_KEY = 'clinic_patient_phone';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private isRefreshing = false;
  private readonly refreshTokenSubject = new BehaviorSubject<string | null>(null);

  constructor(
    private readonly authService: AuthService,
    private readonly router: Router
  ) {}

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Public & OTP endpoints never attach auth headers
    if (req.url.includes('/api/public/') || req.url.includes('/api/patient-auth/')) {
      return next.handle(req);
    }

    // Authenticated Patient Portal endpoints use the dedicated patient JWT
    if (req.url.includes('/api/patient/')) {
      const patientToken =
        sessionStorage.getItem(PATIENT_TOKEN_KEY) || localStorage.getItem(PATIENT_TOKEN_KEY);
      const patientReq = patientToken
        ? req.clone({ setHeaders: { Authorization: `Bearer ${patientToken}` } })
        : req;

      return next.handle(patientReq).pipe(
        catchError((error: HttpErrorResponse) => {
          if (error.status === 401) {
            sessionStorage.removeItem(PATIENT_TOKEN_KEY);
            localStorage.removeItem(PATIENT_TOKEN_KEY);
            void this.router.navigate(['/portal/login']);
          }
          return throwError(() => error);
        })
      );
    }

    const token = this.authService.accessToken;
    const isAuthUrl = req.url.includes('/auth/login') || req.url.includes('/auth/refresh');

    const authReq =
      token && !isAuthUrl
        ? req.clone({
            setHeaders: { Authorization: `Bearer ${token}` },
            withCredentials: true,
          })
        : req.clone({ withCredentials: true });

    return next.handle(authReq).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401 && !isAuthUrl) {
          return this.handle401Error(authReq, next);
        }
        return throwError(() => error);
      })
    );
  }

  private handle401Error(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!this.isRefreshing) {
      this.isRefreshing = true;
      this.refreshTokenSubject.next(null);

      return this.authService.refreshToken().pipe(
        switchMap((newToken) => {
          this.isRefreshing = false;
          this.refreshTokenSubject.next(newToken);
          return next.handle(
            req.clone({
              setHeaders: { Authorization: `Bearer ${newToken}` },
              withCredentials: true,
            })
          );
        }),
        catchError((err) => {
          this.isRefreshing = false;
          this.authService.logout();
          return throwError(() => err);
        })
      );
    }

    return this.refreshTokenSubject.pipe(
      filter((token): token is string => token !== null),
      take(1),
      switchMap((token) =>
        next.handle(
          req.clone({
            setHeaders: { Authorization: `Bearer ${token}` },
            withCredentials: true,
          })
        )
      )
    );
  }
}
