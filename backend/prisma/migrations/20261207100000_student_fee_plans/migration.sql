-- Student fee plans: program monthly fee settings, one-off program fees, and receipt-based fee payments
CREATE SEQUENCE IF NOT EXISTS "fee_payment_seq";

-- AlterTable
ALTER TABLE "Program" ADD COLUMN     "feeDueDay" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "feeMonths" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "monthlyFee" INTEGER;

-- AlterTable
ALTER TABLE "StudentRecord" ADD COLUMN     "feeBalance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "feeStatus" TEXT NOT NULL DEFAULT 'Pending';

-- CreateTable
CREATE TABLE "ProgramFee" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "amount" INTEGER NOT NULL,
    "dueDays" INTEGER,
    "dueDate" DATE,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgramFee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeePayment" (
    "id" TEXT NOT NULL DEFAULT ('FEE-'::text || lpad((nextval('fee_payment_seq'::regclass))::text, 4, '0'::text)),
    "studentRecordId" TEXT NOT NULL,
    "programId" TEXT,
    "month" CHAR(7),
    "programFeeId" TEXT,
    "feeName" VARCHAR(80),
    "dueDate" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending Verification',
    "receiptPath" TEXT NOT NULL,
    "receiptName" TEXT,
    "receiptMime" TEXT,
    "paymentMethod" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "rejectionReason" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProgramFee_programId_idx" ON "ProgramFee"("programId");

-- CreateIndex
CREATE INDEX "FeePayment_status_idx" ON "FeePayment"("status");

-- CreateIndex
CREATE INDEX "FeePayment_programId_idx" ON "FeePayment"("programId");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_studentRecordId_month_key" ON "FeePayment"("studentRecordId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_studentRecordId_programFeeId_key" ON "FeePayment"("studentRecordId", "programFeeId");

-- AddForeignKey
ALTER TABLE "ProgramFee" ADD CONSTRAINT "ProgramFee_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_studentRecordId_fkey" FOREIGN KEY ("studentRecordId") REFERENCES "StudentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_programFeeId_fkey" FOREIGN KEY ("programFeeId") REFERENCES "ProgramFee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

