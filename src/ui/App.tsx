import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from "react";
import type { Net } from "../core/net";
import type { Timetable } from "../core/timetable";
import { LiveMap, type Theme } from "../map/map";
import { back, go, here, locate, open, setUI, ui, useLive, usePrefs, useUI, watch, type Sheet, type Tab } from "../state";
import { Lifts, Soon } from "./Alerts";
import { Ctx, Icon, useNow } from "./bits";
import { Line, Status } from "./Lines";
import { Near } from "./Near";
import { Search } from "./Search";
import { Station } from "./Station";
import { TrainPage } from "./TrainPage";
import { Trips } from "./Trips";

const TABS: [Tab, string][] = [["near", "Nearby"], ["trip", "Directions"], ["status", "Status"]];
const wide = () => matchMedia("(min-width: 900px)").matches;

export function App({ net, tt }: { net: Net; tt: () => Timetable | null }) {
  const el = useRef<HTMLDivElement>(null), map = useRef<LiveMap | null>(null), s = useUI(), prefs = usePrefs(), trains = useLive((l) => l.trains), [auto, setAuto] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches), [drag, setDrag] = useState<number | null>(null), [layers, setLayers] = useState(false);
  const theme: Theme = prefs.theme === "auto" ? (auto ? "dark" : "light") : prefs.theme, page = s.stack.at(-1), key = page ? JSON.stringify(page) : s.tab;

  useEffect(() => {
    const m = new LiveMap(el.current!, net, usePrefs.getState().theme === "light" ? "light" : theme, {
      station: (id) => open({ p: "station", id }), train: (id) => open({ p: "train", id }), drag: () => setUI({ follow: false }), empty: () => { if (!wide() && ui().sheet !== "peek") setUI({ sheet: "peek" }); },
    });
    map.current = m;
    const stop = watch(net, tt);
    if (usePrefs.getState().gps) locate();
    const mq = matchMedia("(prefers-color-scheme: dark)"), flip = () => setAuto(mq.matches);
    mq.addEventListener("change", flip);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { if (ui().search) setUI({ search: null }); else if (here()) back(); } };
    addEventListener("keydown", esc);
    return () => { stop(); m.destroy(); mq.removeEventListener("change", flip); removeEventListener("keydown", esc); };
  }, []);
  useEffect(() => { map.current?.setTrains(trains); }, [trains]);
  useEffect(() => { map.current?.me(s.me); }, [s.me]);
  useEffect(() => { document.documentElement.dataset.theme = theme; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#11171d" : "#ffffff"); map.current?.setTheme(theme); }, [theme]);
  useEffect(() => { map.current?.setShow(prefs.show); }, [prefs.show]);
  const placed = useRef(false);
  useEffect(() => { const h = innerHeight, w = wide(); map.current?.setPad(w ? { top: 0, bottom: 0, left: 432, right: 0 } : { top: 70, left: 0, right: 0, bottom: s.sheet === "half" ? h * 0.5 : s.sheet === "full" ? h * 0.5 : 120 }); if (!placed.current) { placed.current = true; map.current?.city(); } }, [s.sheet]);
  const had = useRef(false);
  useEffect(() => { if (s.me && !had.current) { had.current = true; if (!page && s.tab === "near" && net.near(s.me)[0].d < 4000) map.current?.fly(s.me, 14); } }, [s.me]);
  // What the map highlights follows the page that's open.
  useEffect(() => {
    const m = map.current!, p = page;
    m.choose({ train: p?.p === "train" ? p.id : null, route: p?.p === "line" ? p.id : null, station: p?.p === "station" ? p.id : null }, p?.p === "train" && s.follow);
  }, [key, s.follow]);
  useEffect(() => {
    const m = map.current!;
    if (page?.p === "station") m.fly(net.stations[page.id].at, 14.4);
    else if (page?.p === "line") { const o = net.data.orders[page.id.replace(/X$/, "")] ?? []; if (o.length) m.fit(o.map((x) => net.stations[x < 0 ? -x - 1 : x].at), 13); }
  }, [key]);
  useEffect(() => { if (page?.p === "train" && s.follow) map.current!.chase(page.id); }, [key, s.follow]);
  const start = s.from?.at ?? s.me, showTrip = s.tab === "trip" && !page ? s.trip : null, tripKey = showTrip ? showTrip.legs.map((l) => l.ride.route + l.from + l.to + l.ride.stops[l.from].s).join() : "";
  useEffect(() => { const m = map.current!; if (showTrip && start && s.to) { m.route(showTrip, start, s.to.at); m.fitTrip(showTrip, start, s.to.at); } else m.route(null); }, [tripKey]);

  // The sheet follows the finger, then settles at the nearest of three heights.
  const grab = useRef<{ y: number; h: number; t: number; moved: boolean } | null>(null), sheet = useRef<HTMLElement>(null);
  const down = (e: PE) => { grab.current = { y: e.clientY, h: sheet.current!.getBoundingClientRect().height, t: performance.now(), moved: false }; (e.target as Element).setPointerCapture(e.pointerId); };
  const move = (e: PE) => { const g = grab.current; if (!g) return; const d = g.y - e.clientY; if (Math.abs(d) > 4) g.moved = true; if (g.moved) setDrag(Math.max(90, Math.min(innerHeight - 60, g.h + d))); };
  const up = (e: PE) => {
    const g = grab.current; grab.current = null; setDrag(null);
    if (!g) return;
    const order: Sheet[] = ["peek", "half", "full"], i = order.indexOf(s.sheet), v = (g.y - e.clientY) / Math.max(1, performance.now() - g.t), h = g.h + g.y - e.clientY, H = innerHeight;
    if (!g.moved) return setUI({ sheet: s.sheet === "half" ? "peek" : "half" });
    setUI({ sheet: Math.abs(v) > 0.5 ? order[Math.max(0, Math.min(2, i + Math.sign(v)))] : h < H * 0.3 ? "peek" : h < H * 0.72 ? "half" : "full" });
  };
  return (
    <Ctx.Provider value={{ net, tt }}>
      <div className={`app sheet-${s.sheet} ${drag != null ? "dragging" : ""}`} style={drag != null ? ({ "--drag": `${drag}px` } as CSSProperties) : undefined}>
        <div ref={el} className="map" />
        <div className="bar"><button type="button" className="find" onClick={() => setUI({ search: "any" })}><Icon n="search" size={21} />Search</button><Freshness /></div>
        <div className="tools">
          <button type="button" aria-label="Map options" aria-expanded={layers} onClick={() => setLayers(!layers)}><Icon n="layers" /></button>
          <button type="button" aria-label="Show where I am" aria-pressed={!!s.me} onClick={() => locate((at) => map.current?.fly(at, 14.5))}><Icon n="locate" /></button>
          {layers && <div className="options">
            {([["subway", "Subway"], ["lirr", "LIRR"], ["mnr", "Metro-North"]] as const).map(([k, n]) => <label className="switch" key={k}><span>{n}</span><input type="checkbox" checked={prefs.show[k]} onChange={(e) => usePrefs.setState({ show: { ...prefs.show, [k]: e.target.checked } })} /></label>)}
            <label className="switch"><span>Dark map</span><input type="checkbox" checked={theme === "dark"} onChange={(e) => usePrefs.setState({ theme: e.target.checked ? "dark" : "light" })} /></label>
            <p className="key"><i />5+ min late<i className="bad" />10+ min late or stopped</p>
          </div>}
        </div>
        <main ref={sheet} className="sheet">
          <button type="button" className="grip" aria-label="Resize panel" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { grab.current = null; setDrag(null); }}><i /></button>
          <div className="page" key={key} data-dir={s.dir}>
            {page?.p === "station" ? <Station id={page.id} /> : page?.p === "train" ? <TrainPage id={page.id} /> : page?.p === "line" ? <Line id={page.id} /> : page?.p === "lifts" ? <Lifts /> : page?.p === "soon" ? <Soon /> : s.tab === "near" ? <Near /> : s.tab === "trip" ? <Trips /> : <Status />}
          </div>
        </main>
        <nav className="tabs" aria-label="Main" style={{ "--at": TABS.findIndex(([t]) => t === s.tab) } as CSSProperties}>{TABS.map(([t, n]) => <button type="button" key={t} aria-current={s.tab === t ? "page" : undefined} onClick={() => go(t)}><Icon n={t} size={25} />{n}</button>)}</nav>
        {s.search && <Search />}
        {s.toast && <p className="toast" role="status">{s.toast}</p>}
      </div>
    </Ctx.Provider>
  );
}

/** Says how old the picture is, so nobody trusts a frozen map. */
function Freshness() {
  const { updated, offline, down } = useLive(), now = useNow(1000), age = Math.round((now - updated) / 1000), old = offline || age > 75;
  const text = !updated ? (offline ? "No signal" : "Connecting") : old ? `${age < 120 ? `${age} sec` : `${Math.round(age / 60)} min`} old` : down.length ? `${down.map((d) => ({ subway: "Some subway lines", lirr: "LIRR", mnr: "Metro-North" })[d]).join(", ")} missing` : "";
  return <span className={`fresh ${!updated || old || down.length ? "stale" : ""}`}><i />{text || <span className="sr">Live</span>}</span>;
}
