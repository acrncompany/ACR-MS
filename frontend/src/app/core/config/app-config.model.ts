/** Runtime configuration (public/assets/config.json): branding, API base URL and locale. */
export interface AppConfig {
  branding: {
    productName: string;
    /** Optional sidebar brand split over two lines, e.g. ["ACR-MS", "Platform"]; default productName. */
    brandLines?: [string, string];
    tagline: string;
    logoUrl: string;
    /** Short selling points shown on the login page. */
    highlights?: string[];
    /** Optional CSS variable overrides, e.g. { "--mat-sys-primary": "#0b6e4f" }. */
    cssVariables?: Record<string, string>;
  };
  api: {
    baseUrl: string;
  };
  locale: {
    currency: string;
    locale: string;
  };
}
