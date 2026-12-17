// The fixed part of the system: stations, lines, and the rails between them.
export type LngLat = [number, number];
export type Sys = "subway" | "lirr" | "mnr";
export interface Station { id: number; n: string; area: string; sys: Sys; cx: number | null; at: LngLat; routes: string[]; stops: [string, string, string][]; ada: 0 | 1 | 2 }
export interface Route { id: string; t: string; n: string; c: string; k: string; sys: Sys }
export interface NetworkData { built: string; stations: Omit<Station, "id">[]; routes: Record<string, Omit<Route, "id">>; rails: { p: number[]; s: number[] }[]; lines: [string, number, Sys, LngLat[]][]; orders: Record<string, number[]> }
export interface Path { pts: LngLat[]; at: number[]; len: number }

const KX = 84400, KY = 111050;
export const metres = (a: LngLat, b: LngLat) => Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY);
const measure = (pts: LngLat[]): Path => { const at = [0]; for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + metres(pts[i - 1], pts[i])); return { pts, at, len: at[at.length - 1] }; };

/** The point `d` metres along, and the heading there in degrees from north. */
export function along(p: Path, d: number): { at: LngLat; bearing: number } {
  const { pts, at } = p, x = Math.max(0, Math.min(p.len, d));
  if (pts.length < 2) return { at: pts[0], bearing: 0 };
  let lo = 1, hi = at.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] < x) lo = m + 1; else hi = m; }
  const a = pts[lo - 1], b = pts[lo], f = at[lo] > at[lo - 1] ? (x - at[lo - 1]) / (at[lo] - at[lo - 1]) : 0;
  return { at: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], bearing: (Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180) / Math.PI };
}
/** The stretch of rail between two distances: how a train's body follows a curve. */
export function slice(p: Path, from: number, to: number): LngLat[] {
  const a = Math.max(0, from), b = Math.min(p.len, to), out: LngLat[] = [along(p, a).at];
  for (let i = 0; i < p.at.length; i++) if (p.at[i] > a && p.at[i] < b) out.push(p.pts[i]);
  out.push(along(p, b).at);
  return out;
}
/** Nearest place on a path to a GPS reading. */
export function nearestOn(p: Path, q: LngLat): { d: number; off: number } {
  let off = Infinity, d = 0;
  for (let i = 1; i < p.pts.length; i++) {
    const a = p.pts[i - 1], b = p.pts[i], dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, l = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * KX * dx + (q[1] - a[1]) * KY * dy) / l)), m = Math.hypot((q[0] - a[0]) * KX - t * dx, (q[1] - a[1]) * KY - t * dy);
    if (m < off) { off = m; d = p.at[i - 1] + t * Math.sqrt(l); }
  }
  return { d, off };
}

export class Net {
  readonly stations: Station[];
  readonly routes: Record<string, Route>;
  /** Platform ids used by the live feeds, without the subway's N or S. */
  readonly stop = new Map<string, number>();
  private label = new Map<string, [string, string]>();
  private on = new Map<number, { rail: number; pt: number }[]>();
  private hops = new Map<number, Map<number, [number, number, number, number]>>(); // a -> b -> [rail, from, to, metres]
  private cache = new Map<string, Path>();
  constructor(readonly data: NetworkData) {
    this.stations = data.stations.map((s, id) => ({ ...s, id }));
    this.routes = Object.fromEntries(Object.entries(data.routes).map(([id, r]) => [id, { ...r, id }]));
    for (const s of this.stations) for (const [id, n, so] of s.stops) { this.stop.set(id, s.id); this.label.set(id, [n, so]); }
    data.rails.forEach((r, rail) => {
      const pts = this.points(rail), at = measure(pts).at;
      for (let i = 0; i < r.s.length; i += 2) {
        this.on.set(r.s[i], [...(this.on.get(r.s[i]) ?? []), { rail, pt: r.s[i + 1] }]);
        if (!i) continue;
        const [a, pa, b, pb] = [r.s[i - 2], r.s[i - 1], r.s[i], r.s[i + 1]], d = at[pb] - at[pa];
        for (const [x, px, y, py] of [[a, pa, b, pb], [b, pb, a, pa]]) { const m = this.hops.get(x) ?? new Map(); if (!m.has(y) || m.get(y)![3] > d) m.set(y, [rail, px, py, d]); this.hops.set(x, m); }
      }
    });
  }
  private points(rail: number): LngLat[] { const p = this.data.rails[rail].p, out: LngLat[] = []; for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]]); return out; }
  private cut(rail: number, a: number, b: number): LngLat[] { const pts = this.points(rail); return a < b ? pts.slice(a, b + 1) : pts.slice(b, a + 1).reverse(); }

  /** What riders see on the sign for one direction of a platform, such as "Uptown & The Bronx". */
  sign(stop: string, north: boolean): string {
    const l = this.label.get(stop)?.[north ? 0 : 1];
    return !l ? (north ? "Northbound" : "Southbound") : l;
  }

  /** Rails from one station to another, following real track even on a reroute. */
  path(a: number, b: number): Path {
    const k = `${a}|${b}`, hit = this.cache.get(k);
    if (hit) return hit;
    let best: LngLat[] | null = null, len = Infinity;
    for (const x of this.on.get(a) ?? []) for (const y of this.on.get(b) ?? []) if (x.rail === y.rail && x.pt !== y.pt) {
      const pts = this.cut(x.rail, x.pt, y.pt), l = measure(pts).len;
      if (l < len) { best = pts; len = l; }
    }
    const direct = metres(this.stations[a].at, this.stations[b].at);
    if (!best && this.stations[a].sys === this.stations[b].sys) best = this.chain(a, b, direct * 2.5 + 800);
    const p = measure(best ?? [this.stations[a].at, this.stations[b].at]);
    this.cache.set(k, p);
    return p;
  }
  private chain(a: number, b: number, limit: number): LngLat[] | null {
    const dist = new Map([[a, 0]]), from = new Map<number, number>(), open = new Set([a]);
    while (open.size) {
      let u = -1, d = Infinity;
      for (const x of open) if (dist.get(x)! < d) { d = dist.get(x)!; u = x; }
      if (u === b) break;
      open.delete(u);
      for (const [v, h] of this.hops.get(u) ?? []) { const n = d + h[3]; if (n < limit && n < (dist.get(v) ?? Infinity)) { dist.set(v, n); from.set(v, u); open.add(v); } }
    }
    if (!dist.has(b)) return null;
    const out: LngLat[] = [];
    for (let v = b; v !== a; v = from.get(v)!) { const h = this.hops.get(from.get(v)!)!.get(v)!; out.unshift(...this.cut(h[0], h[1], h[2]).slice(0, out.length ? -1 : undefined)); }
    return out;
  }

  near(at: LngLat, limit = Infinity) { return this.stations.map((s) => ({ s, d: metres(s.at, at) })).filter((x) => x.d <= limit).sort((a, b) => a.d - b.d); }
  /** Stations reachable without leaving the building. */
  joined(s: Station) { return s.cx == null ? [] : this.stations.filter((o) => o.cx === s.cx && o.id !== s.id); }
}
