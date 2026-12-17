import { useMemo } from "react";
import { metres, type Station } from "../core/net";
import { walkMs } from "../core/plan";
import { go, locate, open, useLive, usePrefs, useUI } from "../state";
import { Bullet, Bullets, Count, Due, Icon, mins, stationOf, useNet, useNow } from "./bits";
import { useGroups } from "./Station";
import { useStatus } from "./Lines";

/** A station and the next two trains each way. */
function Card({ s, away }: { s: Station; away?: number }) {
  const now = useNow(1000), groups = useGroups(s, now);
  return (
    <li className="near"><button type="button" onClick={() => stationOf(s.id)}>
      <header><b>{s.n}{s.sys !== "subway" && <small>{s.sys === "lirr" ? "LIRR" : "Metro-North"}</small>}</b>{away != null && <small>{mins(walkMs(away))} walk</small>}</header>
      {groups.slice(0, 4).map((g) => <div key={g.key} className="way"><span>{g.title}</span>{g.list.slice(0, 2).map((a) => <span className="next" key={a.t.id}><Bullet id={a.t.route} size={22} mini /><Due at={a.at} now={now} /></span>)}</div>)}
      {!groups.length && <small>No trains due</small>}
    </button></li>
  );
}

export function Near() {
  const net = useNet(), me = useUI((u) => u.me), locating = useUI((u) => u.locating), names = usePrefs((p) => p.names), trains = useLive((l) => l.trains), status = useStatus();
  const saved = names.flatMap((k) => { const id = net.stop.get(k); return id == null ? [] : [net.stations[id]]; }), key = me ? `${me[0].toFixed(3)},${me[1].toFixed(3)}` : "";
  const near = useMemo(() => (me ? net.near(me, 2500).slice(0, 5) : []), [key]), running = useMemo(() => trains.filter((t) => t.state !== "waiting").length, [trains]);
  const trouble = [...status].filter(([r, s]) => net.routes[r].sys === "subway" && (s.level === "bad" || s.level === "warn" || s.level === "late")).map(([r]) => r);
  return (
    <div className="scroll">
      {trouble.length > 0 && <button type="button" className="trouble" onClick={() => (trouble.length === 1 ? open({ p: "line", id: trouble[0] }) : go("status"))}>Delays on <Bullets ids={trouble} size={21} /><Icon n="go" size={16} /></button>}
      {saved.length > 0 && <ul className="stops">{saved.map((s) => { const d = me ? metres(me, s.at) : Infinity; return <Card key={s.id} s={s} away={d < 2500 ? d : undefined} />; })}</ul>}
      {near.length > 0 ? <ul className="stops">{near.filter((x) => !saved.includes(x.s)).map((x) => <Card key={x.s.id} s={x.s} away={x.d} />)}</ul>
        : <div className={saved.length ? "ask after" : "ask"}>{!saved.length && <h1>{running ? <><Count n={running} /> trains running</> : "Finding every train"}</h1>}<p>{me ? "No stations close to you. Search for one above." : "Tap one on the map, or see what's leaving near you."}</p>{!me && <button type="button" className="btn main" disabled={locating} onClick={() => locate()}>{locating ? "Finding you…" : "Show stations near me"}</button>}</div>}
    </div>
  );
}
