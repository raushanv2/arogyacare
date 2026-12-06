import {
  AllergySeverity,
  AppointmentStatus,
  AppointmentType,
  BloodGroup,
  DosageForm,
  FoodInstruction,
  Gender,
  InvoiceStatus,
  PaymentMode,
  RelationToPrimary,
  UserRole,
  WhatsappDeliveryStatus,
} from '@clinic/shared-types';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  clinicId: string | null;
  clinic?: { id: string; name: string; code: string } | null;
  doctorProfileId?: string | null;
}

export interface PatientAllergy {
  id: string;
  allergenName: string;
  severity: AllergySeverity;
  reaction?: string | null;
  notes?: string | null;
}

export interface MedicalDocument {
  id: string;
  title: string;
  category: string;
  originalName: string;
  mimeType: string;
  fileSizeBytes: number;
  createdAt: string;
  uploadedBy?: { fullName: string };
}

export interface Patient {
  id: string;
  patientCode: string;
  fullName: string;
  dateOfBirth: string;
  gender: Gender;
  phone: string;
  email?: string | null;
  address?: string | null;
  bloodGroup: BloodGroup;
  chronicConditions: string[];
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelation?: string | null;
  allergies: PatientAllergy[];
  documents?: MedicalDocument[];
  vitalRecords?: VitalRecord[];
  consultations?: Consultation[];
  appointments?: Appointment[];
}

export interface DoctorSchedule {
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMins?: number | null;
  isActive: boolean;
}

export interface DoctorProfile {
  id: string;
  userId: string;
  specialization: string;
  qualification: string;
  registrationNumber: string;
  consultationFee: number | string;
  followUpFee: number | string;
  slotDurationMins: number;
  user: { id: string; fullName: string; email: string; phone?: string };
  schedules: DoctorSchedule[];
}

export interface VitalRecord {
  id?: string;
  appointmentId: string;
  systolicBp?: number | null;
  diastolicBp?: number | null;
  pulseBpm?: number | null;
  temperatureF?: number | string | null;
  spo2Percent?: number | null;
  heightCm?: number | string | null;
  weightKg?: number | string | null;
  bmi?: number | string | null;
  bloodGlucoseMgDl?: number | null;
  notes?: string | null;
  recordedAt?: string;
}

export interface Appointment {
  id: string;
  clinicId: string;
  patientId: string;
  doctorId: string;
  publicTrackingToken?: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  scheduledAt: string;
  slotDurationMins: number;
  type: AppointmentType;
  status: AppointmentStatus;
  tokenNumber?: number | null;
  tokenDisplay?: string | null;
  chiefComplaint?: string | null;
  patient: Pick<Patient, 'id' | 'patientCode' | 'fullName' | 'phone' | 'gender' | 'dateOfBirth' | 'bloodGroup' | 'allergies'>;
  doctor: { id: string; consultationFee: number | string; user: { fullName: string } };
  vitalRecord?: VitalRecord | null;
  consultation?: {
    id: string;
    isFinalized: boolean;
    prescription?: {
      id: string;
      prescriptionNumber: string;
      deliveryStatus: WhatsappDeliveryStatus;
      deliveryError?: string | null;
      sentAt?: string | null;
      deliveredAt?: string | null;
      readAt?: string | null;
    } | null;
  } | null;
}

export interface MedicineCatalogItem {
  id: string;
  brandName: string;
  genericName: string;
  composition: string[];
  drugClass?: string | null;
  dosageForm: DosageForm;
  strength: string;
  defaultFrequency?: string | null;
  defaultDurationDays?: number | null;
  defaultFoodInstruction: FoodInstruction;
}

export interface PrescriptionItem {
  medicineId?: string | null;
  drugName: string;
  genericName?: string | null;
  strength: string;
  dosageForm: DosageForm;
  frequency: string;
  durationDays: number;
  quantity?: number | null;
  foodInstruction: FoodInstruction;
  instructions?: string | null;
}

