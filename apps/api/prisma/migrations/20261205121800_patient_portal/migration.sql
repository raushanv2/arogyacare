-- CreateEnum
CREATE TYPE "RelationToPrimary" AS ENUM ('SELF', 'SPOUSE', 'CHILD', 'PARENT', 'OTHER');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('WHATSAPP', 'SMS', 'PUSH');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN "public_tracking_token" UUID NOT NULL DEFAULT gen_random_uuid(),
ALTER COLUMN "booked_by_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "patients" ADD COLUMN "portal_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "relation_to_primary" "RelationToPrimary" NOT NULL DEFAULT 'SELF';

-- CreateTable
CREATE TABLE "otp_verifications" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "otp_hash" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" UUID NOT NULL,
    "clinic_id" UUID,
    "patient_id" UUID NOT NULL,
    "appointment_id" UUID,
    "channel" "NotificationChannel" NOT NULL,
    "template_type" VARCHAR(80) NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL DEFAULT '{}',
    "error_message" VARCHAR(500),
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "otp_verifications_phone_created_at_idx" ON "otp_verifications"("phone", "created_at" DESC);

-- CreateIndex
CREATE INDEX "otp_verifications_expires_at_idx" ON "otp_verifications"("expires_at");

-- CreateIndex
CREATE INDEX "notification_logs_patient_id_created_at_idx" ON "notification_logs"("patient_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_logs_appointment_id_channel_idx" ON "notification_logs"("appointment_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_public_tracking_token_key" ON "appointments"("public_tracking_token");

-- CreateIndex
CREATE INDEX "patients_phone_idx" ON "patients"("phone");

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
