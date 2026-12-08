import { IsBoolean } from 'class-validator';

/**
 * SSH on this machine (OpenSSH's server), switched by an admin. Core runs
 * without root: it writes the choice for the host helper (host/ssh,
 * outpost-ssh.sh), which applies it and reports back.
 */
export class SshState {
  /** the host helper is installed (./manage.sh ssh setup): the switch works */
  available!: boolean;
  /** the OpenSSH server is installed */
  server!: boolean;
  /** SSH runs: people with an account on this machine can log in from another computer */
  on!: boolean;
  /** a switch waiting for the helper: true on, false off; null when none */
  requested!: boolean | null;
  /** the helper has not taken the waiting switch for a while (is outpost-ssh.path running?) */
  stuck!: boolean;
  /** why the last switch failed; null when it worked */
  error!: string | null;
  /** when the helper last reported (ms since epoch) */
  reportedAt!: number | null;
}

export class SshRequest {
  /** true: switch SSH on (now and at boot); false: off */
  @IsBoolean()
  on!: boolean;
}
