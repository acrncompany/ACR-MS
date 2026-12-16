-- PIN codes are numbers: keep the digits of what was typed, empty becomes NULL.
ALTER TABLE "clients" ALTER COLUMN "pinCode" TYPE INTEGER
  USING NULLIF(regexp_replace("pinCode", '[^0-9]', '', 'g'), '')::INTEGER;

ALTER TABLE "employees" ALTER COLUMN "pinCode" DROP DEFAULT;
ALTER TABLE "employees" ALTER COLUMN "pinCode" DROP NOT NULL;
ALTER TABLE "employees" ALTER COLUMN "pinCode" TYPE INTEGER
  USING NULLIF(regexp_replace("pinCode", '[^0-9]', '', 'g'), '')::INTEGER;

ALTER TABLE "articles" ALTER COLUMN "pinCode" DROP DEFAULT;
ALTER TABLE "articles" ALTER COLUMN "pinCode" DROP NOT NULL;
ALTER TABLE "articles" ALTER COLUMN "pinCode" TYPE INTEGER
  USING NULLIF(regexp_replace("pinCode", '[^0-9]', '', 'g'), '')::INTEGER;
