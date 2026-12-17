-- Platform users sign in with a USERNAME (or their email, which becomes optional).
-- Existing rows get a username from the local part of their email (a-z 0-9 . _ - only, at least
-- 3 characters, "-2", "-3"... on a clash), so nobody is locked out; they can keep using the email.
BEGIN;

ALTER TABLE "platform_users" ADD COLUMN "username" TEXT;

WITH base AS (
  SELECT "id", "createdAt",
         CASE
           WHEN length(b) >= 3 THEN b
           ELSE 'admin'
         END AS b
  FROM (
    SELECT "id", "createdAt",
           left(regexp_replace(lower(split_part("email", '@', 1)), '[^a-z0-9._-]', '', 'g'), 56) AS b
    FROM "platform_users"
  ) raw
), numbered AS (
  SELECT "id", b, row_number() OVER (PARTITION BY b ORDER BY "createdAt", "id") AS n FROM base
)
UPDATE "platform_users" p
SET "username" = CASE WHEN n.n = 1 THEN n.b ELSE n.b || '-' || n.n END
FROM numbered n
WHERE p."id" = n."id";

ALTER TABLE "platform_users" ALTER COLUMN "username" SET NOT NULL;
ALTER TABLE "platform_users" ALTER COLUMN "email" DROP NOT NULL;

CREATE UNIQUE INDEX "platform_users_username_key" ON "platform_users"("username");

-- Lower case, no "@" (an email is told apart by its "@" at sign-in), 3-64 characters.
ALTER TABLE "platform_users" ADD CONSTRAINT "platform_users_username_check"
  CHECK ("username" ~ '^[a-z0-9._-]{3,64}$');

COMMIT;
