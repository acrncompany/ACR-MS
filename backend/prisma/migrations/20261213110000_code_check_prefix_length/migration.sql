-- The default HR prefix is the tenant slug (up to 10 characters) plus "-", i.e. up to 11 characters.
-- A custom prefix (code_formats) is at most 10, so 11 covers both.
ALTER TABLE "users" DROP CONSTRAINT "users_employeeCode_format_check";
ALTER TABLE "users" ADD CONSTRAINT "users_employeeCode_format_check"
  CHECK ("employeeCode" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "clients" DROP CONSTRAINT "clients_clientCode_format_check";
ALTER TABLE "clients" ADD CONSTRAINT "clients_clientCode_format_check"
  CHECK ("clientCode" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "organisation_types" DROP CONSTRAINT "organisation_types_code_format_check";
ALTER TABLE "organisation_types" ADD CONSTRAINT "organisation_types_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "compliance_laws" DROP CONSTRAINT "compliance_laws_code_format_check";
ALTER TABLE "compliance_laws" ADD CONSTRAINT "compliance_laws_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "departments" DROP CONSTRAINT "departments_code_format_check";
ALTER TABLE "departments" ADD CONSTRAINT "departments_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "designations" DROP CONSTRAINT "designations_code_format_check";
ALTER TABLE "designations" ADD CONSTRAINT "designations_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "employees" DROP CONSTRAINT "employees_code_format_check";
ALTER TABLE "employees" ADD CONSTRAINT "employees_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
ALTER TABLE "articles" DROP CONSTRAINT "articles_code_format_check";
ALTER TABLE "articles" ADD CONSTRAINT "articles_code_format_check"
  CHECK ("code" ~ '^[A-Z0-9_-]{0,11}[0-9]+$');
