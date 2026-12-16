-- Contact details: the DIN column is replaced by the contact person's designation.
ALTER TABLE "client_directors" DROP COLUMN "din";
ALTER TABLE "client_directors" ADD COLUMN "designation" TEXT;
