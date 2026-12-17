# ACR-MS

Production-grade multi-tenant ERP (ERPNext-style). ACR Company is Tenant #1; the product will be
sold to other companies with branches across countries.

## Layout

```
backend/    NestJS + Prisma + PostgreSQL
  src/core/                 config (Zod env), errors, logging, utils, tenant context, database
  src/modules/<module>/     domain/ (entities, repository interfaces, use cases)
                            data/ (Prisma repository implementations)
                            presentation/ (controllers, DTOs, guards)
  prisma/schema/            base.prisma, models/*.model.prisma, enums/*.enum.prisma
frontend/   Angular (standalone, SCSS, Angular Material + AG Grid Community)
  src/app/core/             guards, interceptors, global services, runtime config
  src/app/shared/           shared UI components, pipes
  src/app/features/<f>/     domain/ (models, interfaces), data/ (API repos), presentation/
  platform/src/app/         the platform (super admin) app: core/ (auth, layout), features/
                            (auth, tenants, audit), shared/; second Angular project `platform`
```

## TESTING MODE - turn off before real data

Two env switches exist ONLY to make testing easy; both are OFF by default and must be off (or
removed) before any real firm's data goes in:

- `PASSWORD_POLICY=relaxed` (default `strict`): any password of 6+ characters is accepted for
  tenant AND platform users (create-admin, invite accept, change password, staff create, resets,
  seed). One switch in `modules/auth/domain/password-policy.ts` (`activePasswordPolicy()`, read
  from the environment so the API, CLI and seed agree); the backend logs a WARNING at startup
  while it is on. Both apps read the active rules from the public
  `GET /api/v1/auth/password-policy` and `GET /platform-api/v1/auth/password-policy` (shared
  frontend `PasswordPolicyService`, `src/app/core/http`), so no code changes are needed to flip it.
- `SEED_PLATFORM_ADMIN=true`: the global seed upserts ONE platform admin
  (`SEED_PLATFORM_ADMIN_USERNAME` default `admin`, `SEED_PLATFORM_ADMIN_PASSWORD` default
  `admin@123`, `SEED_PLATFORM_ADMIN_NAME` default `Administrator`; `mustChangePassword` false; an
  existing one gets its password/name reset, is unlocked and its sessions revoked; audited
  `platform.user.seed`; `core/database/seed/seed-platform-admin.ts`). The password must pass the
  active policy, so `admin@123` needs `PASSWORD_POLICY=relaxed`. The compose `migrate` service
  reads these from `backend/.env`.

Before real data: `PASSWORD_POLICY=strict`, `SEED_PLATFORM_ADMIN=false`, then change (or
deactivate) the seeded admin's password with a strong one.

## Non-negotiable rules

- Follow the folder structure above.
- `tenantId` on every business table, plus `branchId` when the record belongs to a branch
  (UUID `id`, indexed `tenantId`, `createdAt`, `createdBy`, `updatedAt`, `deletedAt`). Never accept
  `tenantId` from a request body or params. See "Database rules" below.
- Never query without tenant scope. Use only the tenant-aware `PrismaService` (`client` for single
  queries, `tx(fn)` for atomic multi-statement work and for raw SQL). `PrismaClient` is never used
  directly outside `core/database` (the global seed lives there too: `core/database/seed`).
  `SystemPrismaService` (no tenant context) is allowed only in the tenant and platform modules.
- The `Tenant` model and the global reference tables are excluded from auto-scoping. Resolve the
  tenant (the Firm ID typed at sign-in, via the `resolve_tenant_by_firm_code` SQL function) BEFORE
  looking up a user at login.
- Users sign in with a USERNAME, unique per tenant among non-deleted users, stored trimmed and lower
  case (`users_username_check`, partial `@@unique([tenantId, username])`), so it matches in any case.
  Email is optional contact data (still unique per tenant when set) and NEVER a sign-in name.
  A login may be linked to ONE People person: an employee (`users.employeeId`) OR a CA/CMA
  article (`users.articleId`); composite FKs, partial uniques, CHECK `users_one_person_check`
  (never both; 400). The Admin "Add user" dialog (two columns) asks People (Employee / CA / CMA,
  lists from `GET /hr/employees|articles|cma/options`), then the person, and the admin types the
  username, password, email, phone and position. Date of birth, date of joining and address are
  copied from the People record when not sent; for Board/GM (`seesAll`) an omitted `managerId`
  becomes the active login of the person's People reporting manager (none = null); everyone
  else's new people still report to the creator. Edit keeps all fields. The API still defaults the username to the person's code in lower case
  (acr-0002); without a link the username is required (400 `USERNAME_REQUIRED`). A username
  shaped like a People code is refused unless it is the linked person's own code
  (`modules/user/domain/username.ts`). A person with a login cannot be hard-deleted (409
  `HAS_LOGIN`). Admins change the username with `PATCH /users/:id/username` (`users.edit`, manageable people only, never yourself, audited
  `user.username.change` with before/after). Logins have no code series of their own (the old
  `users.employeeCode` / EMP- series was removed). An employee does not need a login.
- `Decimal` for money, UTC for dates.
- Accounting entries are immutable; corrections are made with reversal entries.
- No hardcoded URLs, secrets, company names, currency or tax rates. Branding and locale come from
  runtime config (`public/assets/config.json`).
- Store file storage keys in the DB, never full URLs.
- No cross-module DB access in the backend; call the other module's exported use case instead.
  ONE documented exception: tenant administration in `modules/tenant` (`TenantProvisioningService`,
  `PrismaTenantAdminRepository`) writes the bootstrap rows of other modules (roles, org chart,
  company/branch, owner user, invites) and revokes a tenant's sessions on suspend/cancel, because
  each of those must happen in ONE transaction.
