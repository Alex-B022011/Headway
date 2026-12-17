import { useEffect, useRef, useState, type CSSProperties } from "react";
import { place } from "../core/trains";
import { open, setUI, toast, useLive, useUI } from "../state";
import { Bullet, Bullets, Due, Head, Icon, More, clock, lateText, lineName, stationOf, useFlip, useNet, useNow } from "./bits";

export function TrainPage({ id }: { id: string }) {
  const net = useNet(), live = useLive((l) => l.byId.get(id)), now = useNow(1000), follow = useUI((u) => u.follow), keep = useRef(live), list = useRef<HTMLOListElement>(null);
  if (live) keep.current = live;
  const t = keep.current, r = t && net.routes[t.route];
  useFlip(list, t ? `${t.next}${t.state}` : "");
  if (!t || !r) return <><Head title="Train finished" /><div className="scroll"><p className="empty">This train isn't in the live feed anymore.</p></div></>;
  const c = t.calls[t.next], from = t.from == null ? null : net.stations[t.from], dest = net.stations[t.calls.at(-1)!.s], spot = place(net, t, now), moving = t.state === "moving" && !!from, part = moving && spot?.path?.len ? Math.min(1, spot.d / spot.path.len) : 1, late = lateText(net, t, now), next = net.stations[c.s].n;
  const status = !live ? "Finished its run" : t.state === "waiting" ? `Leaves ${next} at ${clock(c.dep)}` : t.state === "at" ? `At ${next}` : t.close ? `Arriving at ${next}` : `Next stop ${next}`;
  return (
    <>
      <Head title={dest.n} sub={<button type="button" className="sub" onClick={() => open({ p: "line", id: t.route })}><Bullet id={t.route} size={22} />{lineName(r)}</button>} action={<button type="button" className="round" aria-pressed={follow} aria-label={follow ? "Stop following" : "Follow on the map"} onClick={() => setUI({ follow: !follow })}><Icon n="locate" /></button>} />
      <div className="scroll">
        <p className="state"><span key={status}>{status}</span>{live && (late ? <em className={late.level}>{late.text}</em> : t.state !== "waiting" && t.late != null && <em className="good">on time</em>)}</p>
        <ol className="strip" ref={list} style={{ "--c": r.c } as CSSProperties}>
          {moving && <li key={`s${from.id}`} className="passed"><button type="button" onClick={() => stationOf(from.id)}><b>{from.n}</b></button></li>}
          {t.calls.slice(t.next).map((x, i) => { const s = net.stations[x.s]; return (
            <li key={`s${x.s}`}>
              {i === 0 && t.state !== "waiting" && <i className="car" style={{ transform: `translateY(${(part - 1) * 52}px)` }}><Bullet id={t.route} size={22} /></i>}
              <button type="button" onClick={() => stationOf(x.s)}><span><b>{s.n}</b><Bullets ids={[...s.routes, ...net.joined(s).flatMap((j) => j.routes)].filter((q) => net.routes[q].sys === "subway" && q !== t.route.replace(/X$/, ""))} size={15} />{x.track && <small>Track {x.track}</small>}</span>
                {i === 0 ? t.state === "at" ? <span className="due soon">Here</span> : <Due at={x.arr} now={now} /> : <time>{clock(x.arr)}</time>}</button>
            </li>
          ); })}
        </ol>
        <Share text={`I'm on the ${r.t} train to ${dest.n}.`} stops={t.calls.slice(t.next).map((x) => [net.stations[x.s].n, clock(x.arr)])} />
        <More title="About this position"><p className="line">{t.sys === "subway" ? "Subway trains don't send GPS. This comes from track signals and the next predicted arrival, so it's an estimate between stations." : t.gps ? "From the train's own GPS, moved along the track since its last reading." : "This train isn't sending a position, so it's placed by its arrival times."}{t.sys === "subway" && t.late == null && t.state !== "waiting" && " It isn't in the printed timetable, so there's no way to say if it's late."}{t.seen > 0 && <small>Last heard from {ago(now - t.seen)}</small>}</p></More>
      </div>
    </>
  );
}
const ago = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} seconds ago` : `${Math.round(s / 60)} min ago`; };

function Share({ text, stops }: { text: string; stops: [string, string][] }) {
  const [on, setOn] = useState(false), ref = useRef<HTMLSelectElement>(null);
  useEffect(() => { if (on) ref.current?.focus(); }, [on]);
  const send = async (i: number) => {
    const msg = `${text} I should get to ${stops[i][0]} at ${stops[i][1]}.`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ text: msg }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(msg); toast("Copied"); } catch { toast(msg); }
  };
  if (stops.length < 2) return null;
  return on ? <label className="field">Where are you getting off?<select ref={ref} defaultValue="" onChange={(e) => { void send(Number(e.target.value)); setOn(false); }}><option value="" disabled>Choose a stop</option>{stops.slice(1).map(([n, at], i) => <option key={n + i} value={i + 1}>{n}, {at}</option>)}</select></label> : <button type="button" className="btn" onClick={() => setOn(true)}>Share my arrival time</button>;
}
