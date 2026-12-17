import { useState } from "react";
import type { Alert } from "../core/alerts";
import { useLive } from "../state";
import { Bullet, Bullets, Head, Icon, Rich, clock, day, useNet, useNow } from "./bits";

const span = (a: Alert) => {
  if (a.now) return a.until && a.until < Date.now() + 14 * 86400_000 ? `Until ${day(a.until) === day(Date.now()) ? "" : `${day(a.until)}, `}${clock(a.until)}` : "Until further notice";
  return `${day(a.from)}, ${clock(a.from)}${a.until ? ` to ${day(a.until) === day(a.from) ? "" : `${day(a.until)}, `}${clock(a.until)}` : ""}`;
};
export function AlertRow({ a }: { a: Alert }) {
  const [on, setOn] = useState(false), ids = a.routes.filter((r) => !/X$/.test(r) || !a.routes.includes(r.slice(0, -1)));
  return (
    <li className={`alert ${a.level}`} data-open={on}><button type="button" aria-expanded={on} onClick={() => setOn(!on)}>
      <span className="alert-top"><b>{a.type}</b><small>{span(a)}</small></span>
      <span className="alert-text"><Rich text={a.title} /></span>
      {!/\[/.test(a.title) && <Bullets ids={ids.slice(0, 12)} size={20} />}
    </button><div className="more-in" data-on={on}><div>{on && <div className="alert-body">{a.body ? a.body.split(/\n+/).map((p, i) => <p key={i}><Rich text={p} /></p>) : <p>The MTA gave no more detail.</p>}{a.updated > 0 && <small>Updated {day(a.updated)}, {clock(a.updated)}</small>}</div>}</div></div></li>
  );
}

export function Soon() {
  const net = useNet(), alerts = useLive((l) => l.alerts), [line, setLine] = useState<string | null>(null), pool = alerts.filter((a) => !a.now), on = (a: Alert, r: string) => a.routes.some((x) => x.replace(/X$/, "") === r), lines = Object.keys(net.routes).filter((r) => !/X$/.test(r) && net.routes[r].sys === "subway" && pool.some((a) => on(a, r)));
  return (
    <><Head title="Coming up" /><div className="scroll">
      {lines.length > 1 && <div className="filter">{lines.map((r) => <button type="button" key={r} aria-pressed={line === r} data-dim={!!line && line !== r} onClick={() => setLine(line === r ? null : r)}><Bullet id={r} size={32} /></button>)}</div>}
      <ul className="list" key={line}>{pool.filter((a) => !line || on(a, line)).map((a) => <AlertRow key={a.id} a={a} />)}</ul>{!pool.length && <p className="empty">Nothing planned in the next week.</p>}
    </div></>
  );
}

export function Lifts() {
  const list = useLive((l) => l.outages).filter((o) => o.now), now = useNow(60_000), net = useNet(), real = (x: string) => (net.routes[x] ? x : x === "S" ? "GS" : "");
  return <><Head title="Out of service" /><div className="scroll"><ul className="list">{list.map((o) => <li className="lift" key={o.id}><Icon n={o.lift ? "lift" : "stairs"} /><span><b>{o.station}</b> <Bullets ids={o.routes.map(real).filter(Boolean)} size={16} /><span>{o.where}</span><small>{o.until > now ? `Expected back ${day(o.until)}` : "Overdue"}</small></span></li>)}</ul>{!list.length && <p className="empty">Everything is working.</p>}</div></>;
}
