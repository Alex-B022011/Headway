import * as maplibre from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { metres, slice, type LngLat, type Net, type Sys } from "../core/net";
import { body, place, stuck, type Train } from "../core/trains";
import type { Trip } from "../core/plan";

maplibre.setWorkerUrl(workerUrl);

export type Theme = "dark" | "light";
const PAL = {
  dark: { land: "#1a2229", water: "#0e151b", park: "#1c2b28", edge: "#222c34", road: "#2b3640", major: "#34414c", building: "#222c34", label: "#94a3ae", halo: "#141b21", ink: "#fff", plate: "#0c1115", stop: "#e9eef1", rail: "#6d8296" },
  light: { land: "#f3f4f1", water: "#c4d7e1", park: "#d6e5cb", edge: "#d5dadb", road: "#ffffff", major: "#ffffff", building: "#e6e8e5", label: "#5c6870", halo: "#ffffff", ink: "#10161b", plate: "#ffffff", stop: "#ffffff", rail: "#7c90a3" },
};
const FONT = ["Archivo Variable", "Helvetica Neue", "Arial", "sans-serif"], BOLD = ["Archivo Variable", "Helvetica Neue Bold", "Arial Bold", "sans-serif"];
const CITY: [LngLat, LngLat] = [[-74.03, 40.575], [-73.76, 40.89]];
const z = (...s: [number, unknown][]) => ["interpolate", ["linear"], ["zoom"], ...s.flat()] as any;
const stripe: [number, number][] = [[8, 0.8], [10, 1.6], [12, 2.6], [14, 4], [16, 6], [18, 9]];
const width = (plus = 0, times = 1) => z(...stripe.map(([a, w]) => [a, w * times + plus] as [number, unknown])), offset = z(...stripe.map(([a, w]) => [a, ["*", ["get", "o"], w]] as [number, unknown]));
const none: FeatureCollection = { type: "FeatureCollection", features: [] };
const feat = (geometry: Geometry, properties = {}): Feature => ({ type: "Feature", geometry, properties });
const fc = (features: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features });
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const S = 2;

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): ImageData {
  const el = document.createElement("canvas"); el.width = w * S; el.height = h * S;
  const c = el.getContext("2d")!; c.scale(S, S); draw(c);
  return c.getImageData(0, 0, el.width, el.height);
}
const FACE = '"Archivo Variable", "Helvetica Neue", Arial, sans-serif';
function bullet(c: CanvasRenderingContext2D, x: number, y: number, r: number, t: string, bg: string, ink: string, shape: "disc" | "diamond" | "box") {
  c.fillStyle = bg; c.beginPath();
  if (shape === "disc") c.arc(x, y, r, 0, 7); else if (shape === "box") c.roundRect(x - r * 1.12, y - r * 0.86, r * 2.24, r * 1.72, r * 0.4); else { const q = r * 1.18; c.moveTo(x, y - q); c.lineTo(x + q, y); c.lineTo(x, y + q); c.lineTo(x - q, y); c.closePath(); }
  c.fill();
  c.fillStyle = ink; c.font = `700 ${r * (t.length > 2 ? 0.8 : t.length > 1 ? 1.05 : 1.42)}px ${FACE}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(t, x, y + r * 0.09);
}

export class LiveMap {
  readonly map: maplibre.Map;
  private ready: Promise<void>;
  private trains: Train[] = [];
  private shown = new Map<string, { at: LngLat; t: number }>();
  private frame = 0;
  private last = 0;
  private dot: maplibre.Marker | null = null;
  private pick: { train: string | null; route: string | null; station: number | null } = { train: null, route: null, station: null };
  private follow = false;
  private show: Record<Sys, boolean> = { subway: true, lirr: true, mnr: true };
  private pad = { top: 0, bottom: 0, left: 0, right: 0 };
  private theme: Theme;

  constructor(el: HTMLElement, private net: Net, theme: Theme, on: { station: (id: number) => void; train: (id: string) => void; drag: () => void; empty: () => void }) {
    this.theme = theme;
    const geo = (data: FeatureCollection = none) => ({ type: "geojson" as const, data, tolerance: 0.2 });
    this.map = new maplibre.Map({
      container: el, bounds: CITY, minZoom: 7.5, maxZoom: 18.5, maxBounds: [[-75.6, 39.9], [-71.2, 42.3]], attributionControl: false, fadeDuration: 150, dragRotate: false, pitchWithRotate: false,
      style: { version: 8, sources: {
        streets: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
        lines: geo(fc(net.data.lines.map(([c, o, sys, pts]) => feat({ type: "LineString", coordinates: pts }, { c, o, sys })))),
        stops: geo(fc(net.stations.map((s) => feat({ type: "Point", coordinates: s.at }, { id: s.id, n: s.n, sys: s.sys, b: s.sys === "subway" ? `b-${this.letters(s.routes).join("")}` : "", r: `,${s.routes.join(",")},`, w: s.sys === "subway" ? s.routes.length : 0 })))),
        path: geo(), done: geo(), pin: geo(),
      }, layers: this.layers(theme) },
    });
    const m = this.map;
    m.touchZoomRotate.disableRotation(); m.touchPitch.disable();
    m.addControl(new maplibre.AttributionControl({ compact: true, customAttribution: "Live data: MTA" }), "top-left");
    m.once("idle", () => setTimeout(() => el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"), 3500));
    m.getCanvas().setAttribute("aria-label", "Live map of New York trains");
    this.images();
    this.ready = new Promise((ok) => m.once("load", () => ok()));
    m.on("click", (e) => {
      const t = this.hit(e.point.x, e.point.y, 20);
      const near = (r: number, layers: string[]) => m.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: layers.filter((l) => m.getLayer(l)) })
        .map((f) => { const p = m.project((f.geometry as any).type === "Point" ? (f.geometry as any).coordinates : e.lngLat); return { f, d: Math.hypot(p.x - e.point.x, p.y - e.point.y) }; }).sort((a, b) => a.d - b.d)[0];
      const s = near(18, ["stops", "rail-stops"]);
      if (t && (!s || t.d <= s.d + 6)) on.train(t.id); else if (s) on.station(s.f.properties.id); else on.empty();
    });
    m.on("dragstart", () => { if (this.follow) on.drag(); });
    m.on("mousemove", (e) => { m.getCanvas().style.cursor = this.hit(e.point.x, e.point.y, 13) || m.queryRenderedFeatures(e.point, { layers: ["stops", "rail-stops"].filter((l) => m.getLayer(l)) }).length ? "pointer" : ""; });
    m.on("error", () => { /* street tiles are optional: tracks, stations and trains still draw */ });
    const layer = document.createElement("canvas"); layer.className = "trains"; m.getCanvasContainer().appendChild(layer); this.pen = layer.getContext("2d")!;
    m.on("render", () => this.paint());
    const loop = (t: number) => { this.frame = requestAnimationFrame(loop); this.draw(t); };
    this.frame = requestAnimationFrame(loop);
    if (location.hash.includes("debug")) (window as any).liveMap = this;
  }
  destroy() { cancelAnimationFrame(this.frame); this.map.remove(); }

  private letters(routes: string[]) { return [...new Set(routes.map((r) => this.net.routes[r].t))]; }
  private images() {
    const m = this.map;
    for (const s of this.net.stations) if (s.sys === "subway") {
      const l = this.letters(s.routes), id = `b-${l.join("")}`;
      if (l.length && !m.hasImage(id)) m.addImage(id, paint(l.length * 15, 15, (c) => l.forEach((t, i) => { const r = Object.values(this.net.routes).find((x) => x.t === t)!; bullet(c, 7.5 + i * 15, 7.5, 6.8, t, r.c, r.k, "disc"); })), { pixelRatio: S });
    }
  }

  private alpha = new Map<string, number>();
  private born = 0;
  /** Opacity moves toward its goal, so trains fade in, out and back instead of blinking. */
  private fade(id: string, goal: number, dt: number) { const a = this.alpha.get(id) ?? 0, n = calm() ? goal : a + (goal - a) * (1 - Math.exp(-dt / 160)); this.alpha.set(id, n); return n; }
  private pen!: CanvasRenderingContext2D;
  private marks = new Map<string, HTMLCanvasElement>();
  private dots: { id: string; r: string; at: LngLat; h: number; go: boolean; late: number; dim: boolean; a: number; pick: boolean; body: LngLat[] | null; x: number; y: number }[] = [];
  private hit(x: number, y: number, reach: number) { let best: { id: string; d: number } | null = null; for (const p of this.dots) { const d = Math.hypot(p.x - x, p.y - y) + (p.dim ? 6 : 0); if (d < reach && (!best || d < best.d)) best = { id: p.id, d }; } return best; }
  /** A line's bullet on a white edge, drawn once per size. */
  private mark(id: string, r: number): HTMLCanvasElement {
    const k = `${id}${r}`, hit = this.marks.get(k);
    if (hit) return hit;
    const R = this.net.routes[id], shape = R.sys !== "subway" ? "box" : /X$/.test(id) ? "diamond" : "disc", t = R.sys === "lirr" ? "LI" : R.sys === "mnr" ? "MN" : R.t, el = document.createElement("canvas"), q = Math.min(3, devicePixelRatio || 1), n = r * 3.4;
    el.width = el.height = Math.ceil(n * q);
    const c = el.getContext("2d")!; c.scale(q, q); c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 4 * q; c.shadowOffsetY = q; bullet(c, n / 2, n / 2, r * 1.2, "", "#fff", "#fff", shape); c.shadowColor = "transparent"; bullet(c, n / 2, n / 2, r, t, R.c, R.k, shape);
    if (document.fonts.check('700 12px "Archivo Variable"')) this.marks.set(k, el);
    return el;
  }
  /** Draws every train over the map. Runs with each map frame, so trains never lag behind a drag. */
  private paint() {
    const c = this.pen, m = this.map, el = c.canvas, w = m.getContainer().clientWidth, h = m.getContainer().clientHeight, q = Math.min(3, devicePixelRatio || 1), zoom = m.getZoom();
    if (el.width !== Math.round(w * q) || el.height !== Math.round(h * q)) { el.width = Math.round(w * q); el.height = Math.round(h * q); }
    c.setTransform(q, 0, 0, q, 0, 0); c.clearRect(0, 0, w, h); c.lineCap = c.lineJoin = "round";
    const far = zoom < 11.6, r0 = far ? Math.max(1.9, 1.9 + (zoom - 8) * 0.8) : Math.min(12, 6.2 + (zoom - 11.6) * 1.35), side = far ? 1.2 : Math.min(7, 2.6 + (zoom - 11.6) * 1.1), list = this.dots;
    for (const p of list) { const s = m.project(p.at), a = (p.h * Math.PI) / 180; p.x = s.x + (p.go ? Math.cos(a) * side : 0); p.y = s.y + (p.go ? Math.sin(a) * side : 0); }
    // The first trains spread outward from the middle of the view.
    const age = performance.now() - this.born, grow = (p: { x: number; y: number }) => { if (age > 2200 || calm()) return 1; const t = Math.max(0, Math.min(1, (age - Math.hypot(p.x - w / 2, p.y - h * 0.3) * 2.4) / 420)); return t === 0 ? 0 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2; };
    if (zoom >= 12.8) { const wide = Math.min(20, 3 + (zoom - 12.8) * 2.7); for (const p of list) if (p.body) {
      const a = (p.h * Math.PI) / 180, dx = p.go ? Math.cos(a) * side : 0, dy = p.go ? Math.sin(a) * side : 0;
      c.globalAlpha = p.a * grow(p); c.beginPath(); p.body.forEach((b, i) => { const s = m.project(b); if (i) c.lineTo(s.x + dx, s.y + dy); else c.moveTo(s.x + dx, s.y + dy); });
      c.strokeStyle = "#fff"; c.lineWidth = wide + 3.5; c.stroke(); c.strokeStyle = this.net.routes[p.r].c; c.lineWidth = wide; c.stroke();
    } }
    for (const p of list) {
      if (p.x < -40 || p.y < -40 || p.x > w + 40 || p.y > h + 40) continue;
      const k = grow(p), r = r0 * (0.4 + 0.6 * k) * (p.pick ? 1.25 : 1);
      if (k <= 0) continue;
      c.globalAlpha = p.a * Math.min(1, k);
      if (p.pick && !calm()) { const w = (performance.now() % 1800) / 1800; c.strokeStyle = this.net.routes[p.r].c; c.globalAlpha = (1 - w) * 0.8; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, r * (1.2 + w * 1.5), 0, 7); c.stroke(); c.globalAlpha = p.a; }
      if (p.late && !p.dim) { c.fillStyle = p.late > 1 ? "rgba(255,77,70,.5)" : "rgba(245,165,36,.5)"; c.beginPath(); c.arc(p.x, p.y, r * 1.2 + (far ? 2.5 : 5), 0, 7); c.fill(); }
      if (far) { c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.fillStyle = this.net.routes[p.r].c; c.fill(); c.lineWidth = Math.max(0.8, r * 0.3); c.strokeStyle = "#fff"; c.stroke(); continue; }
      if (p.go) { c.save(); c.translate(p.x, p.y); c.rotate((p.h * Math.PI) / 180); c.fillStyle = "#fff"; c.beginPath(); c.moveTo(0, -r * 1.95); c.lineTo(r * 0.72, -r * 0.95); c.lineTo(-r * 0.72, -r * 0.95); c.closePath(); c.fill(); c.restore(); }
      const i = this.mark(p.r, Math.round(r * 2) / 2), n = i.width / q; c.drawImage(i, p.x - n / 2, p.y - n / 2, n, n);
    }
    c.globalAlpha = 1;
  }

  private layers(theme: Theme): maplibre.LayerSpecification[] {
    const C = PAL[theme], src = { source: "streets" } as const;
    const road = (id: string, classes: string[], colour: string, w: [number, number][], minzoom: number): maplibre.LayerSpecification => ({ ...src, id, minzoom, type: "line", "source-layer": "transportation", filter: ["in", ["get", "class"], ["literal", classes]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": colour, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], ...w.flat()] as any } });
    const track = { type: "line" as const, source: "lines", layout: { "line-join": "round" as const, "line-cap": "round" as const } }, sub: any = ["==", ["get", "sys"], "subway"];
    return [
      { id: "land", type: "background", paint: { "background-color": C.land } },
      { ...src, id: "green", type: "fill", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["grass", "wood"]]], paint: { "fill-color": C.park, "fill-opacity": z([8, 0.5], [12, 1]) } },
      { ...src, id: "parks", type: "fill", "source-layer": "park", paint: { "fill-color": C.park } },
      { ...src, id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": C.water } },
      { ...src, id: "buildings", minzoom: 15, type: "fill", "source-layer": "building", paint: { "fill-color": C.building, "fill-opacity": z([15, 0], [16, 1]) } },
      road("minor", ["minor", "tertiary", "service"], C.road, [[12.5, 0.4], [15, 3], [18, 18]], 12.5), road("major", ["primary", "secondary", "trunk", "motorway"], C.major, [[9, 0.4], [12, 1.2], [15, 5.5], [18, 28]], 9),
      { ...src, id: "borders", type: "line", "source-layer": "boundary", filter: ["==", ["get", "admin_level"], 4], paint: { "line-color": C.label, "line-opacity": 0.35, "line-dasharray": [3, 3] } },
      { ...src, id: "street-names", minzoom: 15, type: "symbol", "source-layer": "transportation_name", filter: ["!", ["in", ["get", "class"], ["literal", ["path", "rail", "transit", "service"]]]], layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": FONT, "text-size": z([14, 10.5], [17, 13]) }, paint: { "text-color": C.label, "text-halo-color": C.halo, "text-halo-width": 1.2 } },
      { id: "rail-edge", ...track, filter: ["!", sub], paint: { "line-color": C.plate, "line-width": width(1.6, 0.8), "line-opacity": 0.6 } },
      { id: "rail", ...track, filter: ["!", sub], paint: { "line-color": theme === "dark" ? ["get", "c"] : C.rail, "line-width": width(0, 0.75) } },
      { id: "track-edge", ...track, filter: sub, paint: { "line-color": C.plate, "line-width": width(1.8), "line-offset": offset } },
      { id: "track", ...track, filter: sub, paint: { "line-color": ["get", "c"], "line-width": width(), "line-offset": offset } },
      { id: "path-edge", type: "line", source: "path", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.ink, "line-width": width(5) } },
      { id: "path", type: "line", source: "path", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": width(2) } },
      { id: "walk", type: "line", source: "done", layout: { "line-cap": "round" }, paint: { "line-color": C.ink, "line-width": 4, "line-dasharray": [0.1, 2] } },
      { ...src, id: "places", maxzoom: 14, type: "symbol", "source-layer": "place", filter: ["in", ["get", "class"], ["literal", ["city", "town", "suburb", "neighbourhood"]]], layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": FONT, "text-size": z([8, 11], [13, 13.5]), "text-max-width": 7, "text-letter-spacing": 0.02, "symbol-sort-key": ["get", "rank"] }, paint: { "text-color": C.label, "text-halo-color": C.halo, "text-halo-width": 1.2 } },
      { id: "rail-stops", type: "circle", source: "stops", filter: ["!", sub], minzoom: 9, paint: { "circle-radius": z([9, 1.6], [13, 4.5], [16, 8]), "circle-color": C.stop, "circle-stroke-color": C.plate, "circle-stroke-width": z([9, 0.6], [13, 1.8]), "circle-stroke-opacity": 1 } },
      { id: "stops", type: "circle", source: "stops", filter: sub, minzoom: 10.4, paint: { "circle-radius": z([10.4, 1.1], [12, 2.7], [14, 5], [17, 9]), "circle-color": C.stop, "circle-stroke-color": theme === "dark" ? C.plate : C.ink, "circle-stroke-width": z([10.4, 0.5], [14, 2]) } },
      { id: "stop-names", type: "symbol", source: "stops", filter: sub, minzoom: 12.4, layout: { "text-field": ["step", ["zoom"], ["get", "n"], 14, ["format", ["get", "n"], {}, "\n", {}, ["image", ["get", "b"]], {}]] as any, "text-font": BOLD, "text-size": z([12.4, 11], [16, 13.5]), "text-anchor": "left", "text-offset": [0.95, 0], "text-max-width": 10, "text-justify": "left", "text-line-height": 1.22, "symbol-sort-key": ["-", 0, ["get", "w"]] }, paint: { "text-color": C.ink, "text-halo-color": C.halo, "text-halo-width": 1.8 } },
      { id: "rail-names", type: "symbol", source: "stops", filter: ["!", sub], minzoom: 10.2, layout: { "text-field": ["get", "n"], "text-font": BOLD, "text-size": z([10, 10.5], [15, 14]), "text-anchor": "left", "text-offset": [0.9, 0], "text-max-width": 9, "text-justify": "left" }, paint: { "text-color": C.ink, "text-halo-color": C.halo, "text-halo-width": 1.6 } },
      { id: "chosen", type: "circle", source: "pin", paint: { "circle-radius": z([9, 7], [14, 12]), "circle-color": C.ink, "circle-stroke-color": C.plate, "circle-stroke-width": 4 } },
    ];
  }

  setTheme(t: Theme) {
    if (t === this.theme) return;
    this.theme = t;
    void this.ready.then(() => { for (const l of this.layers(t)) { for (const [k, v] of Object.entries((l as any).paint ?? {})) this.map.setPaintProperty(l.id, k as any, v as any); } this.emphasis(); });
  }
  setShow(s: Record<Sys, boolean>) { this.show = s; void this.ready.then(() => { const any = s.lirr || s.mnr, f: any = ["in", ["get", "sys"], ["literal", (["lirr", "mnr"] as Sys[]).filter((k) => s[k])]]; for (const id of ["rail", "rail-edge", "rail-stops", "rail-names"]) { this.map.setLayoutProperty(id, "visibility", any ? "visible" : "none"); this.map.setFilter(id, f); } for (const id of ["track", "track-edge", "stops", "stop-names"]) this.map.setLayoutProperty(id, "visibility", s.subway ? "visible" : "none"); }); }
  setPad(p: Partial<typeof this.pad>) { this.pad = { ...this.pad, ...p }; }
  setTrains(t: Train[]) { this.trains = t; }

  choose(p: typeof this.pick, follow: boolean) {
    this.pick = p; this.follow = follow; this.faded = performance.now() + 700;
    void this.ready.then(() => { this.emphasis(); cancelAnimationFrame(this.drawing); if (p.route) { const o = this.net.data.orders[p.route.replace(/X$/, "")] ?? [], at = (x: number) => (x < 0 ? -x - 1 : x); this.reveal(o.flatMap((x, i) => (i && x >= 0 ? [feat({ type: "LineString", coordinates: this.net.path(at(o[i - 1]), x).pts }, { c: this.net.routes[p.route!].c })] : []))); this.hasTrace = true; } this.source("pin").setData(p.station == null ? none : fc([feat({ type: "Point", coordinates: this.net.stations[p.station].at })])); });
  }
  private source(id: string) { return this.map.getSource(id) as maplibre.GeoJSONSource; }
  /** Fades everything except the line or train being looked at. */
  private emphasis() {
    const m = this.map, { route, train } = this.pick, r = route ? this.net.routes[route] : null, quiet = !!train || this.routed;
    const only = (on: number, off: number): any => (r || quiet ? off : on);
    m.setPaintProperty("track", "line-opacity", only(1, 0.22)); m.setPaintProperty("track-edge", "line-opacity", only(1, 0.1)); m.setPaintProperty("rail", "line-opacity", r || quiet ? 0.25 : 0.85);
    const mine: any = r ? ["case", ["in", `,${route},`, ["get", "r"]], 1, 0.15] : 1;
    for (const id of ["stops", "rail-stops"]) m.setPaintProperty(id, "circle-opacity", mine); for (const id of ["stop-names", "rail-names"]) m.setPaintProperty(id, "text-opacity", mine);
  }
  private faded = 0;
  private drawing = 0;
  /** Draws a line from its start to its end over most of a second. */
  private reveal(list: Feature[]) {
    cancelAnimationFrame(this.drawing);
    const lines = list.map((f) => (f.geometry as any).coordinates as LngLat[]), size = lines.map((l) => l.reduce((s, p, i) => (i ? s + metres(l[i - 1], p) : 0), 0)), total = size.reduce((a, b) => a + b, 0), t0 = performance.now(), src = this.source("path");
    if (calm() || total < 1) { src.setData(fc(list)); return; }
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 850), want = total * (1 - (1 - k) ** 3); let left = want;
      if (k === 1) { src.setData(fc(list)); return; }
      const out: Feature[] = [];
      for (let i = 0; i < lines.length && left > 0; i++) {
        if (size[i] <= left) { out.push(list[i]); left -= size[i]; continue; }
        const pts: LngLat[] = [lines[i][0]]; let d = 0;
        for (let j = 1; j < lines[i].length; j++) { const a = lines[i][j - 1], b = lines[i][j], m = metres(a, b); if (d + m >= left) { const f = m ? (left - d) / m : 0; pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); break; } pts.push(b); d += m; }
        if (pts.length > 1) out.push({ ...list[i], geometry: { type: "LineString", coordinates: pts } }); left = 0;
      }
      src.setData(fc(out)); this.drawing = requestAnimationFrame(step);
    };
    this.drawing = requestAnimationFrame(step);
  }
  private routed = false;
  private riding = new Set<string>();

  /** Draws a planned trip, or clears it. */
  route(trip: Trip | null, from?: LngLat, to?: LngLat) {
    void this.ready.then(() => {
      cancelAnimationFrame(this.drawing); this.routed = !!trip; this.riding = new Set(trip?.legs.flatMap((l) => (l.ride.train ? [l.ride.train.id] : [])));
      if (!trip || !from || !to) { this.source("path").setData(none); this.source("done").setData(none); return this.emphasis(); }
      const at = (s: number) => this.net.stations[s].at, rides: Feature[] = [], walks: LngLat[][] = [[from, at(trip.start)], [at(trip.end), to]];
      trip.legs.forEach((l, i) => {
        const pts: LngLat[] = [];
        for (let k = l.from + 1; k <= l.to; k++) pts.push(...this.net.path(l.ride.stops[k - 1].s, l.ride.stops[k].s).pts);
        rides.push(feat({ type: "LineString", coordinates: pts }, { c: this.net.routes[l.ride.route].c }));
        const n = trip.legs[i + 1]; if (n && l.ride.stops[l.to].s !== n.ride.stops[n.from].s) walks.push([at(l.ride.stops[l.to].s), at(n.ride.stops[n.from].s)]);
      });
      this.reveal(rides); this.faded = performance.now() + 700; this.source("done").setData(fc(walks.map((w) => feat({ type: "LineString", coordinates: w })))); this.emphasis();
    });
  }
  fitTrip(trip: Trip, from: LngLat, to: LngLat) { this.fit([from, to, ...trip.legs.flatMap((l) => l.ride.stops.slice(l.from, l.to + 1).map((s) => this.net.stations[s.s].at))]); }
  fit(pts: LngLat[], max = 14.5) {
    const b = new maplibre.LngLatBounds(); pts.forEach((p) => b.extend(p));
    const p = this.pad; this.map.fitBounds(b, { padding: { top: p.top + 40, bottom: p.bottom + 40, left: p.left + 40, right: p.right + 60 }, maxZoom: max, duration: calm() ? 0 : 900 });
  }
  /** Middle of the part of the map not covered by panels. */
  private shift(): [number, number] { const p = this.pad; return [(p.left - p.right) / 2, (p.top - p.bottom) / 2]; }
  city() { this.fit(CITY, 11.5); }
  fly(at: LngLat, zoom = 14.2) { this.map.easeTo({ center: at, zoom: Math.max(this.map.getZoom(), zoom), offset: this.shift(), duration: calm() ? 0 : 900, easing: (t) => 1 - (1 - t) ** 3 }); }
  me(at: LngLat | null) {
    if (!at) { this.dot?.remove(); this.dot = null; return; }
    if (!this.dot) { const el = document.createElement("div"); el.className = "me"; this.dot = new maplibre.Marker({ element: el }).setLngLat(at).addTo(this.map); } else this.dot.setLngLat(at);
  }
  where(id: string): LngLat | null { return this.shown.get(id)?.at ?? null; }

  private draw(t: number) {
    const zoom = this.map.getZoom(), gap = (this.born && t - this.born < 2300) || this.faded > t ? 16 : zoom > 13 || this.follow ? 30 : zoom > 11 ? 60 : 160;
    if (t - this.last < gap ||  document.hidden) return;
    const dt = Math.min(1500, t - this.last); this.last = t;
    const now = Date.now(), v = this.map.getBounds(), px = 0.15 * (v.getEast() - v.getWest()), py = 0.15 * (v.getNorth() - v.getSouth()), dots: typeof this.dots = [], { train, route } = this.pick, ease = 1 - Math.exp(-dt / 900), alive = new Set<string>();
    for (const x of this.trains) {
      if (!this.show[x.sys] && x.id !== train) continue;
      const s = place(this.net, x, now);
      if (!s) continue;
      alive.add(x.id);
      // Glide to corrected positions; only jump when the feed moved it a long way.
      const old = this.shown.get(x.id), gapDeg = old ? Math.hypot(s.at[0] - old.at[0], s.at[1] - old.at[1]) : 1;
      const at: LngLat = old && gapDeg < 0.03 && t - old.t < 4000 ? [old.at[0] + (s.at[0] - old.at[0]) * ease, old.at[1] + (s.at[1] - old.at[1]) * ease] : s.at;
      this.shown.set(x.id, { at, t });
      if (x.id !== train && (at[0] < v.getWest() - px || at[0] > v.getEast() + px || at[1] < v.getSouth() - py || at[1] > v.getNorth() + py)) continue;
      if (route && route.replace(/X$/, "") !== x.route.replace(/X$/, "") && x.id !== train) continue;
      const wait = stuck(this.net, x, now), late = wait ? 2 : (x.late ?? 0) >= 600 ? 2 : (x.late ?? 0) >= 300 ? 1 : 0;
      const dim = train ? x.id !== train : this.routed ? !this.riding.has(x.id) : false;
      const b = zoom >= 12.8 ? body(this.net, x, s) : null, dx = at[0] - s.at[0], dy = at[1] - s.at[1];
      dots.push({ id: x.id, r: x.route, at, h: s.bearing, go: !!s.path, late, dim, a: this.fade(x.id, dim ? 0.22 : 1, dt), pick: x.id === train, body: b && b.map(([p, q]): LngLat => [p + dx, q + dy]), x: 0, y: 0 });
    }
    for (const k of this.alpha.keys()) if (!alive.has(k)) this.alpha.delete(k);
    if (this.shown.size > alive.size + 60) for (const k of this.shown.keys()) if (!alive.has(k)) this.shown.delete(k);
    if (!this.born && dots.length) this.born = performance.now();
    this.dots = dots.sort((a, b) => Number(b.dim) - Number(a.dim) || a.late - b.late || (a.id < b.id ? -1 : 1)); this.paint();
    const sel = train ? this.trains.find((x) => x.id === train) : null;
    if (sel && !this.routed && t - this.traced > 900) {
      this.traced = t;
      const r = this.net.routes[sel.route], s = place(this.net, sel, now), out: LngLat[] = [];
      if (s?.path) out.push(...slice(s.path, s.d, s.path.len));
      for (let i = sel.next + (s?.path && sel.state === "at" ? 2 : 1); i < sel.calls.length; i++) out.push(...this.net.path(sel.calls[i - 1].s, sel.calls[i].s).pts);
      this.source("path").setData(out.length > 1 ? fc([feat({ type: "LineString", coordinates: out }, { c: r.c })]) : none); this.hasTrace = true;
    } else if (!sel && !route && this.hasTrace && !this.routed) { this.hasTrace = false; this.source("path").setData(none); }
    if (this.follow && train && !this.map.isZooming()) { const at = this.where(train); if (at && t > this.hold) this.map.easeTo({ center: at, offset: this.shift(), duration: 60, easing: (x) => x }); }
  }
  private traced = 0;
  private hasTrace = false;
  private hold = 0;
  /** Flies to a train, then stays with it. */
  chase(id: string) {
    const x = this.trains.find((t) => t.id === id), at = this.where(id) ?? (x && place(this.net, x, Date.now())?.at) ?? (x && this.net.stations[x.calls[x.next].s].at);
    if (!at) return;
    this.hold = performance.now() + 950; this.fly(at, 14.6);
  }
}
