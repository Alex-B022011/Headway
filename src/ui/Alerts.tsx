import { useState } from "react";
import type { Alert } from "../core/alerts";
import { back, open, useLive } from "../state";
import { Bullet, Bullets, Choice, Icon, Rich, clock, day, useNet, useNow } from "./bits";

const span = (a: Alert) => {
  if (a.now) return a.until && a.until < Date.now() + 14 * 86400_000 ? `Until ${day(a.until) === day(Date.now()) ? "" : `${day(a.until)}, `}${clock(a.until)}` : "Until further notice";
  return `${day(a.from)}, ${clock(a.from)}${a.until ? ` to ${day(a.until) === day(a.from) ? "" : `${day(a.until)}, `}${clock(a.until)}` : ""}`;
};
export function AlertRow({ a }: { a: Alert }) {
  const [on, setOn] = useState(false), ids = a.routes.filter((r) => !/X$/.test(r) || !a.routes.includes(r.slice(0, -1)));
  return (
    <li className={`alert ${a.level}`}><button type="button" aria-expanded={on} onClick={() => setOn(!on)}>
      <span className="alert-top"><b>{a.type}</b><small>{span(a)}</small></span>
      <span className="alert-text"><Rich text={a.title} /></span>
      {!/\[/.test(a.title) && <Bullets ids={ids.slice(0, 12)} size={20} />}
    </button>{on && <div className="alert-body">{a.body ? a.body.split(/\n+/).map((p, i) => <p key={i}><Rich text={p} /></p>) : <p>The MTA gave no more detail.</p>}{a.updated > 0 && <small>Updated {day(a.updated)}, {clock(a.updated)}</small>}</div>}</li>
  );
}

export function Alerts() {
  const net = useNet(), alerts = useLive((l) => l.alerts), at = useLive((l) => l.alertsAt), out = useLive((l) => l.outages), [when, setWhen] = useState<"now" | "soon">("now"), [line, setLine] = useState<string | null>(null);
  const pool = alerts.filter((a) => a.now === (when === "now")), lines = Object.keys(net.routes).filter((r) => !/X$/.test(r) && pool.some((a) => a.routes.some((x) => x.replace(/X$/, "") === r))), pick = line && lines.includes(line) ? line : null, list = pool.filter((a) => !pick || a.routes.some((x) => x.replace(/X$/, "") === pick));
  return (
    <div className="scroll"><h1 className="title">Service changes</h1>
      <Choice label="When" value={when} onChange={setWhen} options={[{ v: "now", label: `Now${at ? ` (${alerts.filter((a) => a.now).length})` : ""}` }, { v: "soon", label: "Coming up" }]} />
      {lines.length > 1 && <div className="filter">{lines.map((r) => <button type="button" key={r} aria-pressed={pick === r} data-dim={!!pick && pick !== r} onClick={() => setLine(pick === r ? null : r)}><Bullet id={r} size={30} /></button>)}</div>}
      <button type="button" className="plain box" onClick={() => open({ p: "lifts" })}><Icon n="lift" size={28} /><span><b>Elevators and escalators</b><small>{out.length ? `${out.filter((o) => o.now).length} out of service right now` : "Checking"}</small></span><Icon n="go" size={18} /></button>
      <ul className="list">{list.map((a) => <AlertRow key={a.id} a={a} />)}</ul>
      {!list.length && <p className="empty">{at ? "Nothing posted." : "Getting alerts from the MTA."}</p>}
    </div>
  );
}

export function Lifts() {
  const out = useLive((l) => l.outages), [when, setWhen] = useState<"now" | "soon">("now"), now = useNow(60_000), net = useNet(), list = out.filter((o) => o.now === (when === "now")), real = (x: string) => (net.routes[x] ? x : x === "S" ? "GS" : "");
  return (
    <><header className="head"><button type="button" className="round" aria-label="Back" onClick={back}><Icon n="back" /></button><div><h1>Elevators and escalators</h1></div></header>
      <div className="scroll"><Choice label="When" value={when} onChange={setWhen} options={[{ v: "now", label: "Out now" }, { v: "soon", label: "Planned" }]} />
        <ul className="list gap">{list.map((o) => <li className="line late" key={o.id}><Icon n={o.lift ? "lift" : "stairs"} /><span><b>{o.station}</b> <Bullets ids={o.routes.map(real).filter(Boolean)} size={17} /><span className="where">{o.where}</span><small>{o.now ? (o.until > now ? `Expected back ${day(o.until)}, ${clock(o.until)}` : "Overdue") : `From ${day(o.from)}, ${clock(o.from)}`}. {o.why}</small></span></li>)}</ul></div></>
  );
}
