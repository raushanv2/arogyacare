-- CreateEnum
CREATE TYPE "WhatsappDeliveryStatus" AS ENUM ('NOT_SENT', 'QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- AlterTable
ALTER TABLE "notification_logs" ADD COLUMN "delivered_at" TIMESTAMP(3),
ADD COLUMN "external_message_id" VARCHAR(180),
ADD COLUMN "read_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "patients" ADD COLUMN "last_whatsapp_inbound_at" TIMESTAMP(3),
ADD COLUMN "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "prescriptions" ADD COLUMN "delivered_at" TIMESTAMP(3),
ADD COLUMN "delivery_error" VARCHAR(500),
ADD COLUMN "delivery_status" "WhatsappDeliveryStatus" NOT NULL DEFAULT 'NOT_SENT',
ADD COLUMN "pdf_storage_key" VARCHAR(500),
ADD COLUMN "pdf_url" VARCHAR(1000),
ADD COLUMN "read_at" TIMESTAMP(3),
ADD COLUMN "sent_at" TIMESTAMP(3),
ADD COLUMN "sent_by_user_id" UUID,
ADD COLUMN "whatsapp_media_id" VARCHAR(128),
ADD COLUMN "whatsapp_media_uploaded_at" TIMESTAMP(3),
ADD COLUMN "whatsapp_message_id" VARCHAR(180);

-- CreateIndex
CREATE INDEX "notification_logs_external_message_id_idx" ON "notification_logs"("external_message_id");

-- CreateIndex
CREATE INDEX "prescriptions_whatsapp_message_id_idx" ON "prescriptions"("whatsapp_message_id");
