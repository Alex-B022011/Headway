// Turns feed records into trains: where each one is, when it gets to every stop, and how late it is running.
import type { Feed, RawTrip } from "./feed";
import { along, nearestOn, slice, type LngLat, type Net, type Path, type Sys } from "./net";
import type { Timetable } from "./timetable";

export interface Call { s: number; stop: string; arr: number; dep: number; plan: number | null; track: string; note: string }
export interface Train {
  id: string; num: string; sys: Sys; route: string;
  /** Subway compass direction; null on the railroads. */
  north: boolean | null;
  calls: Call[];
  /** Index of the stop it is at or heading for. */
  next: number;
  from: number | null;
  state: "waiting" | "at" | "moving";
  /** Nearly at `next`, according to the signals. */
  close: boolean;
  /** Last time the feed saw it move. */
  seen: number;
  /** When the current hop began. */
  left: number;
  late: number | null;
  gps: LngLat | null;
  /** Placed by its timetable because the railroad sent no position. */
  guess: boolean;
}

const LEN: Record<Sys, number> = { subway: 170, lirr: 240, mnr: 230 };

export function build(net: Net, tt: Timetable | null, sys: Sys, feed: Feed, now: number, before: Map<string, Train>, lettered = false): Train[] {
  return feed.trips.flatMap((t) => { const x = one(net, tt, sys, t, now, before.get(`${sys}:${t.id}:${t.date}`), lettered ? feed.made || now : 0); return x ? [x] : []; });
}

function one(net: Net, tt: Timetable | null, sys: Sys, t: RawTrip, now: number, old: Train | undefined, lettered: number): Train | null {
  const pre = sys === "subway" ? "" : sys === "lirr" ? "L:" : "M:", plan = sys === "subway" ? tt?.match(t.id, t.date, t.calls.map((c) => c.stop)) ?? null : null;
  const calls: Call[] = t.calls.flatMap((c) => {
    const s = net.stop.get(pre + (sys === "subway" ? c.stop.replace(/[NS]$/, "") : c.stop));
    if (s == null || c.skipped) return [];
    const i = plan?.stops.indexOf(c.stop) ?? -1;
    return [{ s, stop: c.stop, arr: c.arr, dep: Math.max(c.dep, c.arr), plan: i >= 0 ? plan!.times[i] : c.delay != null ? c.arr - c.delay * 1000 : null, track: sys === "subway" ? "" : c.track, note: c.note }];
  });
  if (!calls.length || calls.at(-1)!.dep < now - 180_000) return null;
  let route = sys === "subway" ? t.route : pre[0] + t.route;
  if (!net.routes[route]) route = net.routes[route.replace(/X$/, "")] ? route.replace(/X$/, "") : "";
  if (!route) return null;
  const v = t.v, id = `${sys}:${t.id}:${t.date}`, north = sys === "subway" ? calls[0].stop.endsWith("N") : null;
  const num = sys === "subway" ? t.train : sys === "mnr" ? (v?.trip ?? "") : (t.id.split("_").at(-1) ?? "");

  if (sys === "subway") {
    const base = { id, num, sys, route, north, calls, gps: null, guess: false, seen: v?.at ?? 0 };
    const before = (c: Call, after?: Call) => { const p = plan ? plan.stops[plan.stops.indexOf(c.stop) - 1] : tt?.previous(route, c.stop, after?.stop); return p ? net.stop.get(p.slice(0, -1)) ?? null : null; };
    const origin = plan ? plan.stops[0] === calls[0].stop : before(calls[0], calls[1]) == null, late = (c: Call) => (c.plan == null ? null : Math.round((c.arr - c.plan) / 1000));
    const ghost = calls[0].dep < now - (v ? 900_000 : 120_000) && (!v || v.at < now - 900_000);
    if (ghost) return null;
    if (!v || v.at > now + 60_000 || (origin && calls[0].dep > now - 5_000 && (!v.stop || v.stop === calls[0].stop) && v.status !== 0)) return { ...base, next: 0, from: null, state: "waiting", close: false, left: 0, late: null };

    if (lettered) {
      // Lettered lines report the last station that saw the train. The sighting refreshes every few seconds while it is there, then freezes as it pulls out.
      const here = calls.findIndex((c) => c.stop === v.stop), there = lettered - v.at < 16_000;
      if (here >= 0 && (there || here === calls.length - 1)) return { ...base, next: here, from: before(calls[here], calls[here + 1]), state: "at", close: false, left: v.at, late: late(calls[here]) };
      const next = here + 1, c = calls[next], seen = net.stop.get(v.stop.replace(/[NS]$/, ""));
      return { ...base, next, from: seen != null && seen !== c.s ? seen : before(c, calls[next + 1]), state: "moving", close: false, left: Math.min(v.at, c.arr - 15_000), late: late(c) };
    }
    // Numbered lines and the L report the station ahead, and whether the train is under way, close, or stopped there.
    const next = Math.max(0, calls.findIndex((c) => c.stop === v.stop)), c = calls[next], from = before(c, calls[next + 1]);
    const usual = from == null ? 60_000 : net.path(from, c.s).len / 0.0095 + 25_000, same = old?.state === "moving" && old.calls[old.next]?.stop === c.stop;
    const left = same ? old.left : v.status === 2 ? Math.min(v.at, c.arr - 15_000) : c.arr - usual;
    return { ...base, next, from, state: v.status === 1 ? "at" : "moving", close: v.status === 0, left, late: late(c) };
  }
  const i = calls.findIndex((c) => c.dep > now - 20_000 && !/depart/i.test(c.note)), next = i < 0 ? calls.length - 1 : i, c = calls[next], prev = calls[next - 1];
  const started = !!prev || (v?.gps != null && c.dep < now), gps = started && v?.gps && v.at > now - 600_000 ? v.gps : null;
  const stopped = started && (v?.status === 1 ? net.stop.get(pre + v.stop) === c.s && c.arr <= now + 90_000 : c.arr <= now);
  const held = calls[next].plan;
  return { id, num, sys, route, north, calls, next, from: prev?.s ?? null, state: !started ? "waiting" : stopped ? "at" : "moving", close: false, seen: v?.at ?? 0, left: prev?.dep ?? c.arr - 60_000, late: started && held != null ? Math.round((c.arr - held) / 1000) : null, gps, guess: started && !gps };
}

