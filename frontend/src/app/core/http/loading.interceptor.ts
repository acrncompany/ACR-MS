import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize } from 'rxjs';
import { AppConfigService } from '../config/app-config.service';
import { LoadingService } from './loading.service';

/** Tracks every call to our API (load, create, update, delete...) for the body loader. */
export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(AppConfigService);
  if (!config.isLoaded || !req.url.startsWith(config.config.api.baseUrl)) return next(req);
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};
