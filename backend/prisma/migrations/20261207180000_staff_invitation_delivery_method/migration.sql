-- CreateEnum
CREATE TYPE "InvitationDeliveryMethod" AS ENUM ('EMAIL', 'LINK');

-- AlterTable: existing invitations were all delivered by email
ALTER TABLE "StaffInvitation" ADD COLUMN "deliveryMethod" "InvitationDeliveryMethod" NOT NULL DEFAULT 'EMAIL';