export interface Spot { at: LngLat; bearing: number; path: Path | null; d: number }
/** Where a train is at this moment. Between signals it glides toward the next stop, and waits just short of it until the feed says it arrived. */
export function place(net: Net, t: Train, now: number): Spot | null {
  if (t.state === "waiting") return null;
  const c = t.calls[t.next], to = net.stations[c.s];
  if (t.gps && t.state === "moving") {
    const p = t.from != null ? net.path(t.from, c.s) : null, hit = p && nearestOn(p, t.gps);
    if (!p || !hit || hit.off > 600) return { at: t.gps, bearing: 0, path: null, d: 0 };
    const f = Math.max(0, Math.min(0.97, (now - t.seen) / Math.max(1, c.arr - t.seen)));
    const d = hit.d + (p.len - hit.d) * (c.arr > t.seen ? f : 0);
    return { ...along(p, d), path: p, d };
  }
  if (t.state === "at" || t.from == null) {
    const after = t.calls[t.next + 1], p = after ? net.path(c.s, after.s) : t.from != null ? net.path(t.from, c.s) : null;
    if (!p || p.len < 1) return { at: to.at, bearing: 0, path: null, d: 0 };
    const d = after ? 0 : p.len;
    return { ...along(p, d), path: p, d };
  }
  const p = net.path(t.from, c.s), x = Math.max(0, Math.min(1, (now - t.left) / Math.max(1, c.arr - t.left)));
  const eased = x * 0.45 + x * x * (3 - 2 * x) * 0.55, d = p.len * Math.min(0.965, t.close ? Math.max(0.72, eased) : eased);
  return { ...along(p, d), path: p, d };
}
/** The train at its real length, laid along the track. */
export function body(net: Net, t: Train, s: Spot): LngLat[] | null {
  if (!s.path) return null;
  const l = Math.min(LEN[t.sys], s.path.len), a = s.d - l / 2, b = s.d + l / 2;
  if (a < 0 && t.state === "at" && t.from != null && t.next < t.calls.length - 1) { const p = net.path(t.from, t.calls[t.next].s); return [...slice(p, p.len + a, p.len).slice(0, -1), ...slice(s.path, 0, b)]; }
  return a < 0 ? slice(s.path, 0, l) : b > s.path.len ? slice(s.path, s.path.len - l, s.path.len) : slice(s.path, a, b);
}

/** Minutes a subway train has sat between or at stations beyond what is normal, once that is long enough to matter. */
export function stuck(net: Net, t: Train, now: number): number {
  if (t.sys !== "subway" || t.state === "waiting" || !t.seen || t.next === t.calls.length - 1) return 0;
  const hop = t.state === "moving" && t.from != null ? net.path(t.from, t.calls[t.next].s).len / 0.0085 : 0, m = (now - t.seen - hop) / 60000;
  return m >= 4 ? Math.floor((now - t.seen) / 60000) : 0;
}

export interface Arrival { t: Train; i: number; at: number; to: number }
export function arrivals(trains: Train[]): Map<number, Arrival[]> {
  const out = new Map<number, Arrival[]>();
  for (const t of trains) for (let i = t.next; i < t.calls.length - 1; i++) { const c = t.calls[i], a = { t, i, at: i === t.next && t.state === "at" ? c.dep : c.arr, to: t.calls.at(-1)!.s }, l = out.get(c.s); if (l) l.push(a); else out.set(c.s, [a]); }
  for (const l of out.values()) l.sort((a, b) => a.at - b.at);
  return out;
}