- Platform (super admin) app (`modules/platform`, API `/platform-api/v1/...` OUTSIDE the `/api`
  prefix, answering only when the request Host, and the Origin when sent, match `PLATFORM_ORIGIN`,
  e.g. `http://platform.localhost:4301`; `X-Forwarded-Host` is never read): fully
  separate from the tenant API. Own JWT (`PLATFORM_JWT_SECRET`, must differ from `JWT_SECRET`;
  audience `acrms-platform`; tenant tokens carry `acrms-tenant`), own refresh cookie
  (`PLATFORM_REFRESH_COOKIE_NAME`, path `/platform-api/v1/auth`), own `platform_sessions`
  (same rotation/reuse design), lockout, CSRF header and forced password change; session limits
  from `PLATFORM_REFRESH_TOKEN_DAYS` / `PLATFORM_SESSION_MAX_DAYS` / `PLATFORM_IDLE_TIMEOUT_MINUTES`.
  Platform users sign in with a USERNAME (`platform_users.username`, lower case, unique, CHECK
  `^[a-z0-9._-]{3,64}$`, no "@") or their email (optional, unique when set) in the ONE "Username"
  field (`POST /platform-api/v1/auth/login {username, password}`; a value with "@" is looked up
  as an email, otherwise as a username).
  Every platform controller uses `@PlatformRoute()` (tenant guards and the tenant middleware skip it;
  platform host + platform token guards run; missing it fails closed). Every platform action writes
  `platform_audit_logs`, inside the same transaction as the tenant change (the tenant module's
  write use cases take an in-transaction audit hook). Every platform user is a super admin.
  The first one is created with `npm run platform:create-admin` (backend, interactive: name,
  username, optional email, password; on the server `docker compose --profile app exec -it backend
  node dist/cli/create-platform-admin.js`), or, in TESTING MODE only, by the global seed with
  `SEED_PLATFORM_ADMIN=true` (see "TESTING MODE" above).
  Platform UI: the second Angular project `platform` (`frontend/platform/src`, `npm run
  start:platform`, http://platform.localhost:4301, proxies `/platform-api` with `changeOrigin`
  false so the Host still matches `PLATFORM_ORIGIN`; own `platform/public/assets/config.json`).
  Access token in memory only, refresh cookie + CSRF header, forced password change. Screens: sign
  in, change password, tenants list, create tenant (full page; the invite link is shown ONCE),
  tenant detail (Overview with suspend/reactivate/cancel and resend invite, Settings with the
  `version` lock and a `STALE_TENANT` reload banner, Audit) and the platform-wide Audit log
  (`GET /platform-api/v1/audit?tenantId&actorId&action&page&pageSize`, newest first, max 200 per
  page; `GET /platform-api/v1/audit/filters` gives actions and admins; tenant names come from the
  SECURITY DEFINER `platform_tenant_labels(uuid[])`, because `tenants` has RLS). It reuses
  `src/styles.scss`, the shared components and core config/http/theme of the tenant app; ESLint
  forbids `src/**` importing `platform/src/**` and `platform/src/**` importing tenant features,
  `core/auth` or `core/layout` (except `dialog-chrome`). Both apps share the icon font
  (`npm run icons` scans both).
- Tenants are created ONLY by the platform app (`POST /platform-api/v1/tenants`), never by a seed
  (the DEV-ONLY `npm run dev:demo-tenant` calls the same `TenantProvisioningService`).
  `TenantProvisioningService` does it in ONE transaction (any error rolls back every row): tenant
  row (app.tenant_id set to the new id first), settings, default roles + permissions, org
  departments/positions, organisation types, Works, code counters (no `code_formats` row: every kind starts at
  the default, clients CLI-, and the tenant admin changes it in Settings > Format Config; the people
  prefix is `tenants.employeeCodePrefix`), company + first
  branch, the owner user (BOARD position and role, the username typed in the form, optional
  email, NO password, NO People record: creating one would issue the first people code and lock
  the prefix) and a 72h `tenant_invites` row, plus `tenant.provisioned` (tenant audit)
  and `platform.tenant.create`. Tenant defaults live in `modules/tenant/domain/tenant-defaults.ts`.
  The invite link (`APP_URL/accept-invite#<token>`, token in the URL FRAGMENT) is returned ONCE;
  only its SHA-256 is stored. The owner sets a password on the tenant app's public
  `/accept-invite` page (`POST /api/v1/auth/invite/inspect|accept`, CSRF header, single use,
  expiry, password policy; the tenant comes from the token via the SECURITY DEFINER
  `invite_tenant_by_token_hash`; inspect also returns the Firm ID and the username to sign in with). Resend revokes the open invites (409 once the owner has a
  password). Sign-in is allowed for ACTIVE, and TRIAL until `trialEndsAt` (login lookup AND the
  per-request session check; a refresh of a blocked tenant revokes that session); suspend/cancel
  (reason required) revoke all the tenant's sessions in the same transaction and keep the data;
  reactivate sets ACTIVE. Settings edits (`PUT /platform-api/v1/tenants/:id/settings`) carry the
  tenant's integer `version` (optimistic lock: `UPDATE ... WHERE id AND version`, `+1` on every
  save, 409 `STALE_TENANT` when someone saved in between; never compare timestamps).
