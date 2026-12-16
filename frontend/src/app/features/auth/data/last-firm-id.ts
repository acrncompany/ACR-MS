/**
 * The last Firm ID used on this browser, so the sign-in form is prefilled. Only the Firm ID (a
 * public company identifier) is kept: never a username, password or token.
 */
const KEY = 'acrms.lastFirmId';

export function readLastFirmId(): string {
  try {
    return (localStorage.getItem(KEY) ?? '').toUpperCase();
  } catch {
    return '';
  }
}

export function rememberFirmId(firmCode: string): void {
  try {
    localStorage.setItem(KEY, firmCode.trim().toUpperCase());
  } catch {
    // Storage blocked (private mode, policy): the form simply starts empty next time.
  }
}
