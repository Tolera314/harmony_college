-- CreateTable
CREATE TABLE "attendance_closed_days" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "departmentId" TEXT,
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_closed_days_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_closed_days_date_idx" ON "attendance_closed_days"("date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_closed_days_date_departmentId_key" ON "attendance_closed_days"("date", "departmentId");

-- AddForeignKey
ALTER TABLE "attendance_closed_days" ADD CONSTRAINT "attendance_closed_days_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_closed_days" ADD CONSTRAINT "attendance_closed_days_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Postgres treats NULLs as distinct in a UNIQUE index, so add one partial
-- index to allow only one college-wide (departmentId IS NULL) row per date.
CREATE UNIQUE INDEX "attendance_closed_days_date_college_key" ON "attendance_closed_days"("date") WHERE "departmentId" IS NULL;
