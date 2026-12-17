#!/usr/bin/env node
// Builds public/data/network.json (stations, rails, lines) and public/data/timetable.json (every
// scheduled subway trip). Re-run with `npm run data` when the MTA changes service.
import fs from "node:fs";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";

const ROOT = path.join(import.meta.dirname, ".."), CACHE = path.join(ROOT, ".data-cache"), OUT = path.join(ROOT, "public", "data");
fs.mkdirSync(CACHE, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });

async function get(name, url) {
  const file = path.join(CACHE, name);
  if (!fs.existsSync(file)) {
    console.log("downloading", name);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return fs.readFileSync(file);
}
function parseCsv(text) {
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map((h) => h.replace(/^\uFEFF/, "").trim());
  return rows.filter((r) => r.length >= head.length - 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const round = (n, d = 5) => Math.round(n * 10 ** d) / 10 ** d;
const hms = (s) => { const [h, m, x] = s.split(":").map(Number); return h * 3600 + m * 60 + x; };
const KX = 84400, KY = 111050;
const metres = (a, b) => Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY);
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts.at(-1)], dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, len = Math.hypot(dx, dy) || 1e-9;
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const x = (pts[i][0] - a[0]) * KX, y = (pts[i][1] - a[1]) * KY, t = Math.max(0, Math.min(1, (x * dx + y * dy) / len ** 2)), d = Math.hypot(x - t * dx, y - t * dy);
    if (d > far) { far = d; at = i; }
  }
  return far <= tol ? [a, b] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

// ---------- stations ----------
const mta = JSON.parse(await get("stations.json", "https://data.ny.gov/resource/39hk-dx4f.json?$limit=2000"));
const BORO = { M: "Manhattan", Bk: "Brooklyn", Q: "Queens", Bx: "Bronx", SI: "Staten Island" };
const stations = [], stopAt = new Map(), groups = new Map();
for (const s of mta) { const k = `${s.complex_id}|${s.stop_name}`; groups.set(k, [...(groups.get(k) ?? []), s]); }
const mean = (a) => a.reduce((s, x) => s + Number(x), 0) / a.length;
for (const g of groups.values()) {
  for (const s of g) stopAt.set(s.gtfs_stop_id, stations.length);
  stations.push({
    n: g[0].stop_name, area: BORO[g[0].borough], sys: "subway", cx: Number(g[0].complex_id), at: [round(mean(g.map((s) => s.gtfs_longitude))), round(mean(g.map((s) => s.gtfs_latitude)))], routes: [],
    stops: g.map((s) => [s.gtfs_stop_id, s.north_direction_label ?? "", s.south_direction_label ?? ""]),
    ada: Math.max(...g.map((s) => Number(s.ada))) === 0 ? 0 : g.every((s) => s.ada === "1") ? 1 : 2, // 2: only some platforms
  });
}

const routes = {}, rails = [], lineFeatures = [], orders = {};
const SHUTTLE = { GS: "42 St Shuttle", FS: "Franklin Av Shuttle", H: "Rockaway Park Shuttle" };
let timetable = null;

