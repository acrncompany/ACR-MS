import { SetMetadata, type CustomDecorator } from '@nestjs/common';

/**
 * The platform (super admin) API lives under /platform-api/v1, OUTSIDE the tenant API's /api
 * prefix. Its controllers carry this marker so the tenant guards (tenant JWT, password change,
 * permissions) and the tenant-resolution middleware leave them alone; the platform module applies
 * its own guards. A platform controller WITHOUT the marker fails closed: the tenant JWT guard finds
 * no tenant context and answers 401.
 */
export const PLATFORM_API_BASE = 'platform-api/v1';
export const PLATFORM_ROUTE_KEY = 'platformRoute';
export const MarkPlatformRoute = (): CustomDecorator => SetMetadata(PLATFORM_ROUTE_KEY, true);

const PLATFORM_PATH = /^\/platform-api(\/|\?|$)/;

/** True for a request URL of the platform API. */
export function isPlatformPath(url: string): boolean {
  return PLATFORM_PATH.test(url);
}
