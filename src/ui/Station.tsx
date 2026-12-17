import { useMemo, useState } from "react";
import { outagesAt } from "../core/alerts";
import type { Station as S } from "../core/net";
import type { Arrival } from "../core/trains";
import { back, go, setUI, star, useLive, usePrefs } from "../state";
import { AlertRow } from "./Alerts";
import { Bullet, Bullets, Due, Health, Icon, Section, clock, day, stationOf, trainOf, useNet, useNow } from "./bits";

export interface Group { key: string; title: string; list: Arrival[] }
/** Trains by the direction painted on the platform sign. */
export function useGroups(s: S, now: number): Group[] {
  const net = useNet(), list = useLive((l) => l.arrivals.get(s.id));
  return useMemo(() => {
    const by = new Map<string, Group>();
    for (const a of list ?? []) {
      if (a.at < now - 20_000) continue;
      const stop = a.t.calls[a.i].stop, title = a.t.north == null ? (s.sys === "lirr" ? (net.stations[a.to].n === "Penn Station" || /Grand Central|Atlantic|Jamaica/.test(net.stations[a.to].n) ? "Toward the city" : "Away from the city") : net.stations[a.to].n === "Grand Central" ? "To Grand Central" : "From Grand Central") : net.sign(stop.slice(0, -1), a.t.north);
      const key = `${a.t.north === false ? 1 : 0}${title}`, g = by.get(key);
      if (g) g.list.push(a); else by.set(key, { key, title, list: [a] });
    }
    return [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [list, Math.floor(now / 5000)]);
}

export function Row({ a, now }: { a: Arrival; now: number }) {
  const net = useNet(), c = a.t.calls[a.i], here = a.i === a.t.next && a.t.state === "at";
  return (
    <li><button type="button" className="arrival" onClick={() => trainOf(a.t.id)}>
      <Bullet id={a.t.route} size={30} /><span><b>{net.stations[a.to].n}</b><small>{clock(a.at)}{c.track && `, track ${c.track}`}{!here && a.i > a.t.next && a.t.state !== "waiting" ? `, ${a.i - a.t.next} ${a.i - a.t.next === 1 ? "stop" : "stops"} away` : ""}</small><Health t={a.t} now={now} /></span>
      {here && a.at - now < 90_000 ? <span className="due soon">Here</span> : <Due at={a.at} now={now} />}
    </button></li>
  );
}

export function Station({ id }: { id: number }) {
  const net = useNet(), s = net.stations[id], now = useNow(1000), groups = useGroups(s, now), updated = useLive((l) => l.updated), alerts = useLive((l) => l.alerts), outages = useLive((l) => l.outages), names = usePrefs((p) => p.names), saved = names.includes(s.stops[0][0]);
  const [more, setMore] = useState<string | null>(null), joined = net.joined(s), near = useMemo(() => net.near(s.at, 420).map((x) => x.s).filter((o) => o.id !== id && o.sys !== s.sys), [id]);
  const here = alerts.filter((a) => a.now && (a.stations.includes(id) || (a.level !== "info" && a.stations.length === 0 && a.routes.some((r) => s.routes.includes(r))))), lifts = useMemo(() => outagesAt(net, outages, id), [outages, id]), out = lifts.filter((o) => o.now);
  const place = { name: s.n, at: s.at, station: id };
  return (
    <>
      <header className="head"><button type="button" className="round" aria-label="Back" onClick={back}><Icon n="back" /></button><div><h1>{s.n}</h1><Bullets ids={s.routes} size={24} /></div><button type="button" className="round" aria-pressed={saved} aria-label={saved ? "Remove from saved stations" : "Save this station"} onClick={() => star(net, id)}><Icon n="star" fill={saved} /></button></header>
      <div className="scroll">
        {groups.map((g) => { const all = more === g.key; return (
          <Section key={g.key} title={g.title} aside={g.list.length > 4 && <button type="button" className="text" onClick={() => setMore(all ? null : g.key)}>{all ? "Fewer" : "More"}</button>}><ul className="list">{g.list.slice(0, all ? 20 : 4).map((a) => <Row key={a.t.id} a={a} now={now} />)}</ul></Section>
        ); })}
        {!groups.length && <p className="empty">{updated ? "No trains are due here right now." : "Getting live times from the MTA."}</p>}
        <div className="pair"><button type="button" className="btn main" onClick={() => { setUI({ to: place, from: null, trip: null }); go("trip"); }}>Go here</button><button type="button" className="btn" onClick={() => { setUI({ from: place, trip: null }); go("trip"); }}>Start here</button></div>
        {here.length > 0 && <Section title="Affecting this station"><ul className="list">{here.slice(0, 6).map((a) => <AlertRow key={a.id} a={a} />)}</ul></Section>}
        <Section title="Getting in">
          <p className="line"><Icon n="access" /><span>{s.ada === 1 ? "Step-free, with elevators or ramps to every platform" : s.ada === 2 ? "Step-free to some platforms only" : "Not step-free"}</span></p>
          {out.map((o) => <p className="line late" key={o.id}><Icon n={o.lift ? "lift" : "stairs"} /><span><b>{o.lift ? "Elevator" : "Escalator"} out</b> {o.where}<small>{o.until ? `Expected back ${day(o.until)}, ${clock(o.until)}` : "No return time given"}</small></span></p>)}
          {lifts.filter((o) => !o.now).slice(0, 2).map((o) => <p className="line" key={o.id}><Icon n={o.lift ? "lift" : "stairs"} /><span>{o.lift ? "Elevator" : "Escalator"} closing {day(o.from)}: {o.where}</span></p>)}
        </Section>
        {(joined.length > 0 || near.length > 0) && <Section title="Connections"><ul className="list">{[...joined, ...near].map((o) => <li key={o.id}><button type="button" className="plain" onClick={() => stationOf(o.id)}><span><b>{o.n}</b><small>{o.sys === "subway" ? "Same station" : o.area}</small></span><Bullets ids={o.routes.slice(0, 5)} /></button></li>)}</ul></Section>}
      </div>
    </>
  );
}
