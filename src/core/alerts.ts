// Service alerts and elevator outages, in plain groups.
import type { Net } from "./net";

export type Level = "bad" | "warn" | "plan" | "info";
export interface Alert { id: string; type: string; level: Level; title: string; body: string; routes: string[]; stations: number[]; from: number; until: number | null; updated: number; now: boolean; rank: number }
export interface Outage { id: string; station: string; routes: string[]; lift: boolean; where: string; ada: boolean; from: number; until: number; why: string; now: boolean }

const level = (type: string): Level => (/^planned|reduced|weekend/i.test(type) ? "plan" : /suspend|severe|no trains|no .*service/i.test(type) ? "bad" : /delay|skipped|detour|reroute|express to local|local to express|slow|boarding|multiple|some/i.test(type) ? "warn" : "info");
const english = (x: any): string => { const l = x?.translation ?? []; return String((l.find((t: any) => t.language === "en") ?? l[0])?.text ?? "").trim(); };

export function readAlerts(net: Net, feed: any, sys: string, now: number): Alert[] {
  const pre = sys === "lirr" ? "L" : sys === "mnr" ? "M" : "", t = now / 1000, out: Alert[] = [];
  for (const e of feed?.entity ?? []) {
    const a = e.alert, m = a?.["transit_realtime.mercury_alert"] ?? {};
    if (!a) continue;
    const periods = (a.active_period ?? []) as { start?: number; end?: number }[], live = periods.find((p) => (p.start ?? 0) <= t && (!p.end || p.end > t)), soon = periods.filter((p) => (p.start ?? 0) > t).sort((x, y) => x.start! - y.start!)[0], p = live ?? soon;
    if (!p || (!live && p.start! > t + 8 * 86400)) continue;
    const routes = new Set<string>(), stations = new Set<number>();
    let rank = 0;
    for (const x of a.informed_entity ?? []) {
      if (x.route_id && net.routes[pre + x.route_id]) routes.add(pre + x.route_id);
      if (x.stop_id) { const s = net.stop.get(pre ? `${pre}:${x.stop_id}` : String(x.stop_id).replace(/[NS]$/, "")); if (s != null) stations.add(s); }
      rank = Math.max(rank, Number(String(x["transit_realtime.mercury_entity_selector"]?.sort_order ?? "").split(":").at(-1)) || 0);
    }
    const title = english(a.header_text), type = String(m.alert_type ?? "Notice");
    if (!title || (!routes.size && !stations.size)) continue;
    out.push({ id: String(e.id), type: type.replace(/^Planned - /, "").replace(/(?<=\s)[A-Z](?=[a-z])/g, (c) => c.toLowerCase()), level: level(type), title, body: english(a.description_text), routes: [...routes], stations: [...stations], from: (p.start ?? 0) * 1000, until: p.end ? p.end * 1000 : null, updated: (m.updated_at ?? 0) * 1000, now: !!live, rank });
  }
  return out.sort((a, b) => Number(b.now) - Number(a.now) || (a.now ? b.rank - a.rank : a.from - b.from));
}

const when = (s: string) => {
  const m = /(\d+)\/(\d+)\/(\d+) (\d+):(\d+):\d+ ([AP])M/.exec(s ?? "");
  if (!m) return 0;
  const utc = Date.UTC(+m[3], +m[1] - 1, +m[2], (+m[4] % 12) + (m[6] === "P" ? 12 : 0), +m[5]);
  const shown = new Date(new Date(utc).toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC").getTime();
  return utc + (utc - shown);
};
export function readOutages(list: any[], now: number): Outage[] {
  return (Array.isArray(list) ? list : []).map((x) => ({
    id: `${x.equipment}|${x.outagedate}`, station: String(x.station ?? ""), routes: String(x.trainno ?? "").split("/").filter(Boolean), lift: x.equipmenttype === "EL", where: String(x.serving ?? ""), ada: x.ADA === "Y",
    from: when(x.outagedate), until: when(x.estimatedreturntoservice), why: String(x.reason ?? ""), now: x.isupcomingoutage !== "Y" && when(x.outagedate) <= now,
  })).sort((a, b) => Number(b.now) - Number(a.now) || a.from - b.from);
}
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The outage list names stations in its own way, so match on name and a shared line. */
export const outagesAt = (net: Net, list: Outage[], id: number) => {
  const s = net.stations[id];
  if (s.sys !== "subway") return [];
  const letters = new Set([s, ...net.joined(s)].flatMap((x) => x.routes.map((r) => net.routes[r].t))), a = squash(s.n);
  return list.filter((o) => { const b = squash(o.station); return (a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))) && o.routes.some((r) => letters.has(r) || (r === "S" && letters.has("S"))); });
};
