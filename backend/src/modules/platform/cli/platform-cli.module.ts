import { Module } from '@nestjs/common';
import { CoreModule } from '../../../core/core.module.js';
import { PLATFORM_USER_PROVIDERS } from '../platform.module.js';

/** Only what `npm run platform:create-admin` needs: config, database, platform users. */
@Module({
  imports: [CoreModule],
  providers: [...PLATFORM_USER_PROVIDERS],
})
export class PlatformCliModule {}