- ONE shared UI, STRICT (the owner must never repeat a UI change page by page): every repeated or common piece of UI is a shared component or a global style, used everywhere; a UI change is made in that ONE place and applies to every page. NEVER copy styles, spacing, button/field/tab markup or CSS into a feature or page; if something is missing, ADD it to the shared piece (a new input or variant) instead of overriding it locally. Before writing UI, look for the shared piece below; before finishing, grep that no page re-implements it. The shared pieces: `app-data-page` (every listing: summary cards, search, filters, action buttons, grid, pager); `app-shell` (sidebar, top bar, user menu and footer of BOTH apps; each app gives its nav, user and menu actions through `ShellContext`: `TenantShellContext`, `PlatformShellContext`); `app-hub-shell` (every horizontal tab bar: Masters, People, Administration, the platform tenant detail; the hub page host needs `flex: 1 1 0`); `app-page-header` (title bar with action buttons; the only place that sets its gap and square buttons); `app-form-actions` (Cancel/Save in the header of every full-page form); `app-dialog-actions` (Cancel/Save footer of every dialog form, `<mat-dialog-content class="fields">` for the body); `app-filter-select` / `app-filter-search`; `app-kpi-card`; `app-empty-state` (no data / no backend yet); full-page forms put `host: { class: 'form-page' }` and use `.form/.card/.grid/.span-2/.span-3/.problems/.hint/.error`; form fields, labels, button sizes, square corners and spacing live in `frontend/src/styles.scss`. Page-level styles may only hold layout that is truly unique to that page.
- Frontend: features talk to abstract repositories in `domain/`, bound to their API implementation
  in the feature's `*.providers.ts` (`{ provide: XRepository, useClass: ApiXRepository }`).
