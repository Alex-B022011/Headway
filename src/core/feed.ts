// Reads the MTA's real-time feeds (GTFS-realtime protocol buffers, plus the subway's and railroads' own extra fields).
export interface RawCall { stop: string; arr: number; dep: number; track: string; note: string; delay: number | null; skipped: boolean }
export interface RawTrip { id: string; date: string; route: string; train: string; assigned: boolean; dir: number; calls: RawCall[]; v: RawVehicle | null }
export interface RawVehicle { trip: string; date: string; stop: string; status: number; at: number; gps: [number, number] | null }
export interface Feed { made: number; trips: RawTrip[] }

class Reader {
  private p = 0;
  private v: DataView;
  constructor(private b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  get more() { return this.p < this.b.length; }
  varint(): number {
    let n = 0, m = 1, c;
    do { c = this.b[this.p++]; n += (c & 127) * m; m *= 128; } while (c & 128 && this.p < this.b.length);
    return n;
  }
  /** Negative numbers arrive as 64-bit two's complement. */
  signed(): number { let n = 0n, s = 0n, c; do { c = this.b[this.p++]; n |= BigInt(c & 127) << s; s += 7n; } while (c & 128 && this.p < this.b.length); return Number(BigInt.asIntN(64, n)); }
  float(): number { const n = this.v.getFloat32(this.p, true); this.p += 4; return n; }
  bytes(): Uint8Array { const n = this.varint(); return this.b.subarray(this.p, (this.p += n)); }
  skip(wire: number) { if (wire === 0) this.varint(); else if (wire === 2) this.bytes(); else this.p += wire === 1 ? 8 : 4; }
}
const utf = new TextDecoder(), str = (r: Reader) => utf.decode(r.bytes());
function read(b: Uint8Array, on: Record<number, (r: Reader) => void>) {
  const r = new Reader(b);
  while (r.more) { const tag = r.varint(), f = on[Math.floor(tag / 8)]; if (f) f(r); else r.skip(tag & 7); }
}
const NYCT = 1001, RAILROAD = 1005;

export function parse(buf: ArrayBuffer): Feed {
  const out: Feed = { made: 0, trips: [] }, loose: RawVehicle[] = [];
  read(new Uint8Array(buf), {
    1: (h) => read(h.bytes(), { 3: (r) => { out.made = r.varint() * 1000; } }),
    2: (e) => {
      let trip: RawTrip | null = null, veh: RawVehicle | null = null;
      read(e.bytes(), {
        3: (u) => {
          const t: RawTrip = (trip = { id: "", date: "", route: "", train: "", assigned: false, dir: 0, calls: [], v: null });
          read(u.bytes(), {
            1: (d) => read(d.bytes(), { 1: (r) => { t.id = str(r); }, 3: (r) => { t.date = str(r); }, 5: (r) => { t.route = str(r); }, [NYCT]: (x) => read(x.bytes(), { 1: (r) => { t.train = str(r); }, 2: (r) => { t.assigned = r.varint() === 1; }, 3: (r) => { t.dir = r.varint(); } }) }),
            2: (s) => {
              const c: RawCall = { stop: "", arr: 0, dep: 0, track: "", note: "", delay: null, skipped: false };
              const time = (k: "arr" | "dep") => (r: Reader) => read(r.bytes(), { 1: (x) => { c.delay = x.signed(); }, 2: (x) => { c[k] = x.varint() * 1000; } });
              read(s.bytes(), { 4: (r) => { c.stop = str(r); }, 2: time("arr"), 3: time("dep"), 5: (r) => { c.skipped = r.varint() === 1; },
                [NYCT]: (x) => read(x.bytes(), { 1: (r) => { c.track ||= str(r); }, 2: (r) => { c.track = str(r); } }),
                [RAILROAD]: (x) => read(x.bytes(), { 1: (r) => { c.track = str(r); }, 2: (r) => { c.note = str(r); } }) });
              if (c.stop && (c.arr || c.dep)) { c.arr ||= c.dep; c.dep ||= c.arr; t.calls.push(c); }
            },
          });
        },
        4: (u) => {
          const v: RawVehicle = (veh = { trip: "", date: "", stop: "", status: 2, at: 0, gps: null });
          read(u.bytes(), { 1: (d) => read(d.bytes(), { 1: (r) => { v.trip = str(r); }, 3: (r) => { v.date = str(r); } }), 4: (r) => { v.status = r.varint(); }, 5: (r) => { v.at = r.varint() * 1000; }, 7: (r) => { v.stop = str(r); },
            2: (p) => { let lat = 0, lon = 0; read(p.bytes(), { 1: (r) => { lat = r.float(); }, 2: (r) => { lon = r.float(); } }); if (lat && lon) v.gps = [lon, lat]; } });
        },
      });
      const t = trip as RawTrip | null, v = veh as RawVehicle | null;
      if (t) { if (v) t.v = v; if (t.calls.length) out.trips.push(t); } else if (v) loose.push(v);
    },
  });
  const by = new Map(out.trips.map((t) => [`${t.id}|${t.date}`, t]));
  for (const v of loose) { const t = by.get(`${v.trip}|${v.date}`); if (t) t.v = v; }
  return out;
}

const ROOT = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/";
export const FEEDS: { url: string; sys: "subway" | "lirr" | "mnr"; lettered?: boolean }[] = [
  ...["gtfs", "gtfs-ace", "gtfs-bdfm", "gtfs-g", "gtfs-jz", "gtfs-nqrw", "gtfs-l", "gtfs-si"].map((f) => ({ url: `${ROOT}nyct%2F${f}`, sys: "subway" as const, lettered: /-(ace|bdfm|g|jz|nqrw)$/.test(f) })),
  { url: `${ROOT}lirr%2Fgtfs-lirr`, sys: "lirr" }, { url: `${ROOT}mnr%2Fgtfs-mnr`, sys: "mnr" },
];
export const ALERTS = ["subway", "lirr", "mnr"].map((s) => `${ROOT}camsys%2F${s}-alerts.json`), OUTAGES = `${ROOT}nyct%2Fnyct_ene.json`;
export async function get(url: string, ms = 15000): Promise<Response> {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`MTA ${r.status}`);
  return r;
}
