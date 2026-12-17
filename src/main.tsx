import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { Net } from "./core/net";
import { Timetable } from "./core/timetable";
import { App } from "./ui/App";
import { toast } from "./state";

const root = createRoot(document.getElementById("root")!);
async function start() {
  root.render(<p className="boot"><i /><i /><i /></p>);
  try {
    const get = async (f: string) => { const r = await fetch(`data/${f}.json`); if (!r.ok) throw new Error(f); return r.json(); };
    const [network] = await Promise.all([get("network"), Promise.race([Promise.all([document.fonts.load('700 16px "Archivo Variable"'), document.fonts.load('400 16px "Archivo Variable"')]), new Promise((r) => setTimeout(r, 2500))])]);
    const net = new Net(network), box: { tt: Timetable | null } = { tt: null };
    // The timetable only adds lateness and later trains, so the map doesn't wait for it.
    const later = get("timetable").then((d) => { box.tt = new Timetable(d); }, () => {});
    await Promise.race([later, new Promise((r) => setTimeout(r, 700))]);
    root.render(<App net={net} tt={() => box.tt} />);
  } catch { root.render(<div className="boot-fail"><h1>Headway didn't load</h1><p>Check your connection, then try again.</p><button type="button" className="btn main" onClick={() => void start()}>Try again</button></div>); }
}
void start();
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller;
  void navigator.serviceWorker.register("sw.js").then((r) => document.addEventListener("visibilitychange", () => { if (!document.hidden) void r.update().catch(() => {}); }));
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had) toast("Updated. Reopen Headway to see what's new."); });
}