- NO mock data anywhere in the frontend (no mock repositories, stores, sample rows, `realFeatures` or "Mock data" chip; all removed). A part of the app without a backend yet (Dashboard key figures, HR attendance and leave) shows the shared `app-empty-state` (icon, title, message), never fake data. A new feature gets its repository only when its backend exists.
- UI uses Angular Material + AG Grid Community only. Do not add any commercially licensed UI library without approval. Never use deprecated APIs.
- Icons: Material Symbols, Rounded style only, served from the committed subset font `frontend/src/fonts/material-symbols-rounded-subset.woff2` (`src/icons.css`). After adding an icon name, run `npm run icons` in `frontend/` (needs Python + `pip install fonttools brotli`) and commit the regenerated font. Register only the AG Grid modules actually used (no `AllCommunityModule`).
- Square corners: every new border, card, tile, input, dropdown panel and button uses `border-radius: 0` (no rounded corners; only pill badges/chips may stay round). Do not use `--mat-sys-corner-*` for containers. EVERY button (any `mat-*-button`, in pages, dialogs, forms, any new one) has `border-radius: 0`, no exceptions; use the global button styles in `styles.scss`, never a local radius. Primary actions are solid (`mat-flat-button`, green brand colour).
- Theme via Material 3 tokens (`--mat-sys-*`); never hardcode colours in components. Tenant branding = CSS variable overrides from `config.json` (`branding.cssVariables`).
- Charts: use the shared `app-chart` (ECharts, only the needed chart types registered) and read colours via `readChartColors()`; use `app-sparkline` for trend lines. Do not add another charting library.
- Frontend permission checks are for UX only; the backend must enforce every permission and the hierarchy visibility rules.
- Reporting hierarchy: Board > General Manager > {Operations Manager > Finance Officer / Team Lead > Finance Executive / Team Member; HR; BDE; Customer Care; Finance / Accounting}. Board and GM (`seesAll` on their position) see every record; everyone else sees themselves and their subtree (people who report to them, directly or indirectly). A user may create users only in the position directly below their own (a Team Lead creates Team Members only; Board/GM may create in any position and choose the manager) and may manage only people below them, never themselves; moving people between positions or managers needs `seesAll` AND the `position.move` permission. The BACKEND enforces all of this on every user, position and department endpoint (`modules/staff`, `modules/organization`); the UI only mirrors it.
- Work sheets (digitized "Work / Compliance Sheet", `features/worksheets`): a stage-based workflow whose stages, order, allowed permission and transitions come from the workflow config in `backend/src/modules/worksheets/domain/workflow.config.ts` (served by `GET /worksheets/workflow`; assignment slots pick candidates by position code: ops = OPS_MGR, tl = FIN_OFFICER, tm = FIN_EXEC), never hardcoded in components or the engine. Each stage action is its own permission (`worksheet.create|assign|plan|allocate|execute|finalize|document|approve|deliver|reassign|retarget`) configured in the Roles matrix. History is append-only (rework/reject, reassign and re-target add entries with reasons; nothing is edited or deleted). The backend must apply the same visibility rules (own sheets; Team Lead = own + team; Operations Manager = all operations sheets; GM and Board = everything; Finance/Accounting = sheets they created plus all sheets in the intake and delivery stages) and re-check every transition and permission. BACKEND (`modules/worksheets`, feature key `worksheets`, no mock): tables `work_sheets` (Prisma `WorkSheet`; `code` = Work No. WS-0001... via `issueCode(tx, 'worksheet')`, permanent (trigger); `branchId` = the client's branch; lists and stamp snapshots in JSONB, money in Decimal columns `taxAmount`/`invoiceAmount`/`receiptAmount`; optimistic lock on `updatedAt`), `work_sheet_works` ("Nature of work": ONE OR MORE works of the Works master per sheet, `WorkSheet.workIds`, hard-deleted join rows, at least one required) and `work_sheet_history` (append-only: trigger + INSERT/SELECT grant only). The server runs the same engine as the UI (`domain/workflow-engine.ts`) on every request: a sheet the caller may not see answers 404; every create/save/action/reassign/re-target/credential reveal writes its history entry and an `audit_logs` row in the same transaction. Period/year and Score were removed from the sheet.
- Client portal credentials (MCA, Income Tax PAN/password/DOB, GST/KVAT id/password, PF/ESI, other id/password) belong to the CLIENT master (one set per client, shared by all its work sheets), never to a work sheet. SECURITY (implemented in `modules/credentials`): PASSWORDS are stored encrypted at field level with AES-256-GCM (USER IDS and the PAN login, i.e. fields ending in `.id` plus `incomeTax.pan`, are DELIBERATELY plain text in `client_credentials.plainValue`, shown to anyone with `clients.view` in `credentialValues` of `GET /clients/:id`; a CHECK keeps exactly one form per row; IDs saved encrypted earlier are decrypted for display until saved again), a per-tenant key derived with HKDF-SHA256 (salt = tenantId, info = key id) from `CREDENTIAL_MASTER_KEY` (env, Zod-validated, never in git; `CREDENTIAL_KEY_ID` allows key rotation); only ciphertext, iv, auth tag and `keyId` are stored (table `client_credentials`), with tenant/client/field bound as AAD. Never in plain text, never in logs (pino redaction), error messages, exports, print views or any list/detail payload; the update endpoint is write-only. The ONLY way to read one is `POST /clients/:id/credentials/reveal`: it needs `clients.reveal_credentials` (the single reveal permission) AND the user's current password, is limited to 5 attempts per minute per user (429), blocks reveal for that user for 15 minutes after 5 wrong passwords within 15 minutes (the account itself is never locked), and writes its `audit_logs` row in the SAME transaction (every reveal, denial, block and change is audited with who, which field and when; never the value). The frontend shows them masked, asks for the password before revealing, and re-masks a revealed value after 30 seconds.
- Firm ID: `tenants.firmCode` (A-Z/0-9, 3-12 chars, CHECK `tenants_firmCode_check`), unique,
  stored upper case so sign-in is case-insensitive, set in the platform's create-tenant form and
  never changed (trigger `tenants_firm_code_immutable`). There is no tenant slug any more.
  `tenants.employeeCodePrefix` (A-Z/0-9, 2-10 chars, default `ACR`) is the prefix of the People
  series (ACR-0001), set in the create-tenant form and editable in the platform settings ONLY while
  the tenant has issued no people code (no employees/articles and the `hrPerson` counter at 0;
  otherwise 409 `CODE_PREFIX_LOCKED`). It is NOT derived from the Firm ID.
- Permanent codes: every People employee/article has a code (ACR-0001...) and every client `clientCode` (CLI-0001...). Format = prefix + zero-padded number: the DEFAULT is `CODE_FORMATS` in `backend/src/core/codes/code-sequence.ts`; each tenant may change prefix and digits per kind in Settings > Format Config (table `code_formats`, `GET|PUT|DELETE /code-formats`, permissions `settings.view` / `settings.edit`, audited `code_format.update|reset`). A change affects only codes issued afterwards (the counter never resets; issued codes never change; two kinds cannot share a prefix); the frontend only displays codes. A code is unique per tenant, issued once at creation, never changed (promotion, transfer, rename, edit; a database trigger refuses it), never reused (even after deactivation or a delete of a mistaken row) and never typed in by a user. Issued ONLY by `issueCode(tx, kind)` inside the creating transaction: one atomic upsert-and-increment on `code_sequences` (`next_code_value()`), never "count + 1". The unique (tenantId, code) indexes are NOT partial, so a code stays reserved after a soft delete. A code MUST NOT contain department, position or level information (no "FIN-TM-01", no "L2"). Codes are searchable and shown on lists, profiles, prints and the Work Sheet header next to Work No.
- Positions and departments have their own permanent `code` (FIN_OFFICER, OPS_MGR, OPS: capital letters with "_" or "-", no digits), unique per tenant and never edited after creation, naming the ROLE/DEPARTMENT, not the person. `Position.designationCode` (TM, TL, TD, AD, GM, P1) is the CEO's short label: display only, never used for the hierarchy (that comes from `parentPositionId` / `managerId`, with cycle prevention in the use case AND a database trigger). Only labels the CEO confirmed are set (GM, Finance Officer = TL, Finance Executive = TM); the rest stay null until he confirms. Positions and departments are created and edited, never deleted; `seesAll`/`allBranches` are never settable through the API.
- Staff (the `users` API, `modules/staff`) and clients are deactivated, never deleted, once they have history. The SERVER decides: `DELETE /users/:id` answers 409 `HAS_HISTORY` with a clear message when the person manages someone, is linked to clients, is on work sheets (created, assigned or edited one) or appears in the audit log as an actor; only a row created by mistake is (soft) deleted and its code is not reused. Clients have no delete at all. Deactivating or deleting a user revokes all their sessions in the SAME transaction as the status change and its audit row (one rollback for all three; forced-failure e2e tests prove it), so the per-request check, which needs an ACTIVE user, ends their sessions at once. Deactivated staff leave every "assign to" dropdown (`GET /users/assignable` lists active staff only) but stay resolvable in historical records. Use the existing user `status`; no second status field. Extra permissions: `users.deactivate`, `clients.deactivate`, `clients.reveal_credentials` (catalogue: `MODULE_EXTRA_ACTIONS`).
- Organisation type master (`features/organisation-types`, `modules/organisation-types`, Masters tab "Organisations"; table `organisation_types`, Prisma model `OrganisationType`) feeds the client form's dropdown (`GET /clients/reference-data`). Permanent `code` ORG-0001... issued by `issueCode(tx, 'organisationType')`; the user types only the name, the server derives `key` (slug). Permissions reuse `clients.view` / `clients.create`. Migrations are always kept as files in `prisma/migrations` and applied with `prisma migrate deploy`; never `prisma db push`.
- Works master (`features/works`, `modules/works`, Masters tab "Works"; table `compliance_laws`, Prisma model `ComplianceLaw`) is the list of laws/compliances (MCA, TDS, GST, ...) that feeds the client form's "Applicable laws" (`GET /clients/reference-data`) and the work sheet's "Nature of work" (`GET /works/options`, id/code/name; `WorkSheet.workTypeKey` holds the work's id). Same pattern as the Organisation master: permanent `code` WRK-0001... issued by `issueCode(tx, 'work')`, the user types only the name, the server derives `key` (slug, never re-derived on rename), permissions reuse `clients.view` / `clients.create`, created and renamed only (never deleted), audited in the same transaction.
- Agents master (`features/agents`, `modules/agents`, Masters tab "Agents" next to Clients; table `agents`, Prisma `Agent`, feature key `agents`, no mock) lists the people/firms who refer work to the company: name, address, phone, optional email. Permanent `code` AGT-0001... issued by `issueCode(tx, 'agent')` (configurable in Format Config), never typed in, never changed (trigger), never reused; created and edited, never deleted; permissions reuse `clients.view` / `clients.create`; every create/update audited in the same transaction. `GET /agents/options` feeds the work sheet's "Reference" field (`WorkSheet.agentId`), shown with the shared `app-search-select` (inline search + dropdown).
- HR directory (`features/hr` "Employees" hub, `modules/people`, feature key `people`, API under `/hr/departments|designations|employees`; tables `departments`, `designations`, `employees`, Prisma `Department|Designation|Employee`, one file each in `prisma/schema/models/`) is DELIBERATELY independent of the organisation hierarchy, whose tables and models carry the `Org` prefix (`org_departments`/`org_positions`, Prisma `OrgDepartment`/`OrgPosition`; staff accounts stay `users`): it feeds no permission or visibility rule. A staff login MAY be linked to one employee (`users.employeeId`, optional; see the username rule); the link gives only the default username, never permissions or visibility, and an employee with a login cannot be hard-deleted (409 `HAS_LOGIN`). A designation belongs to one department (composite FK); an employee optionally has a department and designation (the server makes them consistent: the department follows the designation, a mismatch is a 400). Permanent codes DEP-0001 / DSG-0001 and, for employees AND articles together, ONE series with the tenant prefix, e.g. ACR-0001 (prefix = `tenants.employeeCodePrefix`, `tenantCodePrefix` in `core/codes/code-sequence.ts`, `issueCode(tx, 'hrDepartment'|'hrDesignation'|'hrPerson')`; never branch, department or type, so a transfer between branches keeps the code), never typed in, never changed (trigger), never reused. Permissions reuse `hr.view` (read, dropdown `options`) / `hr.create` (add). Created only for now (no edit/delete endpoints yet); every create is audited in the same transaction. The frontend repository (`PeopleDirectoryRepository`) has no mock: `people` is always real. HR attendance and leave have no backend yet (empty states).
- People profile and Articles (HR hub is titled "People", route `/hr/people`: tabs Employees, Articles, Designations, Departments): employees and articles (`articles` table, Prisma `Article`, code shares the employee series via `issueCode(tx, 'hrPerson')`) share one profile: date of birth, gender, marital status, address (house name, post office, district, pin code, state), emergency contact, ID proof type, bank details, optional reporting manager (an active employee, composite FK), and three documents (ID proof, resume/CV, passbook copy). Creating is a full page (`person-form-page`), never a dialog. Documents: raw-body upload `POST /hr/{employees|articles}/:id/documents/:document` (max 2 MB, type checked from the first bytes, `core/storage` `FileStorage`, folder `FILE_STORAGE_DIR`), only the storage KEY plus original name/type are stored (never a URL, never returned to clients), opened through `GET .../documents/:document` with the session token (`hr.view`), uploads need `hr.create` and are audited. No edit/delete endpoints yet.
- Clients are INDIVIDUAL or CORPORATE (`clients.clientType`, chosen with radio buttons before the form, fixed after creation). Shared master in `clients` (code, branch, name, contact, PAN, laws, credentials); corporate-only data (organisation type, GSTIN, CIN/FRN, incorporation date, directors/partners) in `corporate_clients` (+ `client_directors`); individual-only data (date of birth) in `individual_clients`. The API takes a `clientType`-discriminated body and rejects the other type's fields. "Previous auditor" and the client "assigned team" (`client_team`) were removed.
- Client master (`features/clients`): list of short-form laws (MCA, TDS, GST, ...) and organisation types are data-driven (`ClientRepository.referenceData()`), never hardcoded in components. Each applicable law will later carry a recurring due-date schedule (only the selection is stored today). Dates use the shared Material date picker (`shared/utils/date-picker.ts`, dd/MM/yyyy).
- Client master VISIBILITY (to be reviewed): currently "everyone with `clients.view`, within their branches" (a client belongs to a branch; Board/GM positions with `allBranches` see all). REVIEW LATER for client confidentiality: restrict to an assigned team (the `client_team` table was removed; it would have to be re-introduced) and the hierarchy above it.
- New staff get a temporary password (the admin sets one or the server generates one, shown ONCE in the create response and never stored or logged) and `mustChangePassword = true`: until they choose their own password via `POST /auth/change-password` every other endpoint answers 403 `PASSWORD_CHANGE_REQUIRED` (only `me`, `change-password` and logout work) and the frontend sends them to `/change-password`. Password policy (enforced on the server; `PASSWORD_POLICY=strict`, the default; `relaxed` = 6+ characters only, TESTING MODE): at least 12 characters with upper and lower case, a digit and a symbol, not on the common-password denylist, not containing the username, email or name; the new password must differ from the current one and changing it ends the user's other sessions.
- Password Manager (Admin tab `/admin/passwords`, `features/admin`): staff reset = `POST /users/:id/reset-password` (`users.reset_password`, which the default HR role has; body `{ currentPassword }` of the admin; ANYONE except yourself and the people above you (your manager chain, and Board/GM positions unless you are one), active only; `GET /users/resettable` lists them; server-generated temporary password returned ONCE, `mustChangePassword`, all sessions revoked, audited `user.password.reset` in the same transaction; wrong admin password = 403 `INVALID_PASSWORD` audited `user.password.reset.denied`). Client portal credentials reuse `CredentialsCard` and the existing reveal endpoint (`clients.reveal_credentials`).
- Every create, update, deactivate, delete and credential action on clients, staff, departments and positions writes an `audit_logs` row IN THE SAME transaction as the change. Every business endpoint declares its permission with `@RequirePermission`/`@RequireAnyPermission` (global `PermissionsGuard`; the resolved `Actor` carries permissions, `seesAll` and branches) and validates input with a strict Zod DTO (unknown keys such as `clientCode`, `tenantId`, `username` on the general edit, or `employeeCode` are rejected).
- Run lint (and build) before finishing any task: `npm run lint` in `frontend/` and `backend/`.

## Authentication rules

- Tokens: the access token is a short-lived JWT (`JWT_EXPIRES_IN`, default 15m; HS256 pinned;
  claims `sub`, `tid`, `sid`) returned in the response body and kept ONLY in memory in Angular
  (`SessionService`). Never put any token in localStorage/sessionStorage. The refresh token is a
  random opaque value (not a JWT) in an httpOnly, SameSite=Strict cookie (`Secure` in production)
  with `Path=/api/v1/auth`; only its SHA-256 HASH is stored in `sessions`.
- ONE domain for every firm (`APP_URL`, e.g. https://acrms.acrandcompany.com); the host plays no
  part in tenancy. The sign-in form has Firm ID (`firmCode`), Username and Password
  (`POST /api/v1/auth/login {firmCode, username, password}`, strict: an `email` or `firmId` key is
  a 400; both names case-insensitive). The firm is found by `resolve_tenant_by_firm_code` (ACTIVE,
  or TRIAL before `trialEndsAt`), then the user by username INSIDE that tenant's context, i.e. by
  (tenantId, username). The same username in two firms is two separate accounts. Afterwards the tenant comes ONLY from the
  verified access token + its DB session row: `TenantFromTokenMiddleware` (auth module) verifies the
  token (signature, audience) and sets the tenant context from its `tid`; `JwtAuthGuard` (global; a
  route is open only with `@Public()`: login, refresh, logout, logout-all, invite, health) then
  requires the session row to be live in that tenant under RLS. The cookie endpoints find the
  tenant from the refresh-token hash (SECURITY DEFINER `session_tenant_by_refresh_hash`, tenant id
  only). Never read the tenant from a body, query, header or host (DTOs are strict: a body
  `tenantId` is a 400). The frontend remembers the last Firm ID (only that) in localStorage.
- Per-request session check: on EVERY authenticated request the guard runs one indexed query that
  requires the session to be live (not revoked, not expired), the user ACTIVE and the tenant ACTIVE
  (or TRIAL before `trialEndsAt`),
  so logout, a disabled user or a suspended tenant take effect immediately.
  `SessionRepository.findUsable` is the only place; it can move to a Redis cache later if load
  requires it (keep the same semantics: revoke must invalidate the cache entry).
- Rotation: every refresh issues a new refresh token and marks the old session revoked
  (`replacedById`). Reuse of a replaced token (or losing a parallel rotation) revokes the whole chain
  and writes an `auth.refresh.reuse` audit entry. Session limits come from `tenant_settings`:
  `refreshTokenDays` (sliding), `sessionMaxDays` (absolute, never extended), `idleTimeoutMinutes`
  (null = no idle logout; ACR). Idle is evaluated at refresh, so its granularity is the access-token
  lifetime.
- Cookie endpoints (refresh, logout, logout-all) require the custom header
  `X-Requested-With: acr-ms` (CsrfGuard) on top of SameSite=Strict.
- Login: one generic "Invalid credentials" for unknown or blocked firm, unknown username, wrong
  password, locked or disabled account; a password hash check always runs (decoy hash when there
  is no real one), so timing is similar. Unknown firm = pino warning (no tenant to audit); blocked
  firm = tenant audit `auth.login.failure` reason `tenant_blocked`. `failedLoginCount` and
  `lockedUntil` (`LOGIN_MAX_FAILURES`, `LOGIN_LOCK_MINUTES`, default 15, max 1440: a lockout is
  always time-based, never permanent); rate limits via `@nestjs/throttler`
  keyed by client IP (`THROTTLE_*`; login per IP is generous, `THROTTLE_LOGIN_LIMIT`, an office
  shares one IP) PLUS a tight per-account limit on sign-in keyed by Firm ID + username lower-cased
  (`THROTTLE_LOGIN_ACCOUNT_LIMIT`). Behind Nginx set `TRUST_PROXY=1` (one hop) so `req.ip` is the
  real client (last X-Forwarded-For hop), never 127.0.0.1; the startup log prints the setting.
- CORS allows exactly `APP_URL` and `PLATFORM_ORIGIN` (credentials on).
- Audit (`audit_logs`): `auth.login.success`, `auth.login.failure`, `auth.login.lockout`,
  `auth.refresh.reuse`, `auth.logout`, `auth.logout_all`. Never log tokens, passwords or cookies.
- Permission keys: the backend catalogue (`backend/src/modules/access/domain/permission-catalogue.ts`)
  is the single source of truth. A backend test fails if the frontend uses a key that is not in it.
  Add the key to the catalogue (and the seed roles) first.
- Frontend: `AuthService` (core/auth) does login/logout/logout-all and the silent restore at app
  start (`provideAppInitializer`: `/refresh`, then `/me`). The interceptor attaches the token, and on
  401 refreshes ONCE (parallel requests share one in-flight refresh, with a Web Lock across tabs),
  retries, and on failure clears state and goes to `/login`. Sidebar and route guards use the
  permissions from `/me`. There are no quick-login buttons and no demo users (removed).
- Dev run: the frontend serves at `http://localhost:4300` and proxies `/api` to the backend
  (same origin, so the SameSite=Strict cookie works). Production serves `/api` from the same
  domain through a reverse proxy.

## Database rules

- Global tables (no `tenantId`, no RLS, `acrms_app` has SELECT only) are ONLY: `currencies`,
  `countries`, `regions`, `districts`, `cities`, `permissions`, `plans`. Global PLATFORM tables
  (no `tenantId`, no RLS; used ONLY by the platform module) are `platform_users`,
  `platform_sessions` (SELECT/INSERT/UPDATE) and `platform_audit_logs` (append-only: trigger +
  INSERT/SELECT only). Every other table is tenant-owned (incl. `tenant_invites`: token HASH only).
- `tenants`: `acrms_app` may INSERT only with `app.tenant_id` set to the NEW tenant's id (the
  `tenant_isolation` WITH CHECK still applies; no RLS bypass). The platform's cross-tenant list goes
  through the SECURITY DEFINER function `platform_list_tenants(search, status, limit, offset)`;
  everything else it does to one tenant sets `app.tenant_id` to that tenant. Firm ID CHECK: A-Z/0-9,
  3-12 chars, immutable (trigger). Status TRIAL | ACTIVE | SUSPENDED | CANCELLED (TRIAL needs `trialEndsAt`).
  Idle timeout/session limits stay in `tenant_settings`, code prefixes in `code_formats` (People prefix: `tenants.employeeCodePrefix`).
- `users.passwordHash` is nullable (an invited owner has none yet); login treats null as
  "Invalid credentials" and still runs the hash check.
- Every tenant-owned table: `id UUID DEFAULT uuidv7()` (`@default(dbgenerated("uuidv7()"))`),
  `tenantId` (indexed), `branchId` when branch-owned, `TIMESTAMPTZ` UTC timestamps.
- Composite tenant foreign keys: every reference to another tenant-owned row is
  `(tenantId, xId) -> x(tenantId, id)` (`@relation(fields: [tenantId, xId], references:
  [tenantId, id], onDelete: Restrict, onUpdate: Restrict)`), and the target has
  `@@unique([tenantId, id])`. Never `SetNull`/`Cascade` on a composite relation (it would touch
  `tenantId`).
- Soft delete: unique constraints on tables with `deletedAt` are partial,
  `@@unique([...], where: raw("\"deletedAt\" IS NULL"))` (preview feature `partialIndexes`).
- Join tables (`role_permissions`, `user_roles`, `user_branch_access`) are hard-deleted, use normal
  UNIQUE constraints, and every add/remove writes an `audit_logs` row.
- `sessions` has no `deletedAt` (ends with `revokedAt`); only refresh-token HASHES are stored.
- `audit_logs` is append-only: no `updatedAt`/`createdBy`/`deletedAt`; a trigger blocks
  UPDATE/DELETE/TRUNCATE and `acrms_app` has INSERT/SELECT only. It will need monthly range
  partitioning on `createdAt` later because of volume (not implemented yet; the PK will then have to
  include `createdAt`).
- Row-level security on EVERY tenant-owned table (and `tenants`): `ENABLE` + `FORCE ROW LEVEL
  SECURITY` and a `tenant_isolation` policy on `"tenantId" = app_current_tenant()` (reads
  `current_setting('app.tenant_id')`). A new tenant table's migration must add RLS, the policy and
  explicit grants to `acrms_app` (no default privileges, so a missing grant fails closed).
- Two DB roles: the owner (`acrms`, superuser/BYPASSRLS) runs ONLY migrations, the global seed and the e2e fixtures via
  `MIGRATION_DATABASE_URL` (`prisma.config.ts`). The running backend uses ONLY `acrms_app`
  (`DATABASE_URL`, no SUPERUSER, no BYPASSRLS); startup fails otherwise. `PrismaService` sets
  `app.tenant_id` with `SET LOCAL` (`set_config(..., true)`) inside every transaction.
- Schema workflow: the Prisma schema is the folder `prisma/schema/` (`base.prisma`, `enums/`, `models/`). ONE model and ONE enum per file (`enums/<kebab-case-name>.enum.prisma`); models: `models/<kebab-case-name>.model.prisma` (e.g. `org-department.model.prisma`, `client-director.model.prisma`); never put two models in one file. There is no single `schema.prisma`: `prisma.config.ts` points at the folder and Prisma merges every `.prisma` file in it. To change the database, edit the models FIRST, then generate the migration with the Prisma commands (see "New migration" below) and apply it with `prisma migrate deploy`; never edit the database by hand. `prisma migrate diff --from-config-datasource --to-schema prisma/schema --script` printing "empty migration" proves the schema and the database agree.
- Anything Prisma cannot express (RLS, policies, grants, CHECKs, functions, triggers) goes in raw SQL
  in the migration: create it with `prisma migrate dev --create-only`, add the SQL, then apply.
- Atomic migrations: `prisma migrate deploy` does NOT wrap a migration in a transaction, so a
  failure halfway leaves it half-applied (this happened once with `login_identity`). Every NEW
  migration with more than one DDL/DML step starts with `BEGIN;` and ends with `COMMIT;` (a forced
  failure was verified to roll back everything). Exceptions, which must go in their own migration
  without BEGIN/COMMIT: statements PostgreSQL refuses inside a transaction (`CREATE INDEX
  CONCURRENTLY`, `ALTER TYPE ... ADD VALUE` when the new value is used in the same migration,
  `VACUUM`). Never edit an applied migration (the ones before `20261222` predate this rule): fix
  forward with a new one. Before relying on a new migration, apply all of them from zero with
  `prisma migrate deploy` on an EMPTY scratch database (`MIGRATION_DATABASE_URL` pointed at it),
  then `migrate status` and `migrate diff` must be clean.
- `npm run test:e2e` (backend) proves tenant isolation against a real database; keep it passing.
  It runs ONLY against a LOCAL database whose name ends with `_test` (`acrms_test`; URLs in
  `backend/.env.test`, see `.env.test.example`); `test/support/prepare-test-db.ts` creates,
  migrates and seeds it and every spec runs behind the same guard. Never point tests at `acrms`.
- Seeds: ONLY the global seed exists (`src/cli/seed-global.ts` -> `dist/cli/seed-global.js`, data
  in `src/core/database/seed/`): currencies, geography, permissions, plans; idempotent upserts,
  allowed in production, owner role. NO demo tenant, users, clients or employees in any seed. The
  ONLY `SEED_*` env is the TESTING-MODE `SEED_PLATFORM_ADMIN*` (one platform admin, off by
  default). Dev data only via `npm run dev:demo-tenant` (`scripts/dev/`, compiled to
  `dist-scripts/`, never shipped; refuses NODE_ENV=production, DB_TARGET=vps or a non-local host).
- Startup safety: the backend logs the database it connected to (user@host:port/db, never the
  password) and REFUSES to start when the database's migrations differ from `MIGRATIONS_DIR`
  (pending, unknown = database newer than the code, or failed), via the SECURITY DEFINER
  `app_migration_state()` (`core/database/migration-check.ts`).

## Commands

- Frontend: `cd frontend && npm install && npm start` (http://localhost:4300; proxies `/api` to the backend, port in `proxy.conf.json`). Platform app: `npm run start:platform` (http://platform.localhost:4301, proxy in `proxy.platform.conf.json`). `npm run build` builds both apps (`dist/frontend`, `dist/platform`).
- Database: `docker compose up -d` from the repo root (root `.env`: `DB_USER`, `DB_PASSWORD`,
  `DB_NAME`, `APP_DB_PASSWORD`; `docker/postgres/init/01-app-role.sh` creates `acrms_app` on an
  empty volume).
- Backend: `cd backend && npm install && cp .env.example .env && cp .env.test.example .env.test && npm run prisma:generate && npx prisma migrate deploy && npx prisma db seed && npm run start:dev`
- First platform admin: `cd backend && npm run platform:create-admin` (asks for name, username,
  optional email and password; refuses passwords the active policy refuses), then sign in at the
  platform app with the username. Testing shortcut: `SEED_PLATFORM_ADMIN=true` +
  `PASSWORD_POLICY=relaxed` in `backend/.env`, then `npx prisma db seed` (admin / admin@123).
- Backend tests: `npm test` (unit: permission catalogue vs frontend keys, credential cipher, password policy, org tree), `npm run test:e2e` (RLS on every table incl. the new ones, auth, clients/staff/credentials/organization against the real database; creates/migrates/seeds `acrms_test` first).
- Global seed any time (idempotent): `cd backend && npx prisma db seed`. Fake firm for local
  clicking: `npm run dev:demo-tenant` (prints the owner password once).
- Server (Docker, repo root): `docker compose --profile tools run --rm migrate` (prisma migrate
  deploy, Prisma CLI pinned 7.10.1), `docker compose --profile tools run --rm migrate node
  dist/cli/seed-global.js`, `docker compose --profile app up -d --build backend` (host port
  `127.0.0.1:${BACKEND_HOST_PORT:-3015}`; 3000 is taken on the VPS). On the server the database
  URLs use `postgres:5432` (compose builds them), never `host.docker.internal`. Always migrate BEFORE starting a new
  backend (it refuses to start otherwise). Runbook: `backend/README.md`.
- Local backend against the VPS database: `backend/.env.vps` (from `.env.vps.example`, `DB_TARGET=vps`,
  runtime role only), `ssh -N -L 6543:127.0.0.1:5433 <user>@<vps>`, `npm run start:vps`.
- New migration (never reset the dev DB): create it with `cd backend && npx prisma migrate dev --create-only --name <name>` (interactive) or `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema --script`, add the raw SQL (RLS, grants, CHECKs, triggers), then apply with `npx prisma migrate deploy` and `npx prisma generate`.
- Run the real stack: `docker compose up -d`, `cd backend && npm run start:dev`, `cd frontend && npm start` (http://localhost:4300; sign in with a firm created by the platform app or `npm run dev:demo-tenant`). Backend env needs `CREDENTIAL_MASTER_KEY` (32 random bytes, base64; see `.env.example`).

## Backlog (known gaps, not forgotten)

- Role editing (create role, change its permissions) with its own endpoints and audit trail. The Roles page is read-only meanwhile.
- Client confidentiality: restrict client visibility to the assigned team (see "Client master VISIBILITY").
- Dashboard key figures and HR attendance/leave backends (today: empty states).
- Real subscription plans (the global seed has one placeholder plan `STANDARD`).
- Work sheet list paging/filtering on the server (`GET /worksheets` returns every visible sheet with its history, capped at 2000).
- Credential key rotation tooling (`keyId` is already stored).
- Enforce the tenant settings the platform stores: `maxUsers`/`maxBranches`/`maxStorageMb` (plan
  limits), `enabledModules` (sidebar + backend) and `passwordRules` (tighter policy). Today they are
  stored and validated only. `primaryColor`/`logoKey` are not yet applied to the tenant branding.
- Email sending for owner invites (the platform shows the link once instead).
- Separate `acrms_platform` DB role for the platform: the only role with EXECUTE on the
  cross-tenant SECURITY DEFINER functions (`platform_list_tenants`, `platform_firm_code_taken`, `platform_tenant_labels`) and the
  grants on the platform tables, on its own connection pool. Today the platform module runs as
  `acrms_app` (no SUPERUSER/BYPASSRLS), so any code running as `acrms_app` could call those
  functions (names and counts only, no business data).
- Recurring work and services on clients (they belong to the work sheet module).
