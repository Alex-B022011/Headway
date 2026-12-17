// Trip planning on the trains actually running: a connection scan over live arrival times, topped up with the timetable for trains too far off to be live.
import { metres, type LngLat, type Net } from "./net";
import type { Timetable } from "./timetable";
import type { Train } from "./trains";

const WALK = 1.3, STREETS = 1.25, CHANGE = 60_000;
export const walkMs = (m: number) => ((m * STREETS) / WALK) * 1000;

export interface Ride { train: Train | null; route: string; stops: { s: number; at: number }[]; live: boolean }
export interface Leg { ride: Ride; from: number; to: number; dep: number; arr: number; walk: number; next: number | null }
export interface Trip { leave: number; arrive: number; first: number; last: number; legs: Leg[]; start: number; end: number }
interface Conn { dep: number; arr: number; a: number; b: number; r: number; i: number }

export class Planner {
  private rides: Ride[] = [];
  private conns: Conn[] = [];
  private foot: Map<number, [number, number][]>;
  constructor(private net: Net, trains: Train[], tt: Timetable | null, now: number, rail: boolean) {
    this.foot = footpaths(net, rail);
    const latest = new Map<string, number>();
    for (const t of trains) {
      if (t.sys !== "subway" && !rail) continue;
      const calls = t.calls.slice(t.next);
      if (calls.length < 2) continue;
      this.add({ train: t, route: t.route, live: true, stops: calls.map((c, i) => ({ s: c.s, at: i ? c.arr : c.dep })) });
      if (t.sys === "subway") { const k = `${t.route}|${t.calls.at(-1)!.stop}`, o = t.calls[0].dep; if (t.state === "waiting") latest.set(k, Math.max(latest.get(k) ?? 0, o)); }
    }
    for (const p of tt?.departing(now, now + 3 * 3600_000) ?? []) {
      // Live listings reach about half an hour ahead on each line. Past that, trust the timetable.
      if (p.times[0] < Math.max(now + 25 * 60_000, (latest.get(`${p.route}|${p.stops.at(-1)}`) ?? 0) + 60_000)) continue;
      const stops = p.stops.flatMap((x, i) => { const s = net.stop.get(x.slice(0, -1)); return s == null ? [] : [{ s, at: p.times[i] }]; });
      if (stops.length > 1) this.add({ train: null, route: p.route, live: false, stops });
    }
    this.conns.sort((x, y) => x.dep - y.dep || x.arr - y.arr);
  }
  private add(r: Ride) {
    const n = this.rides.push(r) - 1;
    for (let i = 1; i < r.stops.length; i++) this.conns.push({ dep: r.stops[i - 1].at, arr: Math.max(r.stops[i].at, r.stops[i - 1].at), a: r.stops[i - 1].s, b: r.stops[i].s, r: n, i });
  }
  private reach(at: LngLat, rail: boolean): Map<number, number> {
    const all = this.net.near(at).filter((x) => rail || x.s.sys === "subway"), close = all.filter((x) => x.d < 1300), list = close.length >= 3 ? close : all.slice(0, 3);
    return new Map(list.map((x) => [x.s.id, walkMs(x.d) + 30_000]));
  }

  /** Best trips for each number of trains, up to four. */
  private scan(start: Map<number, number>, end: Map<number, number>, from: number): Trip[] {
    const n = this.net.stations.length, K = 4, out: Trip[] = [];
    type Back = { r: number; on: number; off: number; via: number } | null;
    const t = Array.from({ length: K + 1 }, () => new Float64Array(n).fill(Infinity)), back: Back[][] = Array.from({ length: K + 1 }, () => Array(n).fill(null));
    const board = Array.from({ length: K + 1 }, () => new Int32Array(this.rides.length)), done: { at: number; s: number; b: Back }[] = Array.from({ length: K + 1 }, () => ({ at: Infinity, s: -1, b: null }));
    for (const [s, w] of start) t[0][s] = from + w;
    let lo = 0, hi = this.conns.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.conns[m].dep < from) lo = m + 1; else hi = m; }
    for (let c = lo; c < this.conns.length; c++) {
      const x = this.conns[c];
      if (x.dep > done[K].at && x.dep > Math.min(...done.map((d) => d.at)) + 900_000) break;
      for (let k = 1; k <= K; k++) {
        if (!board[k][x.r]) { if (t[k - 1][x.a] > x.dep) continue; board[k][x.r] = x.i; }
        const b: Back = { r: x.r, on: board[k][x.r] - 1, off: x.i, via: x.b }, e = end.get(x.b);
        if (e != null && x.arr + e < done[k].at) done[k] = { at: x.arr + e, s: x.b, b };
        for (const [to, ms] of this.foot.get(x.b)!) if (x.arr + ms < t[k][to]) { t[k][to] = x.arr + ms; back[k][to] = b; }
      }
    }
    let best = Infinity;
    for (let k = 1; k <= K; k++) {
      if (done[k].at >= best - 60_000 || !done[k].b) continue; // another change has to save at least a minute
      best = done[k].at;
      const legs: Leg[] = [];
      let b: Back = done[k].b, next: number | null = null;
      for (let j = k; b && j > 0; j--) {
        const ride = this.rides[b.r], on = ride.stops[b.on], off = ride.stops[b.off];
        legs.unshift({ ride, from: b.on, to: b.off, dep: on.at, arr: off.at, next, walk: next == null ? 0 : metres(this.net.stations[off.s].at, this.net.stations[next].at) });
        next = on.s; b = back[j - 1][on.s];
      }
      const s = legs[0].ride.stops[legs[0].from].s, first = start.get(s) ?? 0;
      out.push({ leave: legs[0].dep - first, arrive: done[k].at, first, last: end.get(done[k].s)!, legs, start: s, end: done[k].s });
    }
    return out;
  }

  plan(a: LngLat, b: LngLat, now: number, rail: boolean): Trip[] {
    const start = this.reach(a, rail), end = this.reach(b, rail), all: Trip[] = [];
    let from = now;
    for (let i = 0; i < 5 && all.length < 9; i++) { const got = this.scan(start, end, from); if (!got.length) break; all.push(...got); from = Math.min(...got.map((t) => t.leave)) + 45_000; }
    const key = (t: Trip) => t.legs.map((l) => `${l.ride.train?.id ?? l.ride.route + l.ride.stops[0].at}:${l.from}:${l.to}`).join(), seen = new Set<string>();
    return all.filter((t) => !seen.has(key(t)) && seen.add(key(t)))
      .filter((t, _, l) => !l.some((o) => o !== t && o.leave >= t.leave && o.arrive <= t.arrive && o.legs.length <= t.legs.length && (o.leave > t.leave || o.arrive < t.arrive || o.legs.length < t.legs.length)))
      .sort((x, y) => x.arrive + x.legs.length * 90_000 - (y.arrive + y.legs.length * 90_000)).slice(0, 5);
  }
}

const memo = new WeakMap<Net, Record<string, Map<number, [number, number][]>>>();
function footpaths(net: Net, rail: boolean) {
  const m = memo.get(net) ?? {}; memo.set(net, m);
  return (m[String(rail)] ??= new Map(net.stations.map((a) => [a.id, net.stations.flatMap((b): [number, number][] => {
    if (a.id === b.id) return [[b.id, CHANGE]];
    if (!rail && (a.sys !== "subway" || b.sys !== "subway")) return [];
    const inside = a.cx != null && a.cx === b.cx, d = metres(a.at, b.at);
    return inside ? [[b.id, walkMs(d) + 45_000]] : d < 380 && a.sys !== b.sys ? [[b.id, walkMs(d) + 120_000]] : [];
  })])));
}
