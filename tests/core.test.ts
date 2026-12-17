import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { readAlerts, readOutages } from "../src/core/alerts";
import type { Feed, RawCall, RawTrip } from "../src/core/feed";
import { parse } from "../src/core/feed";
import { Net, along, metres, nearestOn } from "../src/core/net";
import { Planner } from "../src/core/plan";
import { Timetable, midnight, serviceDate } from "../src/core/timetable";
import { arrivals, body, build, place, stuck, type Train } from "../src/core/trains";

const load = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}.json`, "utf8"));
const net = new Net(load("network")), raw = load("timetable"), tt = new Timetable(raw);
const id = (n: string, r: string) => net.stations.find((s) => s.n === n && s.routes.includes(r))!.id;
const call = (stop: string, at: number): RawCall => ({ stop, arr: at, dep: at, track: "", note: "", delay: null, skipped: false });
const trip = (over: Partial<RawTrip>): RawTrip => ({ id: "x_6..N01R", date: "", route: "6", train: "", assigned: true, dir: 1, calls: [], v: null, ...over });
const feed = (made: number, ...trips: RawTrip[]): Feed => ({ made, trips });

describe("rails", () => {
  it("joins every pair of neighbours on every line, end to end", () => {
    for (const [r, order] of Object.entries(net.data.orders)) for (let i = 1; i < order.length; i++) if (order[i] >= 0) {
      const a = order[i - 1] < 0 ? -order[i - 1] - 1 : order[i - 1], b = order[i], p = net.path(a, b), gap = metres(net.stations[a].at, net.stations[b].at);
      expect(metres(p.pts[0], net.stations[a].at), `${r} ${net.stations[a].n}`).toBeLessThan(450); expect(metres(p.pts.at(-1)!, net.stations[b].at), `${r} ${net.stations[b].n}`).toBeLessThan(450);
      expect(p.len, `${r} ${net.stations[a].n} to ${net.stations[b].n}`).toBeLessThan(gap * 2.6 + 900);
    }
  });
  it("measures along a path", () => { const p = net.path(id("77 St", "6"), id("86 St", "6")), m = along(p, p.len / 2); expect(nearestOn(p, m.at).off).toBeLessThan(1); expect(Math.abs(nearestOn(p, m.at).d - p.len / 2)).toBeLessThan(2); expect(m.bearing).toBeGreaterThan(0); expect(m.bearing).toBeLessThan(60); });
});

describe("timetable", () => {
  it("finds New York midnight on both sides of the clock change", () => { expect(new Date(midnight("20261217")).toISOString()).toBe("2026-12-17T05:00:00.000Z"); expect(new Date(midnight("20260717")).toISOString()).toBe("2026-07-17T04:00:00.000Z"); expect(serviceDate(Date.UTC(2026, 11, 18, 3))).toBe("20261217"); });
  it("matches a live trip and works out how late it is", () => {
    const i = raw.trips.findIndex((t: any) => t[0] === "6" && t[1] === 0 && raw.seqs[raw.profiles[t[3]][0]][0].endsWith("N")), t = raw.trips[i], seq = raw.seqs[raw.profiles[t[3]][0]], live = `${String(t[4]).padStart(6, "0")}_6..N01R`;
    const m = tt.match(live, "20261217", seq.slice(5))!; expect(m.stops).toEqual(seq);
    const now = m.times[8] + 200_000, g = build(net, tt, "subway", feed(now, trip({ id: live, date: "20261217", calls: m.stops.slice(8).map((s, k) => call(s, m.times[8 + k] + 240_000)), v: { trip: "", date: "", stop: m.stops[8], status: 2, at: now - 30_000, gps: null } })), now, new Map())[0];
    expect(g.late).toBe(240); expect(g.state).toBe("moving"); expect(net.stations[g.from!].stops.some(([x]) => x === m.stops[7].slice(0, -1))).toBe(true);
    expect(tt.match("000001_6..N01R", "20261217", seq)).toBeNull(); expect(tt.match(live, "20300101", seq)).toBeNull();
  });
});

describe("where a train is", () => {
  const now = Date.UTC(2026, 11, 17, 15), [a, b, c] = ["77 St", "86 St", "96 St"].map((n) => id(n, "6")), stop = (s: number) => `${net.stations[s].stops[0][0]}N`;
  const six = (status: number, at: number, first: number, lettered = false, seenAt = stop(b)) => build(net, tt, "subway", feed(now, trip({ calls: [call(stop(b), now + first), call(stop(c), now + first + 90_000), call("621N", now + first + 300_000)], v: { trip: "", date: "", stop: seenAt, status, at: now + at, gps: null } })), now, new Map(), lettered)[0];
  it("moves toward the next stop and never passes it early", () => {
    const t = six(2, -20_000, 60_000), d = [0, 20, 40, 60, 600].map((s) => metres(place(net, t, now + s * 1000)!.at, net.stations[b].at));
    expect(t.from).toBe(a); for (let i = 1; i < d.length; i++) expect(d[i]).toBeLessThanOrEqual(d[i - 1] + 0.01); expect(d.at(-1)).toBeGreaterThan(10); expect(d.at(-1)).toBeLessThan(90);
  });
  it("sits at the platform when the numbered lines say stopped", () => { const t = six(1, -10_000, 5_000); expect(t.state).toBe("at"); expect(metres(place(net, t, now)!.at, net.stations[b].at)).toBeLessThan(60); });
  it("reads lettered lines by their last sighting", () => {
    expect(six(1, -5_000, 0, true).state).toBe("at");
    const gone = six(1, -40_000, 50_000, true, stop(a)); expect(gone.state).toBe("moving"); expect(gone.from).toBe(a); expect(gone.calls[gone.next].s).toBe(b); expect(gone.left).toBe(now - 40_000);
  });
  it("flags a train that stopped moving, and drops dead listings", () => {
    expect(stuck(net, six(1, -420_000, -300_000), now)).toBe(7); expect(stuck(net, six(1, -60_000, 0), now)).toBe(0);
    expect(build(net, tt, "subway", feed(now, trip({ calls: [call(stop(b), now - 1200_000), call(stop(c), now + 60_000)] })), now, new Map())).toEqual([]);
  });
  it("draws a train at its real length", () => { const t = six(2, -20_000, 60_000), l = body(net, t, place(net, t, now + 20_000)!)!; let m = 0; for (let i = 1; i < l.length; i++) m += metres(l[i - 1], l[i]); expect(m).toBeGreaterThan(165); expect(m).toBeLessThan(175); });
  it("doesn't offer a train at its last stop", () => { const t = six(2, -20_000, 60_000), m = arrivals([t]); expect(m.get(b)?.length).toBe(1); expect(m.has(t.calls.at(-1)!.s)).toBe(false); });
});

describe("trips", () => {
  const now = Date.UTC(2026, 11, 17, 15), run = (key: string, route: string, stops: [number, number][]): Train => ({ id: key, num: "", sys: "subway", route, north: true, calls: stops.map(([s, m]) => ({ s, stop: "", arr: now + m * 60_000, dep: now + m * 60_000, plan: null, track: "", note: "" })), next: 0, from: null, state: "at", close: false, seen: now, left: now, late: null, gps: null, guess: false });
  const ts = id("Times Sq-42 St", "1"), n72 = id("72 St", "1"), n96 = id("96 St", "1"), gc = id("Grand Central-42 St", "7"), qp = id("Queensboro Plaza", "7");
  it("takes the express when it gets there first, and changes only when it helps", () => {
    const local = run("l", "1", [[n96, 8], [n72, 14], [ts, 20]]), exp = run("e", "2", [[n96, 9], [n72, 12], [ts, 15]]), got = new Planner(net, [local, exp], null, now, false).plan(net.stations[n96].at, net.stations[ts].at, now, false);
    expect(got[0].legs.map((l) => l.ride.route)).toEqual(["2"]); expect(got[0].legs.length).toBe(1);
  });
  it("never boards a connection there isn't time to make", () => {
    const first = run("a", "1", [[n72, 8], [ts, 14]]), miss = run("m", "7", [[ts, 14], [gc, 16], [qp, 24]]), make = run("k", "7", [[ts, 19], [gc, 21], [qp, 29]]), got = new Planner(net, [first, miss, make], null, now, false).plan(net.stations[n72].at, net.stations[qp].at, now, false);
    expect(got[0].legs.map((l) => l.ride.train!.id)).toEqual(["a", "k"]); for (const t of got) for (let i = 1; i < t.legs.length; i++) expect(t.legs[i].dep).toBeGreaterThanOrEqual(t.legs[i - 1].arr);
  });
  it("falls back to the timetable", () => { const got = new Planner(net, [], tt, now, false).plan(net.stations[n96].at, net.stations[qp].at, now, false); expect(got.length).toBeGreaterThan(0); expect(got.every((t) => t.legs.every((l) => !l.ride.live && l.dep >= now))).toBe(true); });
});

describe("notices", () => {
  const now = Date.UTC(2026, 11, 17, 15), alert = (type: string, start: number, end?: number) => ({ id: type, alert: { active_period: [{ start: now / 1000 + start, ...(end ? { end: now / 1000 + end } : {}) }], informed_entity: [{ route_id: "A" }, { stop_id: "A32" }], header_text: { translation: [{ language: "en", text: "[A] changes" }] }, "transit_realtime.mercury_alert": { alert_type: type } } });
  it("splits current from planned", () => { const l = readAlerts(net, { entity: [alert("Planned - Stops Skipped", 3600), alert("Delays", -60), alert("Old", -600, -60)] }, "subway", now); expect(l.map((a) => [a.type, a.now, a.level])).toEqual([["Delays", true, "warn"], ["Stops skipped", false, "plan"]]); expect(net.stations[l[0].stations[0]].n).toMatch(/W 4 St/); });
  it("reads outage times as New York time", () => expect(new Date(readOutages([{ equipment: "EL1", outagedate: "12/17/2026 09:00:00 AM", estimatedreturntoservice: "12/18/2026 06:00:00 PM", isupcomingoutage: "N", equipmenttype: "EL" }], now)[0].until).toISOString()).toBe("2026-12-18T23:00:00.000Z"));
  it("survives a broken feed", () => { expect(readAlerts(net, null, "subway", now)).toEqual([]); expect(readOutages(null as any, now)).toEqual([]); expect(parse(new ArrayBuffer(0)).trips).toEqual([]); });
});
