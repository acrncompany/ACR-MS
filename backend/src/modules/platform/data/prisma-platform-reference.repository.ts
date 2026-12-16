import { Injectable } from '@nestjs/common';
import { SystemPrismaService } from '../../../core/database/system-prisma.service.js';
import {
  PlatformReferenceData,
  PlatformReferenceRepository,
} from '../domain/platform.contracts.js';

/** Global reference tables (no tenant): countries, currencies and active plans. */
@Injectable()
export class PrismaPlatformReferenceRepository extends PlatformReferenceRepository {
  constructor(private readonly system: SystemPrismaService) {
    super();
  }

  async load(): Promise<Omit<PlatformReferenceData, 'modules' | 'dateFormats' | 'timeZones'>> {
    const db = this.system.client;
    const [countries, currencies, plans] = await Promise.all([
      db.country.findMany({
        orderBy: { name: 'asc' },
        select: { isoCode: true, name: true, currencyCode: true, defaultTimezone: true },
      }),
      db.currency.findMany({
        orderBy: { code: 'asc' },
        select: { code: true, name: true, symbol: true },
      }),
      db.plan.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true, limits: true },
      }),
    ]);
    return { countries, currencies, plans };
  }
}
