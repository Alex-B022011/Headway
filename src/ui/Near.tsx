import { useMemo } from "react";
import { metres, type Station } from "../core/net";
import { go, locate, open, useLive, usePrefs, useUI } from "../state";
import { Bullet, Bullets, Due, Icon, Section, mins, stationOf, useNet, useNow } from "./bits";
import { useGroups } from "./Station";
import { useStatus } from "./Lines";
import { walkMs } from "../core/plan";

/** A station with its next trains each way, without opening it. */
function Card({ s, away }: { s: Station; away?: number }) {
  const now = useNow(1000), groups = useGroups(s, now), net = useNet();
  return (
    <li className="card"><button type="button" onClick={() => stationOf(s.id)}>
      <header><b>{s.n}</b>{away != null ? <small><Icon n="walk" size={15} />{mins(walkMs(away))}</small> : <Bullets ids={s.routes} size={18} />}</header>
      {groups.slice(0, 4).map((g) => <div key={g.key} className="way"><small>{g.title}</small><span>{g.list.slice(0, 3).map((a) => <span className="next" key={a.t.id}><Bullet id={a.t.route} size={21} /><Due at={a.at} now={now} /></span>)}</span></div>)}
      {!groups.length && <small>{net.stations[s.id].sys === "subway" ? "No trains due" : "No trains due soon"}</small>}
    </button></li>
  );
}

export function Near() {
  const net = useNet(), me = useUI((u) => u.me), locating = useUI((u) => u.locating), names = usePrefs((p) => p.names), trains = useLive((l) => l.trains), updated = useLive((l) => l.updated), status = useStatus();
  const saved = names.flatMap((k) => { const id = net.stop.get(k); return id == null ? [] : [net.stations[id]]; }), key = me ? `${me[0].toFixed(3)},${me[1].toFixed(3)}` : "";
  const near = useMemo(() => (me ? net.near(me).slice(0, 6) : []), [key]), far = near[0] && near[0].d > 4000, trouble = [...status].filter(([, s]) => s.level === "bad" || s.level === "warn" || s.level === "late");
  const hubs = useMemo(() => ["Times Sq-42 St", "Grand Central-42 St", "14 St-Union Sq", "Atlantic Av-Barclays Ctr"].map((n) => net.stations.find((s) => s.n === n)!).filter(Boolean), []);
  return (
    <div className="scroll">
      {trouble.length > 0 && <button type="button" className="trouble" onClick={() => (trouble.length === 1 ? open({ p: "line", id: trouble[0][0] }) : go("alerts"))}><i className={`lamp ${trouble.some(([, s]) => s.level === "bad") ? "bad" : "warn"}`} /><span>Problems on</span><Bullets ids={trouble.map(([r]) => r).filter((r) => net.routes[r].sys === "subway")} size={22} />{(["lirr", "mnr"] as const).filter((k) => trouble.some(([r]) => net.routes[r].sys === k)).map((k) => <span key={k}>{k === "lirr" ? "LIRR" : "Metro-North"}</span>)}<Icon n="go" size={16} /></button>}
      {saved.length > 0 && <Section title="Saved"><ul className="cards">{saved.map((s) => <Card key={s.id} s={s} away={me ? metres(me, s.at) < 2500 ? metres(me, s.at) : undefined : undefined} />)}</ul></Section>}
      {me && !far ? <Section title="Near you"><ul className="cards">{near.filter((x) => !saved.includes(x.s) && x.d < 2500).map((x) => <Card key={x.s.id} s={x.s} away={x.d} />)}</ul></Section>
        : <><div className="ask"><h1>{updated ? `${trains.filter((t) => t.state !== "waiting").length} trains are running right now` : "Finding every train"}</h1><p>{far ? "You're far from the nearest station, so here are the big ones." : "Tap any of them on the map, or see what's leaving near you."}</p>{!far && <button type="button" className="btn main" disabled={locating} onClick={() => locate()}><Icon n="locate" size={20} />{locating ? "Finding you…" : "Show stations near me"}</button>}</div>
          {!saved.length && <Section title="Busiest stations"><ul className="cards">{hubs.map((s) => <Card key={s.id} s={s} />)}</ul></Section>}</>}
    </div>
  );
}
