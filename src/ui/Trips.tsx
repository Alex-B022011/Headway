import { useContext, useEffect, useMemo, useState } from "react";
import { metres } from "../core/net";
import { Planner, walkMs, type Leg, type Trip } from "../core/plan";
import type { Train } from "../core/trains";
import { locate, setUI, ui, useLive, usePrefs, useUI, type Place } from "../state";
import { Bullet, Ctx, Icon, lateText, clock, mins, stationOf, trainOf, useNet, useNow } from "./bits";

const shape = (t: Trip) => t.legs.map((l) => `${l.ride.route}${l.ride.stops[l.from].s}-${l.ride.stops[l.to].s}`).join(), exact = (t: Trip) => t.legs.map((l) => l.ride.train?.id ?? `${l.ride.route}${l.ride.stops[0].at}`).join() + shape(t);

export function Trips() {
  const { net, tt } = useContext(Ctx), { from, to, me, trip, locating } = useUI(), rail = usePrefs((p) => p.rail), trains = useLive((l) => l.trains), updated = useLive((l) => l.updated), now = useNow(1000), [all, setAll] = useState(false), [list, setList] = useState<Trip[] | null>(null);
  const start: Place | null = from ?? (me ? { name: "My location", at: me, me: true } : null), a = start?.me ? me : start?.at, b = to?.at;
  const spot = a ? a.map((x) => x.toFixed(3)).join() : "", near = (p: Place | null, at = p?.at) => !!at && (p?.station != null ? net.stations[p.station].sys !== "subway" : (net.near(at).find((x) => x.s.sys === "subway")?.d ?? 0) > 2500), needs = near(start, a ?? undefined) || near(to);
  useEffect(() => {
    if (!a || !b || !updated) { setList(null); return; }
    // Let the screen paint before the search runs.
    const t = setTimeout(() => {
      const now = Date.now(), got = new Planner(net, trains, tt(), now, rail || needs).plan(a, b, now, rail || needs);
      setList(got);
      const cur = ui().trip;
      if (cur) { const keep = got.find((x) => exact(x) === exact(cur)) ?? renew(cur, useLive.getState().byId); setUI({ trip: keep }); }
    }, 30);
    return () => clearTimeout(t);
  }, [trains, spot, b, rail, !updated]);
  const onFoot = a && b ? walkMs(metres(a, b)) : Infinity;
  const End = ({ which, p }: { which: "from" | "to"; p: Place | null }) => <button type="button" onClick={() => setUI({ search: which })}><small>{which === "from" ? "From" : "To"}</small><b className={p ? "" : "unset"}>{p?.name ?? (which === "from" ? (locating ? "Finding you…" : "Choose a start") : "Where to?")}</b></button>;
  return (
    <div className="scroll">
      <div className="ends"><div><End which="from" p={start} /><End which="to" p={to} /></div><button type="button" className="round" aria-label="Swap start and end" disabled={!start && !to} onClick={() => setUI({ from: to, to: start?.me && me ? { name: "My location", at: me, me: true } : start, trip: null })}><Icon n="swap" /></button></div>
      {!start && <button type="button" className="btn" disabled={locating} onClick={() => locate()}><Icon n="locate" size={20} />Start from where I am</button>}
      {trip ? <Detail trip={trip} from={start?.name ?? ""} to={to?.name ?? ""} now={now} />
        : a && b && <>
          <ul className="list trips">{list?.slice(0, all ? 5 : 3).map((t) => <li key={exact(t)}><button type="button" onClick={() => setUI({ trip: t, sheet: "half" })}>
            <span className="chain">{t.legs.map((l, k) => <Bullet key={k} id={l.ride.route} size={28} />)}</span><b>{mins(t.arrive - t.leave)}</b>
            <small>{leaveBy(t, now)}</small><small>Arrive {clock(t.arrive)}</small>
          </button></li>)}</ul>
          {list && list.length > 3 && !all && <button type="button" className="text wide" onClick={() => setAll(true)}>More options</button>}
          {onFoot < 35 * 60_000 && <p className="line">Or walk it in about {mins(onFoot)}.</p>}
          {list && !list.length && <p className="empty">No trips found in the next three hours.{!rail && !needs && " Try including the railroads."}</p>}
          {!list && <p className="empty">{updated ? "Checking which trains you can make…" : "Getting live trains first."}</p>}
    <label className="switch"><span>LIRR and Metro-North</span><input type="checkbox" checked={rail || needs} disabled={needs} onChange={(e) => usePrefs.setState({ rail: e.target.checked })} /></label>
        </>}
      {!to && <p className="empty">Routes use the trains running right now, delays included.</p>}
    </div>
  );
}
const leaveBy = (t: Trip, now: number) => { const m = Math.round((t.leave - now) / 60000); return m < -1 ? "You may have missed this one" : m < 1 ? "Leave now" : `Leave in ${m} min`; };
/** Updates a chosen trip with each train's newest times. */
function renew(t: Trip, by: ReadonlyMap<string, Train>): Trip {
  const legs = t.legs.map((l): Leg => {
    const live = l.ride.train && by.get(l.ride.train.id);
    if (!live) return l;
    const stops = l.ride.stops.map((s) => { const c = live.calls.find((x) => x.s === s.s); return c ? { s: s.s, at: c.arr } : s; });
    return { ...l, ride: { ...l.ride, train: live, stops }, dep: stops[l.from].at, arr: stops[l.to].at };
  });
  return { ...t, legs, arrive: legs.at(-1)!.arr + t.last };
}

