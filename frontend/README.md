# ACR-MS Frontend

Angular (standalone, SCSS) + Angular Material (Material 3) + AG Grid Community. Talks only to the real backend (`/api`, proxied in development); there is no mock data.

## Run

```bash
npm install
npm start                # tenant app, http://localhost:4300
npm run start:platform   # platform (super admin) app, http://platform.localhost:4301
```

Start the backend first (`../backend/README.md`). Sign in with a Firm ID, username and password: a firm created in the platform app, or locally with `npm run dev:demo-tenant` in `backend/`. There are no quick-login buttons.

The platform app answers only on the host in the backend's `PLATFORM_ORIGIN`
(`http://platform.localhost:4301`); its proxy (`proxy.platform.conf.json`) keeps that Host
(`changeOrigin: false`). Create the first platform admin with `npm run platform:create-admin` in
`backend/`.

## Scripts

| Command                  | Purpose                                     |
| ------------------------ | ------------------------------------------- |
| `npm start`              | Tenant app dev server                       |
| `npm run start:platform` | Platform app dev server                     |
| `npm run build`          | Production build of both apps               |
| `npm run build:platform` | Production build of the platform app        |
| `npm run icons`          | Regenerate the icon font subset (both apps) |
| `npm run lint`           | ESLint (both apps, with import boundaries)  |
| `npm run format`         | Prettier (write)                            |
| `npm run format:check`   | Prettier (check)                            |

## Runtime config

`public/assets/config.json` is fetched at startup (served at `/assets/config.json`). It holds
branding (product name, tagline, logo, optional `cssVariables` overrides such as `--mat-sys-primary` for tenant colours), API base URL and currency/locale. Edit it without rebuilding.

## Structure

`src/app/core` (guards, interceptors, config, layout), `shared` (pipes, components),
`features/<feature>/{domain,data,presentation}`. The platform app lives in `platform/src/app`
(same layout) and reuses `src/styles.scss` and the shared components, including the shared
`app-shell` (each app supplies a `ShellContext`). ESLint keeps the apps apart: the tenant app never
imports the platform app, and the platform app never imports tenant features, auth or layout.

Each feature binds its abstract repository to the API implementation in its `*.providers.ts`.
Parts without a backend yet (Dashboard key figures, HR attendance and leave) show the shared
`app-empty-state`, never sample data.
