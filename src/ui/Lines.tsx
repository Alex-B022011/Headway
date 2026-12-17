import { useMemo } from "react";
import type { Alert, Level } from "../core/alerts";
import type { Net, Sys } from "../core/net";
import { place, stuck, type Train } from "../core/trains";
import { back, open, useLive } from "../state";
import { AlertRow } from "./Alerts";
import { Bullet, Bullets, Icon, Section, clock, lineName, mins, stationOf, trainOf, useNet, useNow } from "./bits";

const same = (a: string, b: string) => a.replace(/X$/, "") === b.replace(/X$/, "");
export interface Status { level: Level | "good" | "late" | "off"; text: string; running: number }
export function useStatus(): Map<string, Status> {
  const net = useNet(), alerts = useLive((l) => l.alerts), trains = useLive((l) => l.trains);
  return useMemo(() => new Map(Object.keys(net.routes).filter((r) => !/X$/.test(r)).map((r) => [r, status(net, r, alerts, trains)])), [alerts, trains]);
}
function status(net: Net, r: string, alerts: Alert[], trains: Train[]): Status {
  const mine = trains.filter((t) => same(t.route, r) && t.state !== "waiting"), hit = alerts.filter((a) => a.now && a.level !== "info" && a.routes.some((x) => same(x, r))), now = Date.now();
  const worst = hit.find((a) => a.level === "bad") ?? hit.find((a) => a.level === "warn") ?? hit[0], held = mine.filter((t) => stuck(net, t, now)).length, late = mine.filter((t) => (t.late ?? 0) >= 300).length;
  if (worst) return { level: worst.level, text: worst.type, running: mine.length };
  if (held > 1 || (mine.length > 3 && late / mine.length > 0.34)) return { level: "late", text: "Running late", running: mine.length };
  if (!mine.length) return { level: "off", text: "No trains now", running: 0 };
  return { level: "good", text: "Good service", running: mine.length };
}
const GROUPS = [["1", "2", "3"], ["4", "5", "6"], ["7"], ["A", "C", "E"], ["B", "D", "F", "M"], ["G"], ["J", "Z"], ["L"], ["N", "Q", "R", "W"], ["GS", "FS", "H"], ["SI"]];

export function Lines() {
  const net = useNet(), all = useStatus(), rails = (s: Sys) => Object.keys(net.routes).filter((r) => net.routes[r].sys === s && net.data.orders[r]?.length), total = useLive((l) => l.trains).filter((t) => t.state !== "waiting").length;
  const Row = ({ r }: { r: string }) => { const s = all.get(r)!; return <li><button type="button" className="plain" onClick={() => open({ p: "line", id: r })}>{net.routes[r].sys === "subway" ? <Bullet id={r} size={32} /> : <i className="swatch" style={{ background: net.routes[r].c }} />}<span><b>{net.routes[r].sys === "subway" && !["GS", "FS", "H", "SI"].includes(r) ? s.text : net.routes[r].n}</b><small>{["GS", "FS", "H", "SI"].includes(r) || net.routes[r].sys !== "subway" ? `${s.text}${s.running ? `, ${s.running} running` : ""}` : `${s.running} trains running`}</small></span><i className={`lamp ${s.level}`} /></button></li>; };
  return (
    <div className="scroll"><h1 className="title">{total ? `${total} trains running` : "Lines"}</h1>
      <ul className="list lines">{GROUPS.flat().map((r) => <Row key={r} r={r} />)}</ul>
      <Section title="Long Island Rail Road"><ul className="list">{rails("lirr").map((r) => <Row key={r} r={r} />)}</ul></Section>
      <Section title="Metro-North"><ul className="list">{rails("mnr").map((r) => <Row key={r} r={r} />)}</ul></Section>
    </div>
  );
}