function Detail({ trip, from, to, now }: { trip: Trip; from: string; to: string; now: number }) {
  const net = useNet(), Late = ({ t, now }: { t: Train; now: number }) => { const l = lateText(net, t, now); return l && <em className={l.level}>{l.text}</em>; }, [open, setOpen] = useState<number | null>(null);
  const tight = useMemo(() => trip.legs.map((l, i) => { const n = trip.legs[i + 1]; return n ? n.dep - l.arr - walkMs(l.walk) : Infinity; }), [trip]);
  return (
    <div className="detail">
      <header><button type="button" className="round" aria-label="Other trips" onClick={() => setUI({ trip: null })}><Icon n="back" /></button><div><h1>{mins(trip.arrive - trip.leave)}</h1><p>{leaveBy(trip, now)}, arrive {clock(trip.arrive)}</p></div></header>
      <ol className="legs">
        <li className="foot"><Icon n="walk" /><span><b>Walk {mins(trip.first)}</b><small>{from} to {net.stations[trip.start].n}</small></span><small>{clock(trip.leave)}</small></li>
        {trip.legs.map((l, i) => { const r = net.routes[l.ride.route], a = l.ride.stops[l.from], b = l.ride.stops[l.to], n = l.to - l.from, end = net.stations[l.ride.stops.at(-1)!.s].n, next = trip.legs[i + 1], t = l.ride.train; return [
          <li key={i} className="ride" style={{ "--c": r.c } as React.CSSProperties}>
            <button type="button" className="board" onClick={() => stationOf(a.s)}><b>{net.stations[a.s].n}</b><small>{clock(l.dep)}</small></button>
            <div className="on"><Bullet id={l.ride.route} size={28} /><span><b>Toward {end}</b>{t ? <button type="button" className="text" onClick={() => trainOf(t.id)}>{t.state === "waiting" ? "See this train" : `Train is ${t.state === "at" ? "at" : "near"} ${net.stations[t.calls[t.next].s].n}`}</button> : <small>From the timetable, not live yet</small>}{t && <Late t={t} now={now} />}</span></div>
            <button type="button" className="text" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{n} {n === 1 ? "stop" : "stops"}, {mins(l.arr - l.dep)}</button>
            {open === i && <ul className="mid">{l.ride.stops.slice(l.from + 1, l.to).map((s) => <li key={s.s}>{net.stations[s.s].n}<small>{clock(s.at)}</small></li>)}</ul>}
            <button type="button" className="board" onClick={() => stationOf(b.s)}><b>{net.stations[b.s].n}</b><small>{clock(l.arr)}</small></button>
          </li>,
          next && <li key={`c${i}`} className="foot"><Icon n="walk" /><span><b>Change trains</b><small>{next.dep - l.arr < 0 ? "This connection no longer works. Check the other trips." : tight[i] < 60_000 ? `Tight: ${mins(next.dep - l.arr)} to change` : `${mins(next.dep - l.arr)} to change`}</small></span></li>,
        ]; })}
        <li className="foot"><Icon n="walk" /><span><b>Walk {mins(trip.last)}</b><small>{net.stations[trip.end].n} to {to}</small></span><small>{clock(trip.arrive)}</small></li>
      </ol>
    </div>
  );
}
