import { Signal } from '@angular/core';

export interface ShellNavItem {
  label: string;
  /** Material Symbols (Rounded) ligature name. */
  icon: string;
  route: string;
  /** The item stays active for every page under this path (defaults to `route`). */
  activePrefix?: string;
}

export interface ShellNavGroup {
  section: string;
  items: ShellNavItem[];
}

/** What the top bar shows about the signed-in person. */
export interface ShellUser {
  name: string;
  /** Second line next to the avatar, e.g. "Board · Management" or an email. */
  subtitle: string;
  /** Extra lines in the user menu header. */
  details: string[];
  /** Chips of the welcome banner. */
  chips: string[];
}

export interface ShellMenuAction {
  icon: string;
  label: string;
  run: () => void;
}

/**
 * What the ONE shared shell (`app-shell`) needs from an app: navigation, the signed-in person,
 * the user-menu actions and the landing page (where the welcome banner shows). The tenant app and
 * the platform app each provide their own; the shell itself never changes per app.
 */
export abstract class ShellContext {
  abstract readonly navGroups: Signal<ShellNavGroup[]>;
  abstract readonly user: Signal<ShellUser | null>;
  abstract readonly menuActions: Signal<ShellMenuAction[]>;
  /** The landing page URL (welcome banner), or null for none. */
  abstract readonly homeUrl: Signal<string | null>;
}
