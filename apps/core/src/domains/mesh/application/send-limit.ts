const MINUTE = 60_000;

/**
 * The brake on sending: at most PER_MINUTE messages a minute from this
 * outpost (LoRa on 868 MHz may transmit only a small share of the time,
 * and every account may send), and each account at most half of that, so
 * one person can't use up everyone's turn. A sliding window.
 */
export class SendLimit {
  private readonly all: number[] = [];
  private readonly byAccount = new Map<string, number[]>();

  constructor(
    readonly perMinute: number,
    private readonly clock: () => number = Date.now,
  ) {}

  get perAccount(): number {
    return Math.max(1, Math.ceil(this.perMinute / 2));
  }

  private trim(list: number[], t: number): void {
    while (list.length && list[0] <= t - MINUTE) list.shift();
  }

  /** Seconds until ACCOUNT may send again; 0 when it may now. */
  wait(account: string): number {
    const t = this.clock();
    this.trim(this.all, t);
    const mine = this.byAccount.get(account) ?? [];
    this.trim(mine, t);
    let until = 0;
    if (this.all.length >= this.perMinute) until = Math.max(until, this.all[this.all.length - this.perMinute] + MINUTE);
    if (mine.length >= this.perAccount) until = Math.max(until, mine[mine.length - this.perAccount] + MINUTE);
    return until ? Math.max(1, Math.ceil((until - t) / 1000)) : 0;
  }

  /** Counts a message ACCOUNT sends now (call after wait() said 0). */
  take(account: string): void {
    const t = this.clock();
    this.all.push(t);
    const mine = this.byAccount.get(account) ?? [];
    mine.push(t);
    this.byAccount.set(account, mine);
    // forget accounts that are quiet
    if (this.byAccount.size > 1000) for (const [k, v] of this.byAccount) if (!v.length || v[v.length - 1] <= t - MINUTE) this.byAccount.delete(k);
  }
}
