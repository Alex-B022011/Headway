import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Net, Route } from "../core/net";
import type { Timetable } from "../core/timetable";
import { stuck, type Train } from "../core/trains";
import { back, open } from "../state";

export const Ctx = createContext<{ net: Net; tt: () => Timetable | null }>(null!);
export const useNet = () => useContext(Ctx).net;

export function useNow(every = 1000) {
  const [now, set] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) set(Date.now()); }, every); return () => clearInterval(t); }, [every]);
  return now;
}
const ICON: Record<string, ReactNode> = {
  near: <><path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z" /><circle cx="12" cy="9.500" r="2.400" /></>, trip: <><circle cx="6" cy="18.500" r="2.300" /><circle cx="18" cy="5.500" r="2.300" /><path d="M8.300 18.500H15a3.250 3.250 0 0 0 0-6.500H9a3.250 3.250 0 0 1 0-6.500h6.700" /></>,
  lines: <><rect x="5" y="3.500" width="14" height="14" rx="3.500" /><path d="M5 11.500h14M8 20.500l1.500-3M16 20.500l-1.500-3" /><path d="M8.800 14.500h.01M15.200 14.500h.01" strokeWidth="2.600" /></>, alerts: <path d="M12 4 2.800 19.500h18.400zM12 10v4.500M12 17v.01" />,
  status: <path d="M3.500 12.500h3.800l2.700-7 4 13 2.700-6h3.800" />,
  locate: <><circle cx="12" cy="12" r="6" /><path d="M12 2.500V6M12 18v3.500M2.500 12H6M18 12h3.500" /></>, search: <><circle cx="10.500" cy="10.500" r="6.200" /><path d="m15.200 15.200 5 5" /></>, close: <path d="m6 6 12 12M18 6 6 18" />, back: <path d="M14.500 5 7.500 12l7 7" />, swap: <path d="M8 4v15m0 0-3.500-3.500M8 19l3.500-3.500M16 20V5m0 0-3.500 3.500M16 5l3.500 3.500" />,
  star: <path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z" />, walk: <><circle cx="13" cy="4.300" r="1.700" fill="currentColor" stroke="none" /><path d="m9 21 2.500-6L9.800 12l1.200-4.500 3 1 1.500 3 2.500 1M11 7.500 7.500 9.300 7 12.500M11.500 15l3 2 1 4" /></>,
  lift: <><rect x="4.500" y="3.500" width="15" height="17" rx="2.500" /><path d="m9 10 3-3 3 3M9 14l3 3 3-3" /></>, stairs: <path d="M4 19.500h4v-4h4v-4h4v-4h4" />, access: <><circle cx="10.500" cy="4.200" r="1.600" fill="currentColor" stroke="none" /><path d="M10.500 7.500V13h5l2.500 5.500M10.500 10h4M8 11.500a5 5 0 1 0 6.200 6.600" /></>, sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.500v2.700M12 18.800v2.700M2.500 12h2.700M18.800 12h2.700M5.300 5.300l1.900 1.900M16.800 16.800l1.900 1.900M18.700 5.300l-1.900 1.900M7.200 16.800l-1.900 1.900" /></>, moon: <path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z" />, go: <path d="m9 5 7 7-7 7" />, layers: <path d="m12 4 8.500 4.500L12 13 3.500 8.500zM3.800 12.800 12 17l8.200-4.200M3.800 16.600 12 20.800l8.200-4.200" />,
};
export const Icon = ({ n, size = 24, fill }: { n: string; size?: number; fill?: boolean }) => <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICON[n]}</svg>;

