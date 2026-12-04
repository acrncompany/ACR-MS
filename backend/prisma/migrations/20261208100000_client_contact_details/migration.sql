-- Directors / partners become "Contact details": the phone is a mobile number and KYC status is gone.
ALTER TABLE "client_directors" RENAME COLUMN "phone" TO "mobile";
ALTER TABLE "client_directors" DROP COLUMN "kycStatus";
DROP TYPE "KycStatus";
