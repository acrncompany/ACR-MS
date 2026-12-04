-- Login headings of the "Others" credentials ("*.title") are plain text, like user IDs.
ALTER TABLE "client_credentials" DROP CONSTRAINT "client_credentials_one_form_chk";
ALTER TABLE "client_credentials" ADD CONSTRAINT "client_credentials_one_form_chk" CHECK (
  (
    "plainValue" IS NOT NULL
    AND "ciphertext" IS NULL AND "iv" IS NULL AND "authTag" IS NULL AND "keyId" IS NULL
    AND ("field" LIKE '%.id' OR "field" LIKE '%.title' OR "field" = 'incomeTax.pan')
  ) OR (
    "plainValue" IS NULL
    AND "ciphertext" IS NOT NULL AND "iv" IS NOT NULL AND "authTag" IS NOT NULL AND "keyId" IS NOT NULL
  )
);