/** The line as a live diagram: every stop, with each train drawn where it is. */
export function Line({ id }: { id: string }) {
  const net = useNet(), r = net.routes[id], now = useNow(1000), trains = useLive((l) => l.trains), arr = useLive((l) => l.arrivals), alerts = useLive((l) => l.alerts), st = useStatus().get(id.replace(/X$/, ""))!;
  const order = net.data.orders[id.replace(/X$/, "")] ?? [], stops = order.map((s) => (s < 0 ? -s - 1 : s)), row = useMemo(() => new Map(stops.map((s, i) => [s, i])), [id]), H = 46;
  const mine = trains.filter((t) => same(t.route, id) && t.state !== "waiting"), hits = alerts.filter((a) => a.routes.some((x) => same(x, id)));
  const gaps = useMemo(() => {
    const out: { s: number; gap: number; north: boolean | null }[] = [], steps: number[] = [];
    for (const s of stops) for (const way of [true, false, null]) {
      const l = (arr.get(s) ?? []).filter((a) => same(a.t.route, id) && a.t.north === way && a.at > now - 60_000 && a.at < now + 45 * 60_000).map((a) => a.at);
      if (!l.length) continue;
      let worst = l[0] - now; for (let i = 1; i < l.length; i++) { steps.push(l[i] - l[i - 1]); worst = Math.max(worst, l[i] - l[i - 1]); }
      if (l.length > 1) out.push({ s, gap: worst, north: way });
    }
    steps.sort((a, b) => a - b);
    return { usual: steps[steps.length >> 1] ?? 0, worst: out.sort((a, b) => b.gap - a.gap)[0] };
  }, [arr, id]);
  const cars = mine.flatMap((t) => {
    const n = row.get(t.calls[t.next].s), f = t.from == null ? undefined : row.get(t.from), p = place(net, t, now);
    if (n == null) return [];
    const x = t.state === "at" || f == null || !p?.path?.len ? n : f + (n - f) * Math.min(1, p.d / p.path.len), dest = row.get(t.calls.at(-1)!.s);
    return [{ t, y: x, down: t.north == null ? (dest ?? n) >= n && (dest !== n || (f ?? n) <= n) : !t.north }];
  }).sort((a, b) => a.y - b.y);
  // Nudge trains apart where they bunch, so none hides another.
  for (const way of [true, false]) { let last = -9; for (const c of cars) if (c.down === way) { c.y = Math.max(c.y, last + 0.5); last = c.y; } }
  const ends = [net.stations[stops[0]]?.n, net.stations[stops.at(-1)!]?.n];
  return (
    <>
      <header className="head"><button type="button" className="round" aria-label="Back" onClick={back}><Icon n="back" /></button><div><h1>{r.sys === "subway" ? lineName(r) : r.n}</h1><p className="sub"><i className={`lamp ${st.level}`} />{st.text}</p></div><Bullet id={id} size={r.sys === "subway" ? 42 : 26} /></header>
      <div className="scroll">
        {mine.length > 0 && <p className="lead">{mine.length} {mine.length === 1 ? "train is" : "trains are"} running{gaps.usual ? `, usually one every ${mins(gaps.usual)}` : ""}.{gaps.worst && gaps.worst.gap > Math.max(gaps.usual * 2, 11 * 60_000) && r.sys === "subway" ? ` Longest wait: ${mins(gaps.worst.gap)} at ${net.stations[gaps.worst.s].n}.` : ""}</p>}
        {hits.filter((a) => a.now).length > 0 && <ul className="list">{hits.filter((a) => a.now).slice(0, 5).map((a) => <AlertRow key={a.id} a={a} />)}</ul>}
        <div className="ways"><span>To {ends[0]}</span><span>To {ends[1]}</span></div>
        <div className="diagram" style={{ "--c": r.c, height: stops.length * H } as React.CSSProperties}>
          {stops.map((s, i) => <button type="button" key={s} style={{ top: i * H }} data-first={i === 0 || order[i] < 0} data-last={i === stops.length - 1 || order[i + 1] < 0} onClick={() => stationOf(s)}><i /><b>{net.stations[s].n}</b><Bullets ids={net.stations[s].routes.filter((q) => !same(q, id) && net.routes[q].sys === "subway")} size={15} /></button>)}
          {cars.map(({ t, y, down }) => <button type="button" key={t.id} className={`loco ${down ? "down" : "up"}`} style={{ transform: `translateY(${y * H}px)` }} data-late={stuck(net, t, now) ? 2 : (t.late ?? 0) >= 600 ? 2 : (t.late ?? 0) >= 300 ? 1 : 0} aria-label={`Train to ${net.stations[t.calls.at(-1)!.s].n}, due at ${net.stations[t.calls[t.next].s].n} ${clock(t.calls[t.next].arr)}`} onClick={() => trainOf(t.id)}><Bullet id={t.route} size={r.sys === "subway" ? 24 : 18} /></button>)}
        </div>
        {hits.some((a) => !a.now) && <Section title="Coming up"><ul className="list">{hits.filter((a) => !a.now).slice(0, 6).map((a) => <AlertRow key={a.id} a={a} />)}</ul></Section>}
      </div>
    </>
  );
}
