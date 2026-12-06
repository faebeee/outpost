import { IsBoolean } from 'class-validator';

/**
 * The Pi's own screen (Outpost OS image): the note before the console login
 * (/etc/issue.d/outpost.issue) shows the banner, where to open Outpost, the
 * setup code while no account exists, the hotspot's password (when it was
 * made up) and its QR code. Anyone who sees the screen can read it.
 */
export class ConsoleSettings {
  /** this is the Outpost OS image: the setting does something */
  image!: boolean;
  /** the note before the login is shown (default); off: the login prompt alone */
  preLogin!: boolean;
}

export class ConsoleRequest {
  /** show the note before the login */
  @IsBoolean()
  preLogin!: boolean;
}