for (const sys of ["subway", "lirr", "mnr"]) {
  const file = sys === "subway" ? "gtfs_subway.zip" : `gtfs${sys}.zip`, zip = unzipSync(await get(file, `https://rrgtfsfeeds.s3.amazonaws.com/${file}`)), table = (f) => parseCsv(strFromU8(zip[f]));
  const pre = { subway: "", lirr: "L", mnr: "M" }[sys];
  const shapes = new Map();
  for (const p of table("shapes.txt")) { if (!shapes.has(p.shape_id)) shapes.set(p.shape_id, []); shapes.get(p.shape_id).push([Number(p.shape_pt_sequence), round(Number(p.shape_pt_lon)), round(Number(p.shape_pt_lat))]); }
  for (const [id, pts] of shapes) shapes.set(id, pts.sort((a, b) => a[0] - b[0]).map(([, x, y]) => [x, y]).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]));
  for (const r of table("routes.txt")) {
    const id = pre + r.route_id, name = sys === "subway" ? (SHUTTLE[r.route_id] ?? (r.route_id === "SI" ? "Staten Island Railway" : r.route_long_name)) : sys === "lirr" ? r.route_long_name : `${r.route_long_name} Line`;
    routes[id] = { t: sys === "subway" ? (SHUTTLE[id] ? "S" : id === "SI" ? "SIR" : id.replace(/X$/, "")) : r.route_long_name.replace(/ Branch$/, ""), n: name, c: `#${r.route_color || "808183"}`, k: sys === "subway" ? (["N", "Q", "R", "W"].includes(id) ? "#000" : "#fff") : `#${r.route_text_color || "fff"}`, sys };
  }
  const rawStops = table("stops.txt"), trips = table("trips.txt"), tripOf = new Map(trips.map((t) => [t.trip_id, t])), times = new Map();
  for (const r of table("stop_times.txt")) { if (!times.has(r.trip_id)) times.set(r.trip_id, []); times.get(r.trip_id).push([Number(r.stop_sequence), r.stop_id, hms(r.arrival_time), hms(r.departure_time || r.arrival_time)]); }
  for (const l of times.values()) l.sort((a, b) => a[0] - b[0]);
  if (sys !== "subway") {
    const served = new Set([...times.values()].flatMap((l) => l.map((x) => x[1])));
    for (const s of rawStops) if (served.has(s.stop_id) && !/Hillside Facility|Highbridge Yard/.test(s.stop_name)) {
      stopAt.set(pre + ":" + s.stop_id, stations.length);
      stations.push({ n: s.stop_name.trim(), area: sys === "lirr" ? "Long Island Rail Road" : "Metro-North Railroad", sys, cx: null, at: [round(Number(s.stop_lon)), round(Number(s.stop_lat))], routes: [], stops: [[`${pre}:${s.stop_id}`, "", ""]], ada: s.wheelchair_boarding === "1" ? 1 : 0 });
    }
  }
  const where = (stop) => (sys === "subway" ? stopAt.get(stop.replace(/[NS]$/, "")) : stopAt.get(`${pre}:${stop}`));

  // Rails: the fewest track shapes that between them hold every stop-to-stop hop anyone runs.
  const patterns = new Map();
  for (const [trip, l] of times) {
    const t = tripOf.get(trip), seq = l.map((x) => where(x[1])).filter((s, i, a) => s != null && s !== a[i - 1]), k = `${t.route_id}|${t.direction_id}|${t.shape_id}|${seq.join()}`, p = patterns.get(k);
    if (p) p.n += 1; else patterns.set(k, { route: pre + t.route_id, dir: t.direction_id, shape: t.shape_id, seq, n: 1 });
  }
  const need = new Map(), along = new Map();
  for (const p of patterns.values()) {
    const pts = shapes.get(p.shape);
    if (!pts) continue;
    let from = 0; const at = [];
    for (const s of p.seq) {
      let best = from, d = Infinity;
      for (let i = from; i < pts.length; i++) { const m = metres(pts[i], stations[s].at); if (m < d) { d = m; best = i; } else if (d < 400 && m > d + 4000) break; }
      at.push([s, best]); from = best;
    }
    const known = along.get(p.shape) ?? new Map(); at.forEach(([s, i]) => known.set(s, i)); along.set(p.shape, known);
    for (let i = 1; i < p.seq.length; i++) if (at[i][1] > at[i - 1][1]) { const [a, b] = [p.seq[i - 1], p.seq[i]], k = a < b ? `${a}|${b}` : `${b}|${a}`; need.set(k, (need.get(k) ?? new Set()).add(p.shape)); }
  }
  const open = new Set(need.keys()), holds = new Map();
  for (const [k, set] of need) for (const s of set) holds.set(s, [...(holds.get(s) ?? []), k]);
  while (open.size) {
    let best = null, score = 0;
    for (const [s, ks] of holds) { const n = ks.filter((k) => open.has(k)).length; if (n > score) { score = n; best = s; } }
    if (!best) break;
    holds.get(best).forEach((k) => open.delete(k));
    // Simplify between stops so every stop keeps its own point.
    const pts = shapes.get(best), marks = [...along.get(best)].sort((a, b) => a[1] - b[1]), out = [], stops = [];
    for (let i = 0; i < marks.length; i++) {
      const [s, at] = marks[i];
      if (i && at > marks[i - 1][1]) out.push(...simplify(pts.slice(marks[i - 1][1], at + 1), sys === "subway" ? 3 : 8).slice(out.length ? 1 : 0)); else if (!out.length) out.push(pts[at]);
      stops.push(s, out.length - 1);
    }
    rails.push({ p: out.flatMap(([x, y]) => [x, y]), s: stops });
  }

  // Drawn track: where colours share a corridor each gets its own stripe.
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`), colours = new Map(), used = new Map();
  for (const t of trips) if (shapes.has(t.shape_id)) used.set(t.shape_id, pre + t.route_id);
  for (const [id, r] of used) { const pts = shapes.get(id).map(String); for (let i = 1; i < pts.length; i++) { const k = key(pts[i - 1], pts[i]); if (!colours.has(k)) colours.set(k, new Set()); colours.get(k).add(sys === "subway" ? routes[r].c : sys === "lirr" ? "lirr" : "mnr"); } }
  const drawn = new Set();
  const emit = (pts, set) => {
    const [a, b] = [pts[0], pts.at(-1)], flip = Math.abs(b[1] - a[1]) > 0.0004 ? b[1] < a[1] : b[0] < a[0], list = [...set].sort(), line = simplify(flip ? [...pts].reverse() : pts, sys === "subway" ? 4 : 10);
    list.forEach((c, o) => lineFeatures.push([sys === "subway" ? c : sys === "lirr" ? "#4d8fd6" : "#5a7fb8", o - (list.length - 1) / 2, sys, line]));
  };
  for (const id of used.keys()) {
    const pts = shapes.get(id); let run = [], now = "";
    for (let i = 1; i < pts.length; i++) {
      const k = key(String(pts[i - 1]), String(pts[i])), tag = drawn.has(k) ? "" : [...colours.get(k)].sort().join();
      if (tag !== now) { if (now) emit(run, now.split(",")); run = tag ? [pts[i - 1]] : []; now = tag; }
      if (tag) { run.push(pts[i]); drawn.add(k); }
    }
    if (now) emit(run, now.split(","));
  }

  // Line diagrams: every stop the line regularly makes, in running order, branches one after another.
  const byRoute = new Map();
  for (const p of patterns.values()) byRoute.set(p.route, [...(byRoute.get(p.route) ?? []), p]);
  for (const [route, all] of byRoute) {
    const total = all.reduce((s, p) => s + p.n, 0), main = new Map();
    for (const p of all) { const seq = p.dir === "1" ? p.seq : [...p.seq].reverse(), k = seq.join(); main.set(k, { seq, n: (main.get(k)?.n ?? 0) + p.n }); }
    const list = [...main.values()].filter((p) => p.n >= Math.max(2, total * 0.02)).sort((a, b) => b.seq.length - a.seq.length), next = new Map(), into = new Map();
    const reach = (a, b, seen = new Set()) => a === b || (!seen.has(a) && (seen.add(a), [...(next.get(a) ?? [])].some((c) => reach(c, b, seen))));
    for (const { seq } of list) for (let i = 0; i < seq.length; i++) {
      if (!next.has(seq[i])) { next.set(seq[i], new Set()); into.set(seq[i], new Set()); }
      if (i && !reach(seq[i], seq[i - 1])) { next.get(seq[i - 1]).add(seq[i]); into.get(seq[i]).add(seq[i - 1]); }
    }
    const left = new Map([...into].map(([s, set]) => [s, set.size])), out = [], stack = [...left].filter(([, n]) => !n).map(([s]) => s).reverse();
    while (stack.length) { const s = stack.pop(); out.push(s); const ready = [...next.get(s)].filter((c) => { left.set(c, left.get(c) - 1); return !left.get(c); }); stack.push(...ready); }
    orders[route] = out.map((s) => { const prev = out[out.indexOf(s) - 1]; return prev == null || next.get(prev).has(s) ? s : -s - 1; }); // negative: a branch starts here
    if (sys !== "subway") for (const s of out) if (!stations[s].routes.includes(route)) stations[s].routes.push(route);
  }
  if (sys === "subway") {
    // Signs show daytime service, so count weekday trains from 7 AM to 7 PM; a handful of odd trips don't earn a bullet.
    const calls = new Map();
    for (const [trip, l] of times) { const t = tripOf.get(trip); if (t.service_id === "Weekday") for (const [, stop, at] of l) if (at >= 25200 && at < 68400) { const k = `${where(stop)}|${t.route_id.replace(/X$/, "")}`; calls.set(k, (calls.get(k) ?? 0) + 1); } }
    for (const [k, n] of calls) { const [s, r] = k.split("|"); if (n >= 10 && stations[s]) stations[s].routes.push(r); }
  }

  for (const p of patterns.values()) for (const s of p.seq) if (!stations[s].routes.length && !/X$/.test(p.route)) stations[s].routes.push(p.route); // weekend-only stops

  if (sys === "subway") {
    const seqs = new Map(), profiles = new Map(), list = [], days = { Weekday: 0, Saturday: 1, Sunday: 2 };
    for (const [trip, l] of times) {
      const t = tripOf.get(trip), o = l[0][3], seq = l.map((x) => x[1]).join(), a = seqs.get(seq) ?? seqs.set(seq, seqs.size).get(seq), prof = `${a},${l.slice(1).map((x, i) => Math.round((x[2] - l[i][2]) / 30)).join()}`;
      const b = profiles.get(prof) ?? profiles.set(prof, profiles.size).get(prof);
      if (days[t.service_id] == null) throw new Error(`unknown service ${t.service_id}`);
      list.push([t.route_id, days[t.service_id], Math.round(o / 30), b, Number(/_(\d{6})_/.exec(trip)?.[1] ?? -1)]);
    }
    const feed = table("feed_info.txt")[0];
    timetable = { from: feed.feed_start_date, until: feed.feed_end_date, holidays: Object.fromEntries(table("calendar_dates.txt").filter((c) => c.exception_type === "1").map((c) => [c.date, days[c.service_id]])),
      seqs: [...seqs.keys()].map((s) => s.split(",")), profiles: [...profiles.keys()].map((p) => p.split(",").map(Number)), trips: list.sort((a, b) => a[1] - b[1] || a[2] - b[2]) };
  }
}
const rank = Object.keys(routes);
for (const s of stations) s.routes.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }) || rank.indexOf(a) - rank.indexOf(b));
const keep = stations.filter((s) => !s.routes.length); if (keep.length) console.log("no regular service:", keep.map((s) => s.n).join(", "));
fs.writeFileSync(path.join(OUT, "network.json"), JSON.stringify({ built: new Date().toISOString().slice(0, 10), stations, routes, rails, lines: lineFeatures, orders }));
fs.writeFileSync(path.join(OUT, "timetable.json"), JSON.stringify(timetable));
console.log(`${stations.length} stations, ${rails.length} rails, ${lineFeatures.length} lines, ${timetable.trips.length} timetabled trips, ${timetable.profiles.length} profiles`);
for (const r of ["A", "5", "L10", "M3"]) console.log(r, routes[r]?.n, orders[r]?.map((s) => (s < 0 ? "/ " : "") + stations[s < 0 ? -s - 1 : s].n).join(", "));
