import { Injectable } from '@angular/core';
import { CanActivate, Router, UrlTree } from '@angular/router';
import { PATIENT_TOKEN_KEY } from '../interceptors/auth.interceptor';

@Injectable({ providedIn: 'root' })
export class PatientAuthGuard implements CanActivate {
  constructor(private readonly router: Router) {}

  canActivate(): boolean | UrlTree {
    const token =
      sessionStorage.getItem(PATIENT_TOKEN_KEY) || localStorage.getItem(PATIENT_TOKEN_KEY);
    if (token) {
      return true;
    }
    return this.router.createUrlTree(['/portal/login']);
  }
}
