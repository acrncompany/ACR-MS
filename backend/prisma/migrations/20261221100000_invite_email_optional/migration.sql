-- Owners sign in with a username; their email is optional contact data, so an invite may have
-- no email. The lowercase CHECK on tenant_invites.email accepts NULL as it is.
ALTER TABLE "tenant_invites" ALTER COLUMN "email" DROP NOT NULL;
