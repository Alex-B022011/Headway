import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ALERTS, FEEDS, OUTAGES, get as fetchFeed, parse } from "./core/feed";
import { readAlerts, readOutages, type Alert, type Outage } from "./core/alerts";
import type { LngLat, Net, Sys } from "./core/net";
import type { Timetable } from "./core/timetable";
import { arrivals, build, type Arrival, type Train } from "./core/trains";
import type { Trip } from "./core/plan";

export type Page = { p: "station"; id: number } | { p: "train"; id: string } | { p: "line"; id: string } | { p: "lifts" } | { p: "soon" };
export type Tab = "near" | "trip" | "status";
export interface Place { name: string; at: LngLat; station?: number; me?: boolean }
export type Sheet = "peek" | "half" | "full";

interface UI { tab: Tab; stack: Page[]; sheet: Sheet; search: null | "any" | "from" | "to"; me: LngLat | null; locating: boolean; denied: boolean; follow: boolean; dir: "in" | "out" | "flat"; from: Place | null; to: Place | null; trip: Trip | null; toast: string | null }
export const useUI = create<UI>()(() => ({ tab: "near", stack: [], sheet: "half", search: null, me: null, locating: false, denied: false, follow: false, dir: "flat", from: null, to: null, trip: null, toast: null }));
export const ui = useUI.getState, setUI = useUI.setState;
export const open = (page: Page) => setUI((s) => ({ stack: [...s.stack.filter((x) => JSON.stringify(x) !== JSON.stringify(page)), page].slice(-12), search: null, sheet: s.sheet === "peek" ? "half" : s.sheet, follow: page.p === "train", dir: "in" }));
export const back = () => setUI((s) => ({ stack: s.stack.slice(0, -1), follow: false, dir: "out" }));
export const go = (tab: Tab) => setUI((s) => ({ tab, stack: [], search: null, follow: false, dir: "flat", sheet: s.sheet === "peek" ? "half" : s.sheet }));
export const here = () => ui().stack.at(-1) ?? null;
let toastTimer = 0;
export const toast = (t: string) => { clearTimeout(toastTimer); setUI({ toast: t }); toastTimer = window.setTimeout(() => setUI({ toast: null }), 4200); };

interface Prefs { saved: number[]; names: string[]; theme: "auto" | "dark" | "light"; rail: boolean; gps: boolean; show: Record<Sys, boolean>; recent: Place[] }
export const usePrefs = create<Prefs>()(persist((): Prefs => ({ saved: [], names: [], theme: "dark", rail: false, gps: false, show: { subway: true, lirr: true, mnr: true }, recent: [] }), { name: "headway", version: 1 }));
/** Stars are kept by platform id, so a data refresh can't move them to another station. */
export const star = (net: Net, id: number) => usePrefs.setState((p) => { const k = net.stations[id].stops[0][0]; return { names: p.names.includes(k) ? p.names.filter((x) => x !== k) : [...p.names, k] }; });
export const remember = (p: Place) => { if (!p.me) usePrefs.setState((s) => ({ recent: [p, ...s.recent.filter((x) => x.name !== p.name)].slice(0, 6) })); };

interface Live { trains: Train[]; byId: Map<string, Train>; arrivals: Map<number, Arrival[]>; alerts: Alert[]; outages: Outage[]; updated: number; down: Sys[]; offline: boolean; alertsAt: number }
export const useLive = create<Live>()(() => ({ trains: [], byId: new Map(), arrivals: new Map(), alerts: [], outages: [], updated: 0, down: [], offline: false, alertsAt: 0 }));

const EVERY = 20_000, NOTICES = 90_000;
/** Keeps everything fresh while the app is on screen. */
export function watch(net: Net, tt: () => Timetable | null): () => void {
  let timer = 0, notices = 0, busy = false, stopped = false;
  const kept = new Map<string, { trains: Train[]; at: number }>();
  const run = async () => {
    clearTimeout(timer);
    if (stopped || busy || document.hidden) return;
    busy = true;
    const old = useLive.getState().byId, down = new Set<Sys>();
    const publish = () => {
      const now = Date.now(), seen = new Set<string>(), trains = [...kept.values()].filter((k) => k.at > now - 240_000).flatMap((k) => k.trains).filter((t) => !seen.has(t.id) && seen.add(t.id));
      useLive.setState({ trains, byId: new Map(trains.map((t) => [t.id, t])), arrivals: arrivals(trains) });
    };
    let good = 0;
    await Promise.all(FEEDS.map(async (f) => {
      try { const feed = parse(await (await fetchFeed(f.url)).arrayBuffer()), now = Date.now(); kept.set(f.url, { trains: build(net, tt(), f.sys, feed, now, old, f.lettered), at: now }); good++; }
      catch { down.add(f.sys); }
    }));
    if (stopped) return;
    if (good) { publish(); useLive.setState({ updated: Date.now(), down: [...down], offline: false }); } else useLive.setState({ offline: true });
    busy = false;
    if (good && Date.now() - notices > NOTICES) {
      notices = Date.now();
      const [alerts, out] = await Promise.all([Promise.allSettled(ALERTS.map(async (u) => readAlerts(net, await (await fetchFeed(u, 25000)).json(), /(subway|lirr|mnr)-/.exec(u)![1], Date.now()))), fetchFeed(OUTAGES, 25000).then((r) => r.json()).then((j) => readOutages(j, Date.now())).catch(() => null)]);
      const got = alerts.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
      if (alerts.some((a) => a.status === "fulfilled")) useLive.setState({ alerts: got, alertsAt: Date.now() });
      if (out) useLive.setState({ outages: out });
    }
    if (!stopped) { clearTimeout(timer); timer = window.setTimeout(run, good ? EVERY : 6000); }
  };
  const wake = () => { if (!document.hidden) void run(); };
  document.addEventListener("visibilitychange", wake); addEventListener("online", wake);
  void run();
  return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); removeEventListener("online", wake); };
}

let gps = 0;
export function locate(then?: (at: LngLat) => void) {
  if (!navigator.geolocation || !isSecureContext) { setUI({ denied: true }); toast("Location needs the https version of this site."); return; }
  if (ui().me) then?.(ui().me!); else setUI({ locating: true });
  if (gps) return;
  let first = !ui().me;
  gps = navigator.geolocation.watchPosition((p) => {
    const at: LngLat = [p.coords.longitude, p.coords.latitude];
    setUI({ me: at, locating: false, denied: false }); usePrefs.setState({ gps: true });
    if (first) { first = false; then?.(at); }
  }, (e) => {
    setUI({ locating: false });
    if (e.code === 1) { navigator.geolocation.clearWatch(gps); gps = 0; setUI({ denied: true }); usePrefs.setState({ gps: false }); toast("Location is off for this site. You can turn it on in your browser's settings."); }
  }, { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 });
}
