-- Client address detail: district, PIN, state, country and landmark (all optional).
ALTER TABLE "clients" ADD COLUMN "district" TEXT;
ALTER TABLE "clients" ADD COLUMN "pinCode" TEXT;
ALTER TABLE "clients" ADD COLUMN "state" TEXT;
ALTER TABLE "clients" ADD COLUMN "country" TEXT;
ALTER TABLE "clients" ADD COLUMN "landmark" TEXT;