export interface AllergyConflict {
  drugName: string;
  allergenName: string;
  severity: string;
  reaction: string | null;
}

export interface Consultation {
  id: string;
  appointmentId: string;
  chiefComplaints: string;
  historyOfPresentIllness?: string | null;
  examinationNotes?: string | null;
  diagnosisTags: string[];
  clinicalSummary?: string | null;
  advice?: string | null;
  followUpDate?: string | null;
  isFinalized: boolean;
  createdAt?: string;
  doctor?: { user: { fullName: string } };
  prescription?: {
    id: string;
    prescriptionNumber: string;
    verificationCode: string;
    notes?: string | null;
    deliveryStatus?: WhatsappDeliveryStatus;
    deliveryError?: string | null;
    whatsappMessageId?: string | null;
    sentAt?: string | null;
    deliveredAt?: string | null;
    readAt?: string | null;
    items: PrescriptionItem[];
  } | null;
}

export interface ServiceCatalogItem {
  id: string;
  code: string;
  name: string;
  category: string;
  defaultPrice: number | string;
  hsnSacCode?: string | null;
  gstRatePercent: number | string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  status: InvoiceStatus;
  subtotal: string;
  discountAmount: string;
  discountPercent: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalTaxAmount: string;
  grandTotal: string;
  paidAmount: string;
  balanceDue: string;
  patient: { id: string; patientCode: string; fullName: string; phone: string };
  doctor?: { user: { fullName: string } } | null;
  items: Array<{
    description: string;
    hsnSacCode?: string | null;
    quantity: number;
    unitPrice: string;
    gstRatePercent: string;
    taxAmount: string;
    lineTotal: string;
  }>;
  payments: Array<{
    id: string;
    receiptNumber: string;
    amount: string;
    mode: PaymentMode;
    referenceNumber?: string | null;
    paidAt: string;
  }>;
}

export interface PatientPortalProfile {
  id: string;
  clinicId: string;
  patientCode: string;
  fullName: string;
  dateOfBirth: string;
  gender: Gender;
  bloodGroup: BloodGroup;
  relationToPrimary: RelationToPrimary;
  chronicConditions: string[];
  allergies: PatientAllergy[];
}

export interface PublicClinicInfo {
  clinics: Array<{
    id: string;
    name: string;
    code: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
    email: string;
  }>;
  specialties: string[];
  doctors: Array<{
    id: string;
    clinicId: string;
    specialization: string;
    qualification: string;
    consultationFee: number | string;
    followUpFee: number | string;
    slotDurationMins: number;
    user: { fullName: string };
    schedules: DoctorSchedule[];
  }>;
}

export interface TrackingSnapshot {
  appointmentId: string;
  publicTrackingToken: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  tokenNumber: number | null;
  tokenDisplay: string | null;
  currentToken: string | null;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  clinic: { id: string; name: string; code: string; address: string; city: string; phone: string };
  doctor: { id: string; fullName: string; specialization: string; qualification: string };
  patient: { id: string; patientCode: string; fullName: string };
  downloads: {
    prescriptionId: string | null;
    prescriptionNumber: string | null;
    invoiceId: string | null;
    invoiceNumber: string | null;
  } | null;
}

export interface PatientDashboardData {
  phone: string;
  profiles: PatientPortalProfile[];
  upcomingAppointments: Array<
    Appointment & {
      clinic: { id: string; name: string; city: string };
      liveQueue: {
        currentToken: string | null;
        patientsAhead: number;
        estimatedWaitMinutes: number;
      };
    }
  >;
  recentVisits: Array<{
    id: string;
    appointmentDate: string;
    startTime: string;
    patient: { id: string; patientCode: string; fullName: string };
    doctor: { id: string; user: { fullName: string } };
    consultation?: {
      id: string;
      chiefComplaints: string;
      diagnosisTags: string[];
      prescription?: { id: string; prescriptionNumber: string } | null;
    } | null;
  }>;
}
