import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { ApiResponse, UserRole } from '@clinic/shared-types';
import { BehaviorSubject, Observable, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthUser } from '../models/clinic.models';

interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

const ACCESS_TOKEN_KEY = 'clinic_access_token';
const USER_STORAGE_KEY = 'clinic_auth_user';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly currentUserSubject = new BehaviorSubject<AuthUser | null>(this.loadStoredUser());
  public readonly currentUser$ = this.currentUserSubject.asObservable();

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router
  ) {}

  get currentUser(): AuthUser | null {
    return this.currentUserSubject.value;
  }

  get accessToken(): string | null {
    return sessionStorage.getItem(ACCESS_TOKEN_KEY) || localStorage.getItem(ACCESS_TOKEN_KEY);
  }

  private loadStoredUser(): AuthUser | null {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as AuthUser) : null;
    } catch {
      return null;
    }
  }

  private persistSession(token: string, user: AuthUser): void {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
    if (environment.isCordova) {
      localStorage.setItem(ACCESS_TOKEN_KEY, token);
    }
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    this.currentUserSubject.next(user);
  }

  login(email: string, password: string): Observable<AuthUser> {
    return this.http
      .post<ApiResponse<LoginResponse>>(
        `${environment.apiUrl}/auth/login`,
        { email, password },
        { withCredentials: true }
      )
      .pipe(
        tap((res) => this.persistSession(res.data.accessToken, res.data.user)),
        map((res) => res.data.user)
      );
  }

  refreshToken(): Observable<string> {
    return this.http
      .post<ApiResponse<LoginResponse>>(
        `${environment.apiUrl}/auth/refresh`,
        {},
        { withCredentials: true }
      )
      .pipe(
        tap((res) => this.persistSession(res.data.accessToken, res.data.user)),
        map((res) => res.data.accessToken)
      );
  }

  logout(): void {
    this.http
      .post(`${environment.apiUrl}/auth/logout`, {}, { withCredentials: true })
      .subscribe({ error: () => void 0 });
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    this.currentUserSubject.next(null);
    void this.router.navigate(['/auth/login']);
  }

  hasAnyRole(roles: UserRole[]): boolean {
    const user = this.currentUser;
    return Boolean(user && roles.includes(user.role));
  }
}
