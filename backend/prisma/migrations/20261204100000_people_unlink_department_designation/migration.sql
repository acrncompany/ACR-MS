-- Employees and articles no longer point at an HR department or designation.
-- Dropping the columns also drops their composite foreign keys and indexes.
ALTER TABLE "employees" DROP COLUMN "departmentId", DROP COLUMN "designationId";
ALTER TABLE "articles" DROP COLUMN "departmentId", DROP COLUMN "designationId";
