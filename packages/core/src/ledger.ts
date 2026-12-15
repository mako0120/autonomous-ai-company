// Reservation ledger reference implementation (in-memory, single process).
// Each public method runs synchronously, so within one Node process it is atomic.
// A production store MUST give the same guarantees with a serializable
// transaction or proven conditional write; this class is the behavioural spec.

export type ReservationState = 'RESERVED' | 'DISPATCHING' | 'RECONCILED' | 'UNKNOWN' | 'CANCELLED';

export interface Reservation {
  id: string; tenantId: string; jobId: string; amount: bigint; state: ReservationState; actual?: bigint;
}
export interface Incident { kind: 'COST_OVERRUN' | 'CASH_SHORTFALL'; detail: string; at: string }

const HOLDING: ReservationState[] = ['RESERVED', 'DISPATCHING', 'UNKNOWN'];

export class Ledger {
  #settled: bigint;
  #protected: bigint;
  #spent = 0n;
  #reservations = new Map<string, Reservation>();
  #seq = 0;
  /** Open when an overrun or shortfall is detected; blocks all new paid reservations. */
  circuitOpen = false;
  readonly incidents: Incident[] = [];
  readonly #now: () => Date;

  constructor(opts: { settled: bigint; protected?: bigint; now?: () => Date }) {
    this.#settled = opts.settled;
    this.#protected = opts.protected ?? 0n;
    this.#now = opts.now ?? (() => new Date());
  }

  get reserved(): bigint {
    let sum = 0n;
    for (const r of this.#reservations.values()) if (HOLDING.includes(r.state)) sum += r.amount;
    return sum;
  }

  get spent(): bigint { return this.#spent; }

  available(): bigint { return this.#settled - this.#protected - this.#spent - this.reserved; }

  snapshot() {
    return { settled: this.#settled, protected: this.#protected, spent: this.#spent, reserved: this.reserved };
  }

  /** Atomically reserve worst-case cost. Returns null on insufficient cash or open circuit. */
  reserve(tenantId: string, jobId: string, amount: bigint): Reservation | null {
    if (amount < 0n) throw new RangeError('negative reservation');
    if (this.circuitOpen || amount > this.available()) return null;
    const r: Reservation = { id: `res_${++this.#seq}`, tenantId, jobId, amount, state: 'RESERVED' };
    this.#reservations.set(r.id, r);
    return { ...r };
  }

  /** Tenant-scoped read: other tenants' reservations are indistinguishable from missing ones. */
  get(tenantId: string, id: string): Reservation | undefined {
    const r = this.#reservations.get(id);
    return r && r.tenantId === tenantId ? { ...r } : undefined;
  }

  #transition(id: string, from: ReservationState[], to: ReservationState): Reservation {
    const r = this.#reservations.get(id);
    if (!r || !from.includes(r.state)) throw new Error(`illegal reservation transition ${r?.state} -> ${to}`);
    r.state = to;
    return r;
  }

  markDispatching(id: string) { this.#transition(id, ['RESERVED'], 'DISPATCHING'); }

  /** Only before dispatch: a provider timeout is not proof of no liability. */
  cancel(id: string) { this.#transition(id, ['RESERVED'], 'CANCELLED'); }

  /** Ambiguous outcome: keep the reservation held until reconciled from trusted evidence. */
  markUnknown(id: string) { this.#transition(id, ['DISPATCHING'], 'UNKNOWN'); }

  reconcile(id: string, actual: bigint) {
    if (actual < 0n) throw new RangeError('negative actual cost');
    const r = this.#transition(id, ['DISPATCHING', 'UNKNOWN'], 'RECONCILED');
    r.actual = actual;
    this.#spent += actual; // never silently discard cost
    if (actual > r.amount) this.#incident('COST_OVERRUN', `${id}: actual ${actual} > reserved ${r.amount}`);
    this.#checkShortfall();
  }

  /** Payment reversal / refund / chargeback reduces settled funds. In-flight liabilities stay held. */
  reverse(amount: bigint) {
    if (amount < 0n) throw new RangeError('negative reversal');
    this.#settled -= amount;
    this.#checkShortfall();
  }

  #checkShortfall() {
    if (this.available() < 0n) this.#incident('CASH_SHORTFALL', `available ${this.available()}`);
  }

  #incident(kind: Incident['kind'], detail: string) {
    this.circuitOpen = true;
    this.incidents.push({ kind, detail, at: this.#now().toISOString() });
  }
}
