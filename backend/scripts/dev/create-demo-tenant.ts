/**
 * DEV ONLY: creates a fake firm to click around in, through the SAME path as the platform app
 * (TenantProvisioningService: tenant, settings, roles, org chart, Works, counters, company, first
 * branch, owner user and invite in ONE transaction), then accepts the owner invite with a
 * generated password that is printed ONCE. Nothing else (no clients, no employees).
 *
 *   npm run dev:demo-tenant                       # Firm ID DEMO, username owner
 *   npm run dev:demo-tenant -- DEMO2 someone      # Firm ID and owner username
 *
 * Refuses to run when NODE_ENV=production, when DB_TARGET=vps, or when DATABASE_URL does not
 * point at localhost. It is not part of the build (scripts/ is outside src/), so it never ships.
 */
import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../../src/app.module.js';
import { isLocalHost, parseDatabaseUrl } from '../../src/core/database/database-url.js';
import { AcceptOwnerInviteUseCase } from '../../src/modules/auth/domain/accept-invite.use-case.js';
import { TenantProvisioningService } from '../../src/modules/tenant/domain/tenant-provisioning.service.js';

function refuseUnlessLocalDev(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refused: NODE_ENV=production. The demo tenant is for development only.');
  }
  if (process.env.DB_TARGET === 'vps') {
    throw new Error('Refused: DB_TARGET=vps. Never create demo data in the VPS database.');
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set.');
  const { host, database } = parseDatabaseUrl(url);
  if (!isLocalHost(host)) {
    throw new Error(`Refused: the database host is "${host}", not localhost.`);
  }
  console.log(`Creating a demo tenant in ${host}/${database}`);
}

async function main(): Promise<void> {
  refuseUnlessLocalDev();
  const firmCode = (process.argv[2] ?? 'DEMO').toUpperCase();
  const username = (process.argv[3] ?? 'owner').toLowerCase();

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const { invite } = await app.get(TenantProvisioningService).provision(
      {
        firmCode,
        status: 'ACTIVE',
        name: `Demo firm ${firmCode}`,
        legalName: `Demo firm ${firmCode} (fake data)`,
        employeeCodePrefix: 'DEM',
        countryCode: 'IN',
        currencyCode: 'INR',
        timeZone: 'Asia/Kolkata',
        dateFormat: 'dd/MM/yyyy',
        fyStartMonth: 4,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        postalCode: null,
        pan: null,
        gstin: null,
        planId: null,
        trialEndsAt: null,
        billingName: null,
        billingEmail: null,
        billingPhone: null,
        maxUsers: null,
        maxBranches: null,
        maxStorageMb: null,
        enabledModules: [],
        passwordRules: {},
        primaryColor: null,
        idleTimeoutMinutes: null,
        defaultLocale: 'en-IN',
        codePrefixes: { client: null },
        branch: {
          code: 'HQ',
          name: 'Head office',
          addressLine1: null,
          addressLine2: null,
          postalCode: null,
        },
        owner: { name: 'Demo Owner', username, email: null, phone: null },
      },
      null,
      // No platform user runs this, so there is no platform audit row; the tenant audit row
      // (tenant.provisioned) is still written by the provisioning transaction.
      async () => {},
    );
    const token = new URL(invite.url).hash.slice(1);
    // No part of the owner name or username (the policy refuses it).
    const password = `Tq-${randomBytes(12).toString('base64url')}-7a!`;
    await app.get(AcceptOwnerInviteUseCase).execute(token, password, {
      ip: null,
      userAgent: 'dev:demo-tenant',
    });
    console.log('Demo tenant ready. Sign in with (shown ONCE, not stored anywhere):');
    console.log(`  Firm ID:  ${firmCode}`);
    console.log(`  Username: ${username}`);
    console.log(`  Password: ${password}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
