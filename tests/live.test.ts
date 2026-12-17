// Runs only with LIVE=1: checks the app's reading of the MTA's feeds against the feeds themselves, right now.
import fs from "node:fs";
import { expect, it } from "vitest";
import { ALERTS, FEEDS, OUTAGES, get, parse } from "../src/core/feed";
import { Net, metres } from "../src/core/net";
import { Timetable } from "../src/core/timetable";
import { arrivals, build, place, stuck, type Train } from "../src/core/trains";
import { readAlerts, readOutages, outagesAt } from "../src/core/alerts";
import { Planner } from "../src/core/plan";

const load = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}.json`, "utf8"));
it.runIf(process.env.LIVE)("live system", { timeout: 120_000 }, async () => {
  const net = new Net(load("network")), tt = new Timetable(load("timetable")), all: Train[] = [];
  const hm = (t: number) => new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York" });
  for (const f of FEEDS) {
    const feed = parse(await (await get(f.url)).arrayBuffer()), now = Date.now(), got = build(net, tt, f.sys, feed, now, new Map(), f.lettered);
    const run = got.filter((t) => t.state !== "waiting"), late = run.filter((t) => t.late != null).map((t) => t.late! / 60).sort((a, b) => a - b);
    const stops = new Set(feed.trips.flatMap((t) => t.calls.map((c) => c.stop))), pre = f.sys === "subway" ? "" : f.sys === "lirr" ? "L:" : "M:", lost = [...stops].filter((s) => !net.stop.has(pre + (pre ? s : s.replace(/[NS]$/, ""))));
    console.log(f.url.split("%2F").at(-1), "age", Math.round((now - feed.made) / 1000), "trips", feed.trips.length, "trains", got.length, "running", run.length, "at", run.filter((t) => t.state === "at").length, "gps", run.filter((t) => t.gps).length, "guess", run.filter((t) => t.guess).length, "late known", late.length, "p10/50/90", [0.1, 0.5, 0.9].map((q) => late[Math.floor(late.length * q)]?.toFixed(1)).join("/"), "stuck", run.map((t) => stuck(net, t, now)).filter(Boolean).join(), "unknown stops", lost.join());
    all.push(...got);
  }
  const now = Date.now(), straight = all.filter((t) => t.state !== "waiting" && t.from != null && net.path(t.from, t.calls[t.next].s).pts.length === 2 && metres(net.stations[t.from].at, net.stations[t.calls[t.next].s].at) > 2500);
  console.log("hops without track:", straight.slice(0, 8).map((t) => `${t.route} ${net.stations[t.from!].n}>${net.stations[t.calls[t.next].s].n}`));
  expect(all.filter((t) => t.state !== "waiting").every((t) => { const p = place(net, t, now); return p && Number.isFinite(p.at[0]); })).toBe(true);
  const off = all.filter((t) => t.gps).map((t) => metres(place(net, t, t.seen)!.at, t.gps!)).sort((a, b) => a - b); console.log("gps to drawn spot, metres p50/p90", off[off.length >> 1], off[Math.floor(off.length * 0.9)]);
  const arr = arrivals(all), s = net.stations.find((x) => x.n === "Times Sq-42 St")!;
  console.log(s.n, arr.get(s.id)?.slice(0, 8).map((a) => `${a.t.route} ${hm(a.at)} to ${net.stations[a.to].n}`)); console.log("subway stations with trains", net.stations.filter((x) => x.sys === "subway" && arr.has(x.id)).length, "of", net.stations.filter((x) => x.sys === "subway").length);
  for (const u of ALERTS) { const l = readAlerts(net, await (await get(u)).json(), u.match(/(subway|lirr|mnr)/)![1], now); console.log(u.split("%2F").at(-1), "now", l.filter((a) => a.now).map((a) => `${a.level}/${a.type}`), "coming", l.filter((a) => !a.now).length); }
  const o = readOutages(await (await get(OUTAGES)).json(), now); console.log("outages now", o.filter((x) => x.now).length, "placed", o.filter((x) => net.stations.some((st) => outagesAt(net, [x], st.id).length)).length, "of", o.length, o.filter((x) => !net.stations.some((st) => outagesAt(net, [x], st.id).length)).map((x) => x.station).slice(0, 8));
  const t0 = performance.now(), p = new Planner(net, all, tt, now, false), t1 = performance.now(), find = (n: string, r: string) => net.stations.find((x) => x.n.startsWith(n) && x.routes.includes(r))!.at;
  for (const [a, b] of [[find("86 St", "1"), find("Coney Island", "Q")], [find("72 St", "2"), find("Flushing", "7")], [find("Wall St", "4"), find("Bedford Av", "L")], [find("96 St", "1"), find("Far Rockaway", "A")]]) {
    const r = p.plan(a, b, now, false); for (const t of r) console.log(hm(t.leave), "->", hm(t.arrive), Math.round((t.arrive - t.leave) / 60000), "min", t.legs.map((l) => `${l.ride.route}${l.ride.live ? "" : "*"} ${net.stations[l.ride.stops[l.from].s].n}>${net.stations[l.ride.stops[l.to].s].n}`).join(" | ")); console.log("--"); expect(r.length).toBeGreaterThan(0);
  }
  const q = new Planner(net, all, tt, now, true).plan(find("86 St", "1"), net.stations.find((x) => x.n === "Huntington")!.at, now, true); console.log(q.map((t) => `${hm(t.leave)} ${hm(t.arrive)} ${t.legs.map((l) => l.ride.route + " " + net.stations[l.ride.stops[l.to].s].n).join(" | ")}`));
  console.log("build", t1 - t0, "ms, total", performance.now() - t0);
});
