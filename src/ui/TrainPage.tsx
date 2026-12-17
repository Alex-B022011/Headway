import { useEffect, useRef, useState } from "react";
import { place } from "../core/trains";
import { back, open, setUI, toast, useLive, useUI } from "../state";
import { Bullet, Bullets, Due, Health, Icon, clock, lineName, stationOf, useNet, useNow } from "./bits";

export function TrainPage({ id }: { id: string }) {
  const net = useNet(), live = useLive((l) => l.byId.get(id)), now = useNow(1000), follow = useUI((u) => u.follow), keep = useRef(live), [all, setAll] = useState(false);
  if (live) keep.current = live;
  const t = keep.current, r = t && net.routes[t.route];
  const bar = <button type="button" className="round" aria-label="Back" onClick={back}><Icon n="back" /></button>;
  if (!t || !r) return <><header className="head">{bar}<div><h1>Train finished</h1></div></header><div className="scroll"><p className="empty">This train isn't in the live feed anymore.</p></div></>;
  const last = t.calls.at(-1)!, c = t.calls[t.next], from = t.from == null ? null : net.stations[t.from], dest = net.stations[last.s];
  const spot = place(net, t, now), part = t.state === "moving" && spot?.path && spot.path.len ? Math.min(1, spot.d / spot.path.len) : t.state === "at" ? 1 : 0;
  const status = !live ? "Reached the end of its run" : t.state === "waiting" ? `Leaves ${net.stations[c.s].n} at ${clock(c.dep)}` : t.state === "at" ? `At ${net.stations[c.s].n}` : t.close ? `Pulling into ${net.stations[c.s].n}` : from ? `Between ${from.n} and ${net.stations[c.s].n}` : `Heading for ${net.stations[c.s].n}`;
  const rows = t.calls.slice(t.next), show = all || rows.length <= 40 ? rows : rows.slice(0, 40);
  return (
    <>
      <header className="head">{bar}<div><h1>{dest.n}</h1><button type="button" className="sub" onClick={() => open({ p: "line", id: t.route })}><Bullet id={t.route} size={24} />{lineName(r)}<Icon n="go" size={15} /></button></div><button type="button" className="round" aria-pressed={follow} aria-label={follow ? "Stop following" : "Follow on the map"} onClick={() => setUI({ follow: !follow })}><Icon n="locate" /></button></header>
      <div className="scroll">
        <div className="state"><p>{status}</p><Health t={t} now={now} always /></div>
        <ol className="strip" style={{ "--c": r.c, "--ink": r.k } as React.CSSProperties}>
          {t.state === "moving" && from && <li className="passed"><button type="button" onClick={() => stationOf(from.id)}><span><b>{from.n}</b><small>Left {clock(t.left)}</small></span></button></li>}
          {show.map((x, i) => { const s = net.stations[x.s], late = x.plan == null ? 0 : Math.round((x.arr - x.plan) / 60000); return (
            <li key={x.stop + i} className={i === 0 ? "first" : ""}>
              {i === 0 && t.state !== "waiting" && <i className="car" style={{ "--p": t.state === "moving" ? part : 1 } as React.CSSProperties} data-move={t.state === "moving" && !!from}><Bullet id={t.route} size={22} /></i>}
              <button type="button" onClick={() => stationOf(x.s)}><span><b>{s.n}</b><Bullets ids={[...s.routes, ...net.joined(s).flatMap((j) => j.routes)].filter((q) => q.replace(/X$/, "") !== t.route.replace(/X$/, ""))} size={17} />{x.track && <small>Track {x.track}</small>}</span>
                <span className="when">{i === 0 && t.state === "at" ? <span className="due soon">Here</span> : <Due at={x.arr} now={now} />}<small>{clock(x.arr)}{late >= 3 && x.plan ? <s>{clock(x.plan)}</s> : null}</small></span></button>
            </li>
          ); })}
        </ol>
        {show.length < rows.length && <button type="button" className="btn" onClick={() => setAll(true)}>Show every stop</button>}
        <p className="fine">{t.sys === "subway" ? `Subway trains don't broadcast GPS. This position comes from track signals${t.seen ? `, last heard ${ago(now - t.seen)}` : ""}.` : t.gps ? `GPS from the train, ${ago(now - t.seen)}, moved along the track since then.` : "This train isn't sending its position, so it's drawn from its arrival times."}{t.num && ` Train ${t.num}.`}</p>
        <ShareButton text={`I'm on the ${t.sys === "subway" ? `${r.t} train` : `${r.n} train`} to ${dest.n}.`} stops={rows.map((x) => [net.stations[x.s].n, clock(x.arr)])} />
      </div>
    </>
  );
}
const ago = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} seconds ago` : `${Math.round(s / 60)} min ago`; };

function ShareButton({ text, stops }: { text: string; stops: [string, string][] }) {
  const [on, setOn] = useState(false), ref = useRef<HTMLSelectElement>(null);
  useEffect(() => { if (on) ref.current?.focus(); }, [on]);
  const send = async (i: number) => {
    const msg = `${text} I should get to ${stops[i][0]} at ${stops[i][1]}.`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ text: msg }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(msg); toast("Copied. Paste it to whoever's waiting."); } catch { toast(msg); }
  };
  if (stops.length < 2) return null;
  return on ? <label className="field">Where are you getting off?<select ref={ref} defaultValue="" onChange={(e) => { void send(Number(e.target.value)); setOn(false); }}><option value="" disabled>Choose a stop</option>{stops.slice(1).map(([n, at], i) => <option key={n + i} value={i + 1}>{n}, {at}</option>)}</select></label> : <button type="button" className="btn" onClick={() => setOn(true)}>Send someone my arrival time</button>;
}
