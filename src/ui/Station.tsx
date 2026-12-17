import { useMemo, useRef, useState } from "react";
import { outagesAt } from "../core/alerts";
import type { Station as S } from "../core/net";
import type { Arrival } from "../core/trains";
import { go, setUI, star, useLive, usePrefs } from "../state";
import { AlertRow } from "./Alerts";
import { Bullet, Bullets, Choice, Due, Head, Icon, More, clock, day, lateText, stationOf, trainOf, useFlip, useNet, useNow } from "./bits";

export interface Group { key: string; title: string; list: Arrival[] }
/** Trains by the direction painted on the platform sign. */
export function useGroups(s: S, now: number): Group[] {
  const net = useNet(), list = useLive((l) => l.arrivals.get(s.id));
  return useMemo(() => {
    const by = new Map<string, Group>();
    for (const a of list ?? []) {
      if (a.at < now - 20_000) continue;
      const stop = a.t.calls[a.i].stop, end = net.stations[a.to].n, title = a.t.north != null ? net.sign(stop.slice(0, -1), a.t.north) : s.sys === "lirr" ? (/Penn Station|Grand Central|Atlantic|Jamaica/.test(end) ? "To the city" : "From the city") : end === "Grand Central" ? "To the city" : "From the city";
      const key = `${a.t.north === false ? 1 : 0}${title}`, g = by.get(key);
      if (g) g.list.push(a); else by.set(key, { key, title, list: [a] });
    }
    return [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [list, Math.floor(now / 5000)]);
}

function Row({ a, now }: { a: Arrival; now: number }) {
  const net = useNet(), c = a.t.calls[a.i], late = lateText(net, a.t, now);
  return (
    <li><button type="button" className="arrival" onClick={() => trainOf(a.t.id)}>
      <Bullet id={a.t.route} size={32} mini /><span><b>{net.stations[a.to].n}</b><small>{clock(a.at)}{c.track && `, track ${c.track}`}{late && <em className={late.level}>{late.text}</em>}</small></span>
      {a.i === a.t.next && a.t.state === "at" && a.at - now < 90_000 ? <span className="due soon">Here</span> : <Due at={a.at} now={now} />}
    </button></li>
  );
}

const side: Record<number, string> = {};
export function Station({ id }: { id: number }) {
  const net = useNet(), s = net.stations[id], now = useNow(1000), groups = useGroups(s, now), updated = useLive((l) => l.updated), alerts = useLive((l) => l.alerts), outages = useLive((l) => l.outages), saved = usePrefs((p) => p.names).includes(s.stops[0][0]);
  const [way, setWay] = useState(side[id] ?? ""), [all, setAll] = useState(false), g = groups.find((x) => x.key === way) ?? groups[0], list = useRef<HTMLUListElement>(null), joined = net.joined(s), near = useMemo(() => net.near(s.at, 420).map((x) => x.s).filter((o) => o.id !== id && o.sys !== s.sys), [id]);
  const here = alerts.filter((a) => a.now && (a.stations.includes(id) || (a.level !== "info" && !a.stations.length && a.routes.some((r) => s.routes.includes(r))))), out = useMemo(() => outagesAt(net, outages, id).filter((o) => o.now), [outages, id]);
  useFlip(list, g?.list.slice(0, all ? 15 : 5).map((a) => a.t.id).join() ?? "");
  return (
    <>
      <Head title={s.n} sub={<Bullets ids={s.routes} size={22} />} action={<button type="button" className="round" aria-pressed={saved} aria-label={saved ? "Remove from saved stations" : "Save this station"} onClick={() => star(net, id)}><Icon n="star" fill={saved} /></button>} />
      <div className="scroll">
        {groups.length > 1 && <Choice label="Direction" value={g.key} onChange={(v) => { side[id] = v; setWay(v); setAll(false); }} options={groups.map((x) => ({ v: x.key, label: x.title }))} />}
        {g ? <ul className="list" ref={list} key={g.key}>{g.list.slice(0, all ? 15 : 5).map((a) => <Row key={a.t.id} a={a} now={now} />)}</ul> : <p className="empty">{updated ? "No trains are due here right now." : "Getting live times."}</p>}
        {g && !all && g.list.length > 5 && <button type="button" className="text wide" onClick={() => setAll(true)}>Later trains</button>}
        <button type="button" className="btn main" onClick={() => { setUI({ to: { name: s.n, at: s.at, station: id }, from: null, trip: null }); go("trip"); }}>Directions</button>
        {here.length > 0 && <More title="Service changes" count={here.length}><ul className="list">{here.slice(0, 8).map((a) => <AlertRow key={a.id} a={a} />)}</ul></More>}
        {out.length > 0 && <More title={out.every((o) => o.lift) ? "Elevators out" : "Elevators and escalators out"} count={out.length}>{out.map((o) => <p className="line" key={o.id}>{o.where}<small>{o.until > now ? `Expected back ${day(o.until)}` : "No return date"}</small></p>)}</More>}
        <More title="Station info">
          <p className="line">{s.ada === 1 ? "Step-free to every platform" : s.ada === 2 ? "Step-free to some platforms" : "Not step-free"}</p>
          {[...joined, ...near].map((o) => <button type="button" className="plain" key={o.id} onClick={() => stationOf(o.id)}><span><b>{o.n}</b><small>{o.sys === "subway" ? "Connected" : o.area}</small></span><Bullets ids={o.routes.slice(0, 4)} size={18} /></button>)}
        </More>
      </div>
    </>
  );
}
