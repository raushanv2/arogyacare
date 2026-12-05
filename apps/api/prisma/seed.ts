import {
  AllergySeverity,
  AppointmentStatus,
  AppointmentType,
  BloodGroup,
  DosageForm,
  FoodInstruction,
  Gender,
  NotificationChannel,
  NotificationStatus,
  PrismaClient,
  RelationToPrimary,
  Role,
  ServiceCategory,
} from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Clinic Management database...');

  const passwordHash = await bcrypt.hash('Clinic@2026!', 12);
  const currentYear = new Date().getFullYear();

  // 1. Sample Clinic
  const clinic = await prisma.clinic.upsert({
    where: { code: 'CLN' },
    update: {},
    create: {
      name: 'ArogyaCare Multispeciality Clinic',
      code: 'CLN',
      address: '42 Residency Road, Ashok Nagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560025',
      phone: '+91-80-4123-9876',
      email: 'desk@arogyacare.in',
      gstin: '29AABCU9603R1ZM',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      settings: {
        maxReceptionistDiscountPercent: 10,
        maxClinicAdminDiscountPercent: 50,
        defaultSlotDurationMins: 15,
        enableGst: true,
      },
    },
  });

  // 2. Super Admin (global)
  await prisma.user.upsert({
    where: { email: 'superadmin@arogyacare.in' },
    update: {},
    create: {
      email: 'superadmin@arogyacare.in',
      passwordHash,
      fullName: 'Vikramaditya Rao',
      phone: '+91-98000-00001',
      role: Role.SUPER_ADMIN,
      clinicId: null,
    },
  });

  // 3. Clinic Admin, Receptionist, Nurse
  await prisma.user.upsert({
    where: { email: 'admin@arogyacare.in' },
    update: {},
    create: {
      email: 'admin@arogyacare.in',
      passwordHash,
      fullName: 'Meera Nair',
      phone: '+91-98000-00002',
      role: Role.CLINIC_ADMIN,
      clinicId: clinic.id,
    },
  });

  await prisma.user.upsert({
    where: { email: 'reception@arogyacare.in' },
    update: {},
    create: {
      email: 'reception@arogyacare.in',
      passwordHash,
      fullName: 'Priya Sharma',
      phone: '+91-98000-00003',
      role: Role.RECEPTIONIST,
      clinicId: clinic.id,
    },
  });

  await prisma.user.upsert({
    where: { email: 'nurse@arogyacare.in' },
    update: {},
    create: {
      email: 'nurse@arogyacare.in',
      passwordHash,
      fullName: 'Anitha Joseph',
      phone: '+91-98000-00004',
      role: Role.NURSE,
      clinicId: clinic.id,
    },
  });

  // 4. Doctors & Schedules
  const doctorsData = [
    {
      email: 'dr.arjun@arogyacare.in',
      fullName: 'Dr. Arjun Mehta',
      phone: '+91-98000-00010',
      specialization: 'General Medicine & Diabetology',
      qualification: 'MBBS, MD (Internal Medicine)',
      registrationNumber: 'KMC-78451',
      consultationFee: 600,
      followUpFee: 300,
      slotDurationMins: 15,
      schedules: [
        { dayOfWeek: 1, startTime: '09:00', endTime: '13:00' },
        { dayOfWeek: 1, startTime: '16:30', endTime: '20:00' },
        { dayOfWeek: 2, startTime: '09:00', endTime: '13:00' },
        { dayOfWeek: 3, startTime: '09:00', endTime: '13:00' },
        { dayOfWeek: 4, startTime: '09:00', endTime: '13:00' },
        { dayOfWeek: 5, startTime: '09:00', endTime: '13:00' },
        { dayOfWeek: 6, startTime: '09:30', endTime: '14:00' },
      ],
    },
    {
      email: 'dr.kavita@arogyacare.in',
      fullName: 'Dr. Kavita Iyer',
      phone: '+91-98000-00011',
      specialization: 'Pediatrics & Neonatology',
      qualification: 'MBBS, DCH, DNB (Pediatrics)',
      registrationNumber: 'KMC-81209',
      consultationFee: 700,
      followUpFee: 350,
      slotDurationMins: 20,
      schedules: [
        { dayOfWeek: 1, startTime: '10:00', endTime: '14:00' },
        { dayOfWeek: 2, startTime: '10:00', endTime: '14:00' },
        { dayOfWeek: 3, startTime: '10:00', endTime: '14:00' },
        { dayOfWeek: 4, startTime: '10:00', endTime: '14:00' },
        { dayOfWeek: 5, startTime: '10:00', endTime: '14:00' },
        { dayOfWeek: 6, startTime: '10:00', endTime: '13:00' },
      ],
    },
  ];

  for (const doc of doctorsData) {
    const user = await prisma.user.upsert({
      where: { email: doc.email },
      update: {},
      create: {
        email: doc.email,
        passwordHash,
        fullName: doc.fullName,
        phone: doc.phone,
        role: Role.DOCTOR,
        clinicId: clinic.id,
      },
    });

    const existingProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
    });

    if (!existingProfile) {
      await prisma.doctorProfile.create({
        data: {
          userId: user.id,
          clinicId: clinic.id,
          specialization: doc.specialization,
          qualification: doc.qualification,
          registrationNumber: doc.registrationNumber,
          consultationFee: doc.consultationFee,
          followUpFee: doc.followUpFee,
          slotDurationMins: doc.slotDurationMins,
          schedules: {
            create: doc.schedules.map((s) => ({
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              endTime: s.endTime,
              slotDurationMins: doc.slotDurationMins,
            })),
          },
        },
      });
    }
  }

  // 5. Medicine Master Catalog (global + clinic-accessible)
  const medicines = [
    {
      brandName: 'Augmentin 625 Duo',
      genericName: 'Amoxicillin + Clavulanic Acid',
      composition: ['Amoxicillin', 'Clavulanic Acid', 'Penicillin'],
      drugClass: 'Penicillin Antibiotic',
      dosageForm: DosageForm.TABLET,
      strength: '625 mg',
      defaultFrequency: '1-0-1',
      defaultDurationDays: 5,
      defaultFoodInstruction: FoodInstruction.AFTER_FOOD,
    },
    {
      brandName: 'Dolo 650',
      genericName: 'Paracetamol',
      composition: ['Paracetamol', 'Acetaminophen'],
      drugClass: 'Analgesic / Antipyretic',
      dosageForm: DosageForm.TABLET,
      strength: '650 mg',
      defaultFrequency: '1-0-1',
      defaultDurationDays: 3,
      defaultFoodInstruction: FoodInstruction.AFTER_FOOD,
    },
    {
      brandName: 'Pan-D',
      genericName: 'Pantoprazole + Domperidone',
      composition: ['Pantoprazole', 'Domperidone'],
      drugClass: 'PPI + Prokinetic',
      dosageForm: DosageForm.CAPSULE,
      strength: '40 mg + 30 mg',
      defaultFrequency: '1-0-0',
      defaultDurationDays: 14,
      defaultFoodInstruction: FoodInstruction.EMPTY_STOMACH,
    },
    {
      brandName: 'Azithral 500',
      genericName: 'Azithromycin',
      composition: ['Azithromycin'],
      drugClass: 'Macrolide Antibiotic',
      dosageForm: DosageForm.TABLET,
      strength: '500 mg',
      defaultFrequency: '1-0-0',
      defaultDurationDays: 3,
      defaultFoodInstruction: FoodInstruction.AFTER_FOOD,
    },
    {
      brandName: 'Brufen 400',
      genericName: 'Ibuprofen',
      composition: ['Ibuprofen'],
      drugClass: 'NSAID',
      dosageForm: DosageForm.TABLET,
      strength: '400 mg',
      defaultFrequency: '1-0-1',
      defaultDurationDays: 5,
      defaultFoodInstruction: FoodInstruction.AFTER_FOOD,
    },
    {
      brandName: 'Glycomet-GP 1',
      genericName: 'Glimepiride + Metformin',
      composition: ['Glimepiride', 'Metformin', 'Sulfonylurea'],
      drugClass: 'Antidiabetic',
      dosageForm: DosageForm.TABLET,
      strength: '1 mg + 500 mg',
      defaultFrequency: '1-0-0',
      defaultDurationDays: 30,
      defaultFoodInstruction: FoodInstruction.BEFORE_FOOD,
    },
    {
      brandName: 'Allegra 120',
      genericName: 'Fexofenadine',
      composition: ['Fexofenadine'],
      drugClass: 'Antihistamine',
      dosageForm: DosageForm.TABLET,
      strength: '120 mg',
      defaultFrequency: '0-0-1',
      defaultDurationDays: 7,
      defaultFoodInstruction: FoodInstruction.ANYTIME,
    },
    {
      brandName: 'Ciplox 500',
      genericName: 'Ciprofloxacin',
      composition: ['Ciprofloxacin'],
      drugClass: 'Fluoroquinolone',
      dosageForm: DosageForm.TABLET,
      strength: '500 mg',
      defaultFrequency: '1-0-1',
      defaultDurationDays: 5,
      defaultFoodInstruction: FoodInstruction.AFTER_FOOD,
    },
  ];

  const existingMedCount = await prisma.medicineCatalog.count();
  if (existingMedCount === 0) {
    await prisma.medicineCatalog.createMany({
      data: medicines.map((m) => ({ ...m, clinicId: null })),
    });
  }

  // 6. Service Catalog (Consultation, Procedures, Lab with GST)
  const services = [
    {
      code: 'CONS-GEN',
      name: 'General Physician Consultation',
      category: ServiceCategory.CONSULTATION,
      defaultPrice: 600,
      hsnSacCode: '999312',
      gstRatePercent: 0,
    },
    {
      code: 'PROC-ECG',
      name: '12-Lead ECG',
      category: ServiceCategory.PROCEDURE,
      defaultPrice: 450,
      hsnSacCode: '999316',
      gstRatePercent: 5,
    },
    {
      code: 'PROC-NEB',
      name: 'Nebulization Therapy',
      category: ServiceCategory.PROCEDURE,
      defaultPrice: 250,
      hsnSacCode: '999312',
      gstRatePercent: 5,
    },
    {
      code: 'PROC-DRESS',
      name: 'Minor Wound Dressing',
      category: ServiceCategory.PROCEDURE,
      defaultPrice: 350,
      hsnSacCode: '999312',
      gstRatePercent: 12,
    },
    {
      code: 'LAB-CBC',
      name: 'Complete Blood Count (CBC)',
      category: ServiceCategory.LAB,
      defaultPrice: 400,
      hsnSacCode: '999316',
      gstRatePercent: 0,
    },
    {
      code: 'LAB-HBA1C',
      name: 'HbA1c (Glycated Hemoglobin)',
      category: ServiceCategory.LAB,
      defaultPrice: 650,
      hsnSacCode: '999316',
      gstRatePercent: 0,
    },
  ];

  for (const svc of services) {
    await prisma.serviceCatalog.upsert({
      where: { clinicId_code: { clinicId: clinic.id, code: svc.code } },
      update: {},
      create: { ...svc, clinicId: clinic.id },
    });
  }

  // 7. Sample Patients, Family Profiles & Patient Sequence (idempotent upserts)
  const existingSeq = await prisma.patientSequence.findUnique({
    where: { clinicId_year: { clinicId: clinic.id, year: currentYear } },
  });
  if (!existingSeq || existingSeq.lastNumber < 4) {
    await prisma.patientSequence.upsert({
      where: { clinicId_year: { clinicId: clinic.id, year: currentYear } },
      update: { lastNumber: 4 },
      create: { clinicId: clinic.id, year: currentYear, lastNumber: 4 },
    });
  }

  const rohan = await prisma.patient.upsert({
    where: { patientCode: `CLN-${currentYear}-0001` },
    update: {
      phone: '+919845011223',
      relationToPrimary: RelationToPrimary.SELF,
      portalEnabled: true,
    },
    create: {
      clinicId: clinic.id,
      patientCode: `CLN-${currentYear}-0001`,
      fullName: 'Rohan Deshmukh',
      dateOfBirth: new Date('1986-04-14'),
      gender: Gender.MALE,
      phone: '+919845011223',
      relationToPrimary: RelationToPrimary.SELF,
      portalEnabled: true,
      email: 'rohan.d@example.com',
      address: '18 Indiranagar 2nd Stage, Bengaluru',
      bloodGroup: BloodGroup.O_POS,
      chronicConditions: ['Type 2 Diabetes Mellitus', 'Essential Hypertension'],
      emergencyContactName: 'Sneha Deshmukh',
      emergencyContactPhone: '+919845011224',
      emergencyContactRelation: 'Spouse',
      allergies: {
        create: [
          {
            allergenName: 'Penicillin',
            severity: AllergySeverity.SEVERE,
            reaction: 'Urticaria and bronchospasm',
            notes: 'Avoid all beta-lactam / penicillin derivatives including Amoxicillin.',
          },
        ],
      },
    },
  });

  await prisma.patient.upsert({
    where: { patientCode: `CLN-${currentYear}-0002` },
    update: {
      phone: '+919900133445',
      relationToPrimary: RelationToPrimary.SELF,
      portalEnabled: true,
    },
    create: {
      clinicId: clinic.id,
      patientCode: `CLN-${currentYear}-0002`,
      fullName: 'Lakshmi Venkatesh',
      dateOfBirth: new Date('1994-11-02'),
      gender: Gender.FEMALE,
      phone: '+919900133445',
      relationToPrimary: RelationToPrimary.SELF,
      portalEnabled: true,
      email: 'lakshmi.v@example.com',
      address: '72 Jayanagar 4th Block, Bengaluru',
      bloodGroup: BloodGroup.B_POS,
      chronicConditions: ['Mild Intermittent Asthma'],
      emergencyContactName: 'Karthik Venkatesh',
      emergencyContactPhone: '+919900133446',
      emergencyContactRelation: 'Brother',
      allergies: {
        create: [
          {
            allergenName: 'Ibuprofen',
            severity: AllergySeverity.MODERATE,
            reaction: 'NSAID-induced bronchospasm',
          },
        ],
      },
    },
  });

  // Family members sharing +919845011223
  await prisma.patient.upsert({
    where: { patientCode: `CLN-${currentYear}-0003` },
    update: {},
    create: {
      clinicId: clinic.id,
      patientCode: `CLN-${currentYear}-0003`,
      fullName: 'Sneha Deshmukh',
      dateOfBirth: new Date('1988-09-20'),
      gender: Gender.FEMALE,
      phone: '+919845011223',
      relationToPrimary: RelationToPrimary.SPOUSE,
      portalEnabled: true,
      address: '18 Indiranagar 2nd Stage, Bengaluru',
      bloodGroup: BloodGroup.A_POS,
      chronicConditions: ['Hypothyroidism'],
    },
  });

  await prisma.patient.upsert({
    where: { patientCode: `CLN-${currentYear}-0004` },
    update: {},
    create: {
      clinicId: clinic.id,
      patientCode: `CLN-${currentYear}-0004`,
      fullName: 'Aarav Deshmukh',
      dateOfBirth: new Date('2018-02-11'),
      gender: Gender.MALE,
      phone: '+919845011223',
      relationToPrimary: RelationToPrimary.CHILD,
      portalEnabled: true,
      address: '18 Indiranagar 2nd Stage, Bengaluru',
      bloodGroup: BloodGroup.O_POS,
    },
  });

  // Sample today's appointment + NotificationLog for testing Live Tracker
  const firstDoctor = await prisma.doctorProfile.findFirst({ where: { clinicId: clinic.id } });
  if (firstDoctor) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const existingAppt = await prisma.appointment.findFirst({
      where: { patientId: rohan.id, appointmentDate: todayDate, deletedAt: null },
    });

    if (!existingAppt) {
      const scheduledAt = new Date(`${todayStr}T10:30:00.000Z`);
      const activeSlotKey = `${firstDoctor.id}_${scheduledAt.toISOString()}`;
      const slotTaken = await prisma.appointment.findUnique({ where: { activeSlotKey } });

      if (!slotTaken) {
        const appt = await prisma.appointment.create({
          data: {
            clinicId: clinic.id,
            patientId: rohan.id,
            doctorId: firstDoctor.id,
            appointmentDate: todayDate,
            startTime: '10:30',
            endTime: '10:45',
            scheduledAt,
            slotDurationMins: firstDoctor.slotDurationMins,
            activeSlotKey,
            type: AppointmentType.BOOKED,
            status: AppointmentStatus.WAITING,
            tokenNumber: 1,
            tokenDisplay: 'T-001',
            chiefComplaint: 'Routine diabetes & BP follow-up',
            checkedInAt: new Date(),
          },
        });

        await prisma.queueTokenSequence.upsert({
          where: { clinicId_queueDate: { clinicId: clinic.id, queueDate: todayDate } },
          update: { lastToken: 1 },
          create: { clinicId: clinic.id, queueDate: todayDate, lastToken: 1 },
        });

        await prisma.notificationLog.create({
          data: {
            clinicId: clinic.id,
            patientId: rohan.id,
            appointmentId: appt.id,
            channel: NotificationChannel.WHATSAPP,
            templateType: 'APPOINTMENT_CONFIRMATION',
            status: NotificationStatus.SENT,
            payload: {
              trackingToken: appt.publicTrackingToken,
              tokenDisplay: appt.tokenDisplay,
            },
            sentAt: new Date(),
          },
        });

        console.log(`Sample live tracking token: ${appt.publicTrackingToken}`);
      }
    }
  }

  // 8. Seed dev OTP verification record (OTP: 123456 for +919845011223 valid 24h)
  const devOtpHash = crypto.createHash('sha256').update('123456').digest('hex');
  await prisma.otpVerification.create({
    data: {
      phone: '+919845011223',
      otpHash: devOtpHash,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Error seeding database:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
