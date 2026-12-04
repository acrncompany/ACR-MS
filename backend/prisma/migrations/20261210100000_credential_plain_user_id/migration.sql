-- User IDs / PANs are stored in plain text (an ID is not a secret); passwords stay encrypted.
-- Exactly one form per row. Existing encrypted ID rows stay valid and are decrypted for display
-- until the ID is saved again (then it becomes plain).
ALTER TABLE "client_credentials" ALTER COLUMN "ciphertext" DROP NOT NULL;
ALTER TABLE "client_credentials" ALTER COLUMN "iv" DROP NOT NULL;
ALTER TABLE "client_credentials" ALTER COLUMN "authTag" DROP NOT NULL;
ALTER TABLE "client_credentials" ALTER COLUMN "keyId" DROP NOT NULL;
ALTER TABLE "client_credentials" ADD COLUMN "plainValue" TEXT;

ALTER TABLE "client_credentials" ADD CONSTRAINT "client_credentials_one_form_chk" CHECK (
  (
    "plainValue" IS NOT NULL
    AND "ciphertext" IS NULL AND "iv" IS NULL AND "authTag" IS NULL AND "keyId" IS NULL
    AND ("field" LIKE '%.id' OR "field" = 'incomeTax.pan')
  ) OR (
    "plainValue" IS NULL
    AND "ciphertext" IS NOT NULL AND "iv" IS NOT NULL AND "authTag" IS NOT NULL AND "keyId" IS NOT NULL
  )
);
