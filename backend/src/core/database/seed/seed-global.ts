import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { PERMISSIONS } from '../../../modules/access/domain/permission-catalogue.js';
import { CURRENCIES, GEOGRAPHY, PLANS } from './global-reference-data.js';

export interface GlobalSeedResult {
  currencies: number;
  countries: number;
  regions: number;
  districts: number;
  cities: number;
  permissions: number;
  plans: number;
  removedPermissions: number;
}

/**
 * Upserts the GLOBAL reference tables only (currencies, countries, regions, districts, cities,
 * permissions, plans). Idempotent and safe in production: no tenant, user or business row is
 * created. Needs the OWNER role (the runtime role acrms_app may only SELECT these tables), so it
 * connects with the given owner URL. This file is the one place outside BasePrismaClient that
 * opens a raw PrismaClient (core/database).
 */
export async function seedGlobalReferenceData(ownerUrl: string): Promise<GlobalSeedResult> {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  const result: GlobalSeedResult = {
    currencies: 0,
    countries: 0,
    regions: 0,
    districts: 0,
    cities: 0,
    permissions: 0,
    plans: 0,
    removedPermissions: 0,
  };
  try {
    for (const c of CURRENCIES) {
      await db.currency.upsert({ where: { code: c.code }, update: c, create: c });
      result.currencies++;
    }
    for (const country of GEOGRAPHY) {
      const { regions, ...data } = country;
      const row = await db.country.upsert({
        where: { isoCode: data.isoCode },
        update: data,
        create: data,
      });
      result.countries++;
      for (const region of regions) {
        const { districts, ...regionData } = region;
        const r = await db.region.upsert({
          where: { countryId_code: { countryId: row.id, code: regionData.code } },
          update: regionData,
          create: { ...regionData, countryId: row.id },
        });
        result.regions++;
        for (const district of districts) {
          const d = await db.district.upsert({
            where: { regionId_name: { regionId: r.id, name: district.name } },
            update: {},
            create: { regionId: r.id, name: district.name },
          });
          result.districts++;
          for (const city of district.cities) {
            await db.city.upsert({
              where: { districtId_name: { districtId: d.id, name: city } },
              update: {},
              create: { districtId: d.id, name: city },
            });
            result.cities++;
          }
        }
      }
    }
    for (const plan of PLANS) {
      await db.plan.upsert({
        where: { code: plan.code },
        update: { name: plan.name, limits: plan.limits },
        create: plan,
      });
      result.plans++;
    }
    for (const p of PERMISSIONS) {
      await db.permission.upsert({ where: { key: p.key }, update: p, create: p });
      result.permissions++;
    }
    // The catalogue is the source of truth: keys it no longer lists go, with their grants, in
    // one transaction.
    const current = PERMISSIONS.map((p) => p.key);
    const [, removed] = await db.$transaction([
      db.rolePermission.deleteMany({ where: { permission: { key: { notIn: current } } } }),
      db.permission.deleteMany({ where: { key: { notIn: current } } }),
    ]);
    result.removedPermissions = removed.count;
    return result;
  } finally {
    await db.$disconnect();
  }
}
