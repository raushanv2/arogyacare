import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import {
  ApiResponse,
  Gender,
  PatientQueueUpdateEvent,
  RelationToPrimary,
} from '@clinic/shared-types';
import { BehaviorSubject, Observable, map, tap } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../../environments/environment';
import {
  PATIENT_PHONE_KEY,
  PATIENT_TOKEN_KEY,
} from '../../../core/interceptors/auth.interceptor';
import {
  Patient,
  PatientDashboardData,
  PatientPortalProfile,
  PublicClinicInfo,
  TrackingSnapshot,
} from '../../../core/models/clinic.models';

@Injectable({ providedIn: 'root' })
export class PatientPortalService {
  private readonly portalBase = `${environment.apiUrl.replace(/\/api\/v1$/, '')}/api`;
  private readonly profilesSubject = new BehaviorSubject<PatientPortalProfile[]>(this.loadProfiles());
  public readonly profiles$ = this.profilesSubject.asObservable();

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly zone: NgZone
  ) {}

  get isLoggedIn(): boolean {
    return Boolean(
      sessionStorage.getItem(PATIENT_TOKEN_KEY) || localStorage.getItem(PATIENT_TOKEN_KEY)
    );
  }

  get phone(): string {
    return localStorage.getItem(PATIENT_PHONE_KEY) || '';
  }

  get baseApiUrl(): string {
    return this.portalBase;
  }

  private loadProfiles(): PatientPortalProfile[] {
    try {
      const raw = localStorage.getItem('clinic_patient_profiles');
      return raw ? (JSON.parse(raw) as PatientPortalProfile[]) : [];
    } catch {
      return [];
    }
  }

  private saveSession(token: string, phone: string, profiles: PatientPortalProfile[]): void {
    sessionStorage.setItem(PATIENT_TOKEN_KEY, token);
    localStorage.setItem(PATIENT_TOKEN_KEY, token);
    localStorage.setItem(PATIENT_PHONE_KEY, phone);
    localStorage.setItem('clinic_patient_profiles', JSON.stringify(profiles));
    this.profilesSubject.next(profiles);
  }

  logout(): void {
    sessionStorage.removeItem(PATIENT_TOKEN_KEY);
    localStorage.removeItem(PATIENT_TOKEN_KEY);
    localStorage.removeItem(PATIENT_PHONE_KEY);
    localStorage.removeItem('clinic_patient_profiles');
    this.profilesSubject.next([]);
    void this.router.navigate(['/portal/login']);
  }

  // Public Discovery & Guest Booking
  getClinicInfo(): Observable<PublicClinicInfo> {
    return this.http
      .get<ApiResponse<PublicClinicInfo>>(`${this.portalBase}/public/clinic-info`)
      .pipe(map((r) => r.data));
  }

  getDoctorSlots(
    doctorId: string,
    date: string
  ): Observable<{ date: string; slotDurationMins: number; onLeave: boolean; slots: Array<{ startTime: string; endTime: string; isBooked: boolean }> }> {
    return this.http
      .get<ApiResponse<{ date: string; slotDurationMins: number; onLeave: boolean; slots: Array<{ startTime: string; endTime: string; isBooked: boolean }> }>>(
        `${this.portalBase}/public/doctors/${doctorId}/slots`,
        { params: { date } }
      )
      .pipe(map((r) => r.data));
  }

  publicBook(payload: {
    clinicId?: string;
    doctorId: string;
    appointmentDate: string;
    startTime: string;
    phone: string;
    fullName: string;
    gender: Gender;
    ageYears?: number;
    dateOfBirth?: string;
    chiefComplaint?: string;
    patientId?: string;
  }): Observable<{
    appointmentId: string;
    publicTrackingToken: string;
    appointmentDate: string;
    startTime: string;
  }> {
    return this.http
      .post<ApiResponse<{ appointmentId: string; publicTrackingToken: string; appointmentDate: string; startTime: string }>>(
        `${this.portalBase}/public/book`,
        payload
      )
      .pipe(map((r) => r.data));
  }

  getTrackingStatus(trackingToken: string): Observable<TrackingSnapshot> {
    return this.http
      .get<ApiResponse<TrackingSnapshot>>(`${this.portalBase}/public/track/${trackingToken}`)
      .pipe(map((r) => r.data));
  }

  publicArrive(trackingToken: string): Observable<TrackingSnapshot> {
    return this.http
      .post<ApiResponse<TrackingSnapshot>>(`${this.portalBase}/public/track/${trackingToken}/arrive`, {})
      .pipe(map((r) => r.data));
  }

  // OTP Auth
  requestOtp(phone: string): Observable<{ phone: string; sent: boolean; expiresInSeconds: number; devOtp?: string }> {
    return this.http
      .post<ApiResponse<{ phone: string; sent: boolean; expiresInSeconds: number; devOtp?: string }>>(
        `${this.portalBase}/patient-auth/request-otp`,
        { phone }
      )
      .pipe(map((r) => r.data));
  }

  verifyOtp(phone: string, otp: string): Observable<{ accessToken: string; phone: string; profiles: PatientPortalProfile[] }> {
    return this.http
      .post<ApiResponse<{ accessToken: string; phone: string; profiles: PatientPortalProfile[] }>>(
        `${this.portalBase}/patient-auth/verify-otp`,
        { phone, otp }
      )
      .pipe(
        tap((r) => this.saveSession(r.data.accessToken, r.data.phone, r.data.profiles)),
        map((r) => r.data)
      );
  }

  // Authenticated Patient Vault & Family
  getDashboard(): Observable<PatientDashboardData> {
    return this.http
      .get<ApiResponse<PatientDashboardData>>(`${this.portalBase}/patient/dashboard`)
      .pipe(
        tap((r) => {
          localStorage.setItem('clinic_patient_profiles', JSON.stringify(r.data.profiles));
          this.profilesSubject.next(r.data.profiles);
        }),
        map((r) => r.data)
      );
  }

  addFamilyMember(payload: {
    fullName: string;
    dateOfBirth: string;
    gender: Gender;
    relationToPrimary: RelationToPrimary;
    chronicConditions?: string[];
  }): Observable<PatientPortalProfile> {
    return this.http
      .post<ApiResponse<PatientPortalProfile>>(`${this.portalBase}/patient/family-members`, payload)
      .pipe(map((r) => r.data));
  }

  getPatientRecords(patientId: string): Observable<Patient & { invoices?: any[] }> {
    return this.http
      .get<ApiResponse<Patient & { invoices?: any[] }>>(`${this.portalBase}/patient/records/${patientId}`)
      .pipe(map((r) => r.data));
  }

  selfArrive(appointmentId: string): Observable<TrackingSnapshot> {
    return this.http
      .post<ApiResponse<TrackingSnapshot>>(`${this.portalBase}/patient/appointments/${appointmentId}/arrive`, {})
      .pipe(map((r) => r.data));
  }

  /**
   * Real-time Socket.io listener for public tracking links and patient portal live cards.
   */
  watchTrackingSocket(trackingToken: string): Observable<PatientQueueUpdateEvent> {
    return new Observable((observer) => {
      const socket: Socket = io(environment.socketUrl, {
        auth: { trackingToken },
        transports: ['websocket', 'polling'],
      });

      socket.on('patient-queue:updated', (event: PatientQueueUpdateEvent) => {
        this.zone.run(() => observer.next(event));
      });

      return () => {
        socket.disconnect();
      };
    });
  }

  /**
   * Downloads or opens an authenticated PDF/document in browser or Cordova WebView.
   * Supports both cloud signed URLs (?mode=url -> JSON) and local binary PDF streams.
   */
  downloadAuthorizedFile(relativeApiPath: string, filename: string): void {
    const separator = relativeApiPath.includes('?') ? '&' : '?';
    const url = `${this.portalBase}${relativeApiPath}${separator}mode=url`;
    this.http.get(url, { observe: 'response', responseType: 'blob' }).subscribe(async (res) => {
      const blob = res.body;
      if (!blob) return;

      const contentType = res.headers.get('content-type') || blob.type || '';
      if (contentType.includes('application/json')) {
        const text = await blob.text();
        const parsed = JSON.parse(text) as { data?: { url?: string } };
        if (parsed.data?.url) {
          window.open(parsed.data.url, '_blank');
          return;
        }
      }

      const objectUrl = URL.createObjectURL(blob);
      const nav = navigator as Navigator & {
        share?: (data: { title?: string; files?: File[] }) => Promise<void>;
        canShare?: (data: { files?: File[] }) => boolean;
      };

      const file = new File([blob], filename, { type: blob.type || 'application/pdf' });
      if (window.cordova && nav.share && nav.canShare?.({ files: [file] })) {
        void nav.share({ title: filename, files: [file] });
        return;
      }

      const link = document.createElement('a');
      link.href = objectUrl;
      link.target = '_blank';
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
    });
  }
}
