import { useEffect, useMemo, useRef, useState } from "react";
import type { LngLat } from "../core/net";
import { go, locate, open, remember, setUI, ui, usePrefs, useUI, type Place } from "../state";
import { Bullet, Bullets, Icon, Section, lineName, useNet } from "./bits";

const plain = (s: string) => s.toLowerCase().replace(/\bstreet\b/g, "st").replace(/\bavenue\b/g, "av").replace(/\bsquare\b/g, "sq").replace(/(\d+)(st|nd|rd|th)\b/g, "$1").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Landmarks travel with the app, so they work with no signal. */
type Mark = [string, number, number, string, string?];
let marks: Promise<Mark[]> | null = null;
function useMarks(q: string): (Place & { kind: string })[] {
  const [all, setAll] = useState<Mark[]>([]);
  useEffect(() => { marks ??= fetch("data/places.json").then((r) => r.json()).catch(() => { marks = null; return []; }); void marks?.then(setAll); }, []);
  const ready = useMemo(() => all.map((m) => ({ m, n: plain(m[0]), alt: plain(m[4] ?? "") })), [all]);
  return useMemo(() => {
    if (q.length < 2) return [];
    const words = q.split(" ");
    return ready.map(({ m, n, alt }, i) => ({ m, s: n === q || alt === q ? 0 : n.startsWith(q) || (alt && alt.startsWith(q)) ? 1 : words.every((w) => n.split(" ").some((x) => x.startsWith(w))) ? 2 : 9, i })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s || a.i - b.i).slice(0, 5).map(({ m }) => ({ name: m[0], at: [m[1], m[2]], kind: m[3] }));
  }, [q, ready]);
}
const tidy = (s: string) => s.replace(/\b[A-Z][A-Z]+\b/g, (w) => (["NY", "FDR", "JFK"].includes(w) ? w : w[0] + w.slice(1).toLowerCase()));
/** Addresses from the city's own free lookup. */
function usePlaces(text: string) {
  const [list, setList] = useState<Place[]>([]), [state, setState] = useState<"idle" | "busy" | "down">("idle");
  useEffect(() => {
    if (text.trim().length < 3) { setList([]); setState("idle"); return; }
    const stop = new AbortController(), t = setTimeout(async () => {
      setState("busy");
      try {
        const r = await fetch(`https://geosearch.planninglabs.nyc/v2/autocomplete?text=${encodeURIComponent(text.trim())}`, { signal: stop.signal }), j = await r.json(), seen = new Set<string>();
        setList((j.features ?? []).map((f: any): Place => ({ name: tidy(String(f.properties?.label ?? f.properties?.name ?? "")).replace(/, (New York, )?NY, (USA|Usa)$/, ""), at: f.geometry?.coordinates as LngLat })).filter((p: Place) => p.name && Array.isArray(p.at) && !seen.has(p.name) && seen.add(p.name)).slice(0, 7)); setState("idle");
      } catch { if (!stop.signal.aborted) { setList([]); setState("down"); } }
    }, 260);
    return () => { clearTimeout(t); stop.abort(); };
  }, [text]);
  return { list, state };
}

export function Search() {
  const net = useNet(), mode = useUI((u) => u.search)!, recent = usePrefs((p) => p.recent), [text, setText] = useState(""), field = useRef<HTMLInputElement>(null), q = plain(text), { list: found, state } = usePlaces(text), landmarks = useMarks(q);
  useEffect(() => { field.current?.focus(); }, []);
  const places: (Place & { kind?: string })[] = [...landmarks, ...found.filter((p) => !landmarks.some((l) => p.name.startsWith(l.name)))].slice(0, 9);
  const stations = useMemo(() => {
    if (!q) return [];
    const words = q.split(" ");
    return net.stations.map((s) => { const n = plain(s.n); return { s, score: n === q ? 0 : n.startsWith(q) ? 1 : words.every((w) => n.split(" ").some((x) => x.startsWith(w))) ? 2 : n.includes(q) ? 3 : 9 }; }).filter((x) => x.score < 9).sort((a, b) => a.score - b.score || b.s.routes.length - a.s.routes.length).slice(0, 9).map((x) => x.s);
  }, [q]);
  const lines = q ? Object.values(net.routes).filter((r) => !/X$/.test(r.id) && (r.t.toLowerCase() === q.replace(/ (train|line)$/, "") || (q.length > 2 && plain(r.n).includes(q)))).slice(0, 4) : [];
  const trip = (p: Place) => { remember(p); setUI(mode === "from" ? { from: p, trip: null } : { to: p, trip: null, ...(mode === "any" ? { from: null } : {}) }); go("trip"); };
  const pick = (p: Place) => (mode === "any" && p.station != null ? open({ p: "station", id: p.station }) : trip(p));
  const StationRow = ({ id }: { id: number }) => { const s = net.stations[id]; return <li><button type="button" className="plain" onClick={() => pick({ name: s.n, at: s.at, station: id })}><Icon n="lines" size={22} /><span><b>{s.n}</b><small>{s.area}</small></span><Bullets ids={s.routes.slice(0, 7)} size={18} /></button></li>; };
  return (
    <div className="search" role="dialog" aria-label="Search">
      <form onSubmit={(e) => { e.preventDefault(); if (stations[0]) pick({ name: stations[0].n, at: stations[0].at, station: stations[0].id }); else if (places[0]) trip({ name: places[0].name, at: places[0].at }); }}><button type="button" className="round" aria-label="Back" onClick={() => setUI({ search: null })}><Icon n="back" /></button><input ref={field} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" aria-label="Search" placeholder={mode === "from" ? "Starting from" : mode === "to" ? "Where to?" : "Station, line or address"} value={text} onChange={(e) => setText(e.target.value)} /></form>
      <div className="scroll">
        {mode !== "any" && !q && <ul className="list"><li><button type="button" className="plain" onClick={() => { if (ui().me) trip({ name: "My location", at: ui().me!, me: true }); else locate((at) => trip({ name: "My location", at, me: true })); }}><Icon n="locate" size={22} /><span><b>My location</b></span></button></li></ul>}
        {!q && recent.length > 0 && <Section title="Recent"><ul className="list">{recent.map((p) => <li key={p.name}><button type="button" className="plain" onClick={() => pick(p)}><Icon n="near" size={22} /><span><b>{p.name}</b></span></button></li>)}</ul></Section>}
        {mode === "any" && lines.length > 0 && <ul className="list">{lines.map((r) => <li key={r.id}><button type="button" className="plain" onClick={() => open({ p: "line", id: r.id })}><Bullet id={r.id} size={28} /><span><b>{lineName(r)}</b></span></button></li>)}</ul>}
        {stations.length > 0 && <Section title="Stations"><ul className="list">{stations.map((s) => <StationRow key={s.id} id={s.id} />)}</ul></Section>}
        {places.length > 0 && <Section title="Places"><ul className="list">{places.map((p) => <li key={p.name}><button type="button" className="plain" onClick={() => trip({ name: p.name, at: p.at })}><Icon n="near" size={22} /><span><b>{p.name}</b>{p.kind && <small>{p.kind}</small>}</span><Icon n="trip" size={18} /></button></li>)}</ul></Section>}
        {q.length > 2 && !stations.length && !places.length && !lines.length && <p className="empty">{state === "busy" ? "Searching…" : state === "down" ? "Address search isn't reachable. Station names still work." : "No match. Try a street address or part of a station name."}</p>}
      </div>
    </div>
  );
}