export function Bullet({ id, size = 24, mini }: { id: string; size?: number; mini?: boolean }) {
  const r = useNet().routes[id];
  if (!r) return null;
  if (r.sys !== "subway" && mini) return <span className="plate mini" style={{ background: r.c, color: r.k, width: size, height: size * 0.82, lineHeight: `${size * 0.82}px`, fontSize: size * 0.46 }} aria-label={r.n}>{r.sys === "lirr" ? "LI" : "MN"}</span>;
  if (r.sys !== "subway") return <span className="plate" style={{ background: r.c, color: r.k, fontSize: size * 0.54, height: size, lineHeight: `${size}px` }}>{r.t}</span>;
  return <span className={/X$/.test(id) ? "bullet diamond" : "bullet"} style={{ width: size, height: size, background: r.c, color: r.k, fontSize: size * (r.t.length > 2 ? 0.4 : 0.68) }} aria-label={`${r.t}${/X$/.test(id) ? " express" : ""} train`}><b>{r.t}</b></span>;
}
/** One bullet per letter: the three S shuttles look the same on a sign. */
export const Bullets = ({ ids, size = 20 }: { ids: string[]; size?: number }) => { const net = useNet(), seen = new Set<string>(); return <span className="bullets">{ids.filter((r) => { const k = net.routes[r] && `${net.routes[r].sys}${net.routes[r].t}`; return k && !seen.has(k) && seen.add(k); }).map((r) => <Bullet key={r} id={r} size={size} />)}</span>; };
/** Turns "[A]" in MTA text into bullets. */
export function Rich({ text, size = 19 }: { text: string; size?: number }) {
  const net = useNet(), real = (x: string) => (net.routes[x] ? x : x === "S" ? "GS" : x === "SIR" ? "SI" : null);
  return <>{text.split(/(\[[^\]]{1,24}\])/).map((p, i) => { const m = /^\[(.+)\]$/.exec(p); if (!m) return p; const r = real(m[1]); return r ? <Bullet key={i} id={r} size={size} /> : /shuttle bus/i.test(m[1]) ? <b key={i}>shuttle bus</b> : /accessibility/i.test(m[1]) ? <Icon key={i} n="access" size={18} /> : <span key={i}>{m[1]}</span>; })}</>;
}

export const clock = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(t);
export const mins = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`; };
export const day = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).format(t);

/** Minutes until a train, counting down like a platform clock. */
export function Due({ at, now }: { at: number; now: number }) {
  const s = (at - now) / 1000, m = Math.floor(s / 60 + 0.25);
  return <span className={`due ${m < 1 ? "soon" : ""}`}>{m < 1 ? "Now" : m >= 60 ? <b>{clock(at)}</b> : <><b key={m}>{m}</b><small>min</small></>}</span>;
}
/** What to say about a train's timing, or nothing when it's fine. */
export function lateText(net: Net, t: Train, now: number): { text: string; level: "warn" | "bad" } | null {
  const s = stuck(net, t, now), l = t.late == null ? 0 : Math.round(t.late / 60);
  return s ? { text: `stopped for ${s} min`, level: "bad" } : l >= 3 ? { text: `${l} min late`, level: l >= 10 ? "bad" : "warn" } : null;
}
export const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="section"><h2>{title}</h2>{children}</section>;
export const Head = ({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) => <header className="head"><button type="button" className="round" aria-label="Back" onClick={back}><Icon n="back" /></button><div><h1>{title}</h1>{sub}</div>{action}</header>;

/** Extra detail that stays out of the way until asked for, then opens smoothly. */
export function More({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  const [on, set] = useState(false), [seen, setSeen] = useState(false);
  return <div className="more" data-open={on}><button type="button" aria-expanded={on} onClick={() => { setSeen(true); set(!on); }}>{title}{count != null && <small>{count}</small>}<Icon n="go" size={17} /></button><div className="more-in" inert={!on}><div>{seen && children}</div></div></div>;
}
/** Counts up to a number the first time, then follows it. */
export function Count({ n }: { n: number }) {
  const [v, set] = useState(0), at = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { set(n); return; }
    const from = at.current, t0 = performance.now(); let f = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 900), x = Math.round(from + (n - from) * (1 - (1 - k) ** 4)); at.current = x; set(x); if (k < 1) f = requestAnimationFrame(step); };
    f = requestAnimationFrame(step);
    return () => cancelAnimationFrame(f);
  }, [n]);
  return <span className="count">{v}</span>;
}
/** When rows leave or change order, the rest slide into place. */
export function useFlip(ref: RefObject<HTMLElement | null>, key: string) {
  const was = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const el = ref.current, now = new Map<Element, number>();
    if (!el) return;
    for (const c of el.children) {
      const y = (c as HTMLElement).offsetTop, old = was.current.get(c); now.set(c, y);
      if (old != null && Math.abs(old - y) > 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches) c.animate([{ transform: `translateY(${old - y}px)` }, { transform: "none" }], { duration: 480, easing: "cubic-bezier(.2,.85,.25,1)" });
    }
    was.current = now;
  }, [key]);
}
export const stationOf = (id: number) => open({ p: "station", id });
export const trainOf = (id: string) => open({ p: "train", id });
export const lineName = (r: Route) => (r.sys === "subway" ? (r.t === "SIR" || r.t === "S" ? r.n : `${r.t} train`) : r.n);
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return <div className="choice" role="radiogroup" aria-label={label} style={{ "--n": options.length, "--at": options.findIndex((o) => o.v === value) } as React.CSSProperties}>{options.map((o) => <button type="button" key={o.v} role="radio" aria-checked={o.v === value} onClick={() => onChange(o.v)}>{o.label}</button>)}</div>;
}
