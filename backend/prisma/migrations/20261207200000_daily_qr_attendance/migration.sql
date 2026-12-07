-- CreateEnum
CREATE TYPE "AttendanceQrStatus" AS ENUM ('ACTIVE', 'DEACTIVATED', 'REPLACED');

-- CreateEnum
CREATE TYPE "AttendanceCheckInResult" AS ENUM ('ACCEPTED', 'REJECTED');

-- AlterTable
ALTER TABLE "StudentRecord" ADD COLUMN     "attendance" INTEGER;

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "instructorId" TEXT,
    "date" DATE NOT NULL,
    "sessionId" TEXT NOT NULL DEFAULT '',
    "status" "AttendanceStatus" NOT NULL,
    "method" "AttendanceMethod" NOT NULL,
    "checkedInAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "radiusM" INTEGER NOT NULL DEFAULT 100,
    "maxAccuracyM" INTEGER NOT NULL DEFAULT 50,
    "maxLocationAgeS" INTEGER NOT NULL DEFAULT 60,
    "timezone" TEXT NOT NULL,
    "checkInOpens" TEXT NOT NULL DEFAULT '06:00',
    "checkInCloses" TEXT NOT NULL DEFAULT '18:00',
    "lateAfter" TEXT DEFAULT '08:45',
    "checkInDays" JSONB NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_qr_codes" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" "AttendanceQrStatus" NOT NULL DEFAULT 'ACTIVE',
    "activeSlot" INTEGER,
    "createdById" TEXT NOT NULL,
    "deactivatedById" TEXT,
    "deactivatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_qr_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_check_ins" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "studentId" TEXT,
    "qrCodeId" TEXT,
    "attendanceRecordId" TEXT,
    "result" "AttendanceCheckInResult" NOT NULL,
    "reason" TEXT,
    "message" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "accuracyM" DOUBLE PRECISION,
    "distanceM" DOUBLE PRECISION,
    "locationAt" TIMESTAMP(3),
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_records_date_idx" ON "attendance_records"("date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_studentId_date_sessionId_key" ON "attendance_records"("studentId", "date", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_qr_codes_tokenHash_key" ON "attendance_qr_codes"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_qr_codes_activeSlot_key" ON "attendance_qr_codes"("activeSlot");

-- CreateIndex
CREATE INDEX "attendance_qr_codes_status_idx" ON "attendance_qr_codes"("status");

-- CreateIndex
CREATE INDEX "attendance_check_ins_createdAt_idx" ON "attendance_check_ins"("createdAt");

-- CreateIndex
CREATE INDEX "attendance_check_ins_userId_createdAt_idx" ON "attendance_check_ins"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "attendance_check_ins_qrCodeId_idx" ON "attendance_check_ins"("qrCodeId");

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_qr_codes" ADD CONSTRAINT "attendance_qr_codes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_qr_codes" ADD CONSTRAINT "attendance_qr_codes_deactivatedById_fkey" FOREIGN KEY ("deactivatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_check_ins" ADD CONSTRAINT "attendance_check_ins_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_check_ins" ADD CONSTRAINT "attendance_check_ins_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_check_ins" ADD CONSTRAINT "attendance_check_ins_qrCodeId_fkey" FOREIGN KEY ("qrCodeId") REFERENCES "attendance_qr_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_check_ins" ADD CONSTRAINT "attendance_check_ins_attendanceRecordId_fkey" FOREIGN KEY ("attendanceRecordId") REFERENCES "attendance_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- active_slot is 1 on the single active code and NULL everywhere else; with the
-- UNIQUE index above, the database itself guarantees at most one active code.
ALTER TABLE "attendance_qr_codes" ADD CONSTRAINT "attendance_qr_codes_active_slot_check" CHECK ("activeSlot" IS NULL OR "activeSlot" = 1);

-- The single settings row (id = 1). Location starts unset, so check-in stays
-- closed until an admin configures it. Time zone / class days are this
-- organisation's defaults and can be changed in the admin panel.
INSERT INTO "attendance_settings" ("id", "timezone", "checkInDays", "updatedAt")
VALUES (1, 'Africa/Addis_Ababa', '[1,2,3,4,5,6]', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
