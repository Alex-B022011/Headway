// The subway's printed timetable, used for two things the live feed leaves out: how late each train is, and trains too far off to be live yet.
export interface TimetableData { from: string; until: string; holidays: Record<string, number>; seqs: string[][]; profiles: number[][]; trips: [string, number, number, number, number][] }
export interface Planned { route: string; stops: string[]; times: number[] }

/** Midnight in New York at the start of a service day, safe across clock changes. */
export function midnight(date: string): number {
  const [y, m, d] = [Number(date.slice(0, 4)), Number(date.slice(4, 6)), Number(date.slice(6, 8))], noon = Date.UTC(y, m - 1, d, 12);
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(noon));
  return noon - h * 3600_000;
}
export const serviceDate = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(t).replace(/-/g, "");

export class Timetable {
  private byCode = new Map<string, number[]>();
  private before = new Map<string, Map<string, number>>();
  private start = new Map<string, number>();
  constructor(private d: TimetableData) {
    d.trips.forEach(([route, day, , , code], i) => { const k = `${route}|${day}|${code}`, l = this.byCode.get(k); if (l) l.push(i); else this.byCode.set(k, [i]); });
    for (const [route, , , prof] of d.trips) {
      const seq = d.seqs[d.profiles[prof][0]];
      for (let i = 1; i < seq.length; i++) for (const k of [`${route}|${seq[i]}|${seq[i + 1] ?? ""}`, `${seq[i]}`]) { const m = this.before.get(k) ?? new Map<string, number>(); m.set(seq[i - 1], (m.get(seq[i - 1]) ?? 0) + 1); this.before.set(k, m); }
    }
  }
  day(date: string): number { const h = this.d.holidays[date]; if (h != null) return h; const w = new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8))).getUTCDay(); return w === 6 ? 1 : w === 0 ? 2 : 0; }
  private midnight(date: string) { let m = this.start.get(date); if (m == null) this.start.set(date, (m = midnight(date))); return m; }
  private times(i: number, date: string): Planned {
    const [route, , start, prof] = this.d.trips[i], p = this.d.profiles[prof];
    let t = this.midnight(date) + start * 30_000;
    const times = [t];
    for (let k = 1; k < p.length; k++) times.push((t += p[k] * 30_000));
    return { route, stops: this.d.seqs[p[0]], times };
  }
  /** The timetabled trip behind a live one. Live ids start with the planned departure in hundredths of a minute. */
  match(id: string, date: string, stops: string[]): Planned | null {
    const m = /^(-?\d+)_(\w+)\.\.?([NS])/.exec(id);
    if (!m || !date || date < this.d.from || date > this.d.until) return null;
    for (const i of this.byCode.get(`${m[2]}|${this.day(date)}|${Number(m[1])}`) ?? []) {
      const seq = this.d.seqs[this.d.profiles[this.d.trips[i][3]][0]];
      if (seq[0].endsWith(m[3]) && stops.filter((s) => seq.includes(s)).length >= stops.length * 0.6) return this.times(i, date);
    }
    return null;
  }
  /** The stop a train most likely came from, given where it goes next. */
  previous(route: string, stop: string, after: string | undefined): string | null {
    const m = this.before.get(`${route}|${stop}|${after ?? ""}`) ?? this.before.get(stop);
    return m ? [...m].sort((a, b) => b[1] - a[1])[0][0] : null;
  }
  /** Trips due to set off in a window, for planning beyond what is live. */
  departing(from: number, to: number): Planned[] {
    const out: Planned[] = [];
    for (const date of new Set([serviceDate(from - 4 * 3600_000), serviceDate(to)])) {
      if (date < this.d.from || date > this.d.until) continue;
      const day = this.day(date), zero = this.midnight(date);
      this.d.trips.forEach(([, d, start], i) => { const t = zero + start * 30_000; if (d === day && t >= from && t < to) out.push(this.times(i, date)); });
    }
    return out;
  }
}
