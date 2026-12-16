import { Provider } from '@angular/core';
import { worksheetsProviders } from '../worksheets/worksheets.providers';

// The dashboard shows the work sheet widgets, which read the work sheet repository.
export const dashboardProviders: Provider[] = [...worksheetsProviders];
