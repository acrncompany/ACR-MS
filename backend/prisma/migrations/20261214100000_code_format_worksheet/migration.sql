-- Work sheets get their own configurable code kind (Work No.).
ALTER TABLE "code_formats" DROP CONSTRAINT "code_formats_kind_check";
ALTER TABLE "code_formats" ADD CONSTRAINT "code_formats_kind_check"
  CHECK ("kind" IN ('employee', 'client', 'organisationType', 'work',
                    'hrDepartment', 'hrDesignation', 'hrPerson', 'worksheet'));
