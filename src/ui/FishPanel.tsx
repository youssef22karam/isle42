import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import Thumb from "./FishThumb";
import type { Species } from "../isle/fish/engine/types";
import { SWIM_LABEL, fishLength, type BakedEntry, type FishApi, type FishInspect, type FishRow, type FishState, type SpawnResult } from "./fish";
// Marine life: put the fishes project's fishes in the water in front of the diver — any species of its catalogue,
// any of the 400 pre-baked random fishes (instant, zero-freeze), or one its generator makes live.
// (no backdrop blur: like the other controls, this is always over the moving canvas)
const chrome = "border border-[rgba(160,200,225,0.32)] bg-[rgba(8,18,28,0.86)] text-[#e8f2f8]";
const COUNTS = [1, 3, 5, 8];
const SIZES: [number, string][] = [
  [1, "Life size"],
  [2, "×2"],
  [5, "×5"],
  [10, "×10"]
];
type Tab = "atlas" | "pack" | "new" | "water";
// The field-guide plate of a species, drawn only once its row is near the view (a hundred body lofts at once is slow).
function Plate({ sp }: { sp: Species }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setOn(true);
          io.disconnect();
        }
      },
      { rootMargin: "240px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [on]);
  return (
    <div ref={ref} className="flex h-[40px] w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-md bg-[rgba(120,180,215,0.10)]">
      {on && <Thumb sp={sp} w={72} h={40} />}
    </div>
  );
}
function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded-lg border border-white/15 text-[11.5px] font-semibold">
      {options.map(([v, text]) => (
        <button key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)} className={`px-2.5 py-1.5 transition-colors ${v === value ? "bg-[#2e7fb8] text-white" : "text-white/70 hover:bg-white/10"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}
export function FishPanel({ api, state, under, onClose, say }: { api: FishApi; state: FishState | null; under: boolean; onClose: () => void; say: (text: string) => void }) {
  const [tab, setTab] = useState<Tab>("atlas");
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("All");
  const [count, setCount] = useState(1);
  const [size, setSize] = useState(1);
  const [habitat, setHabitat] = useState("");
  const [want, setWant] = useState("");
  const [pq, setPq] = useState("");
  const [pKind, setPKind] = useState("all");
  const [last, setLast] = useState<SpawnResult | null>(null);
  const [rows, setRows] = useState<FishRow[]>([]);
  const [bakedRandoms, setBakedRandoms] = useState<BakedEntry[]>(() => api.bakedRandoms());
  const species = useMemo(() => api.catalogue(), [api]);
  const habitats = useMemo(() => api.habitats(), [api]);
  const habNames = useMemo(() => {
    const m: Record<string, string> = {};
    for (const h of habitats) m[h.id] = h.name;
    return m;
  }, [habitats]);
  const groups = useMemo(() => ["All", ...Array.from(new Set(species.map((s) => s.group))).sort()], [species]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return species.filter((s) => (group === "All" || s.group === group) && (!needle || `${s.name} ${s.sci} ${s.group}`.toLowerCase().includes(needle)));
  }, [species, q, group]);
  const shownPack = useMemo(() => {
    const needle = pq.trim().toLowerCase();
    return bakedRandoms.filter((e) => {
      if (pKind === "horse" && e.kind !== "horse" && e.want !== "horse") return false;
      if (pKind === "show" && e.want !== "show") return false;
      if (pKind === "fish" && (e.kind === "horse" || e.want === "horse" || e.want === "show")) return false;
      if (pKind.startsWith("hab:") && e.habitat !== pKind.slice(4)) return false;
      if (!needle) return true;
      return `${e.name} ${e.sci} ${e.habitat} ${e.tier} ${e.group}`.toLowerCase().includes(needle);
    });
  }, [bakedRandoms, pq, pKind]);
  const bakeSummary = api.bakedSummary();
  // the fishes in the water: what each is doing changes all the time
  useEffect(() => {
    const read = () => {
      setRows(api.list());
      setBakedRandoms(api.bakedRandoms());
    };
    read();
    const t = window.setInterval(() => setRows(api.list()), 400);
    window.addEventListener("isle:fish", read);
    window.addEventListener("isle:bake", read);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("isle:fish", read);
      window.removeEventListener("isle:bake", read);
    };
  }, [api]);
  const done = useCallback(
    (r: SpawnResult) => {
      if (!r.ok) return say(r.reason || "Could not do that here");
      const suffix = count > 1 ? ` × ${count}` : "";
      say(r.baked ? `Spawned ${r.name}${suffix}` : `Growing ${r.name}${suffix}…`);
    },
    [say, count]
  );
  const generate = (forceLive = false) => {
    const r = api.spawnRandom({ habitat: want ? "ornamental" : habitat, count, size, want, forceLive });
    if (r.ok) setLast(r);
    done(r);
  };
  const spawnRandomFromPack = () => {
    const pool = shownPack.length ? shownPack : bakedRandoms;
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    done(api.spawnBaked(pick.key, { count, size }));
  };
  const tabBtn = (id: Tab, text: ReactNode) => (
    <button onClick={() => setTab(id)} aria-pressed={tab === id} className={`flex-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11.5px] font-semibold transition-colors ${tab === id ? "bg-[#2e7fb8] text-white" : "text-white/70 hover:bg-white/10"}`}>
      {text}
    </button>
  );
  const small = "rounded-lg border border-white/15 px-2.5 py-1.5 text-[11.5px] font-semibold text-white/80 hover:bg-white/10 disabled:opacity-40";
  const allHeld = rows.length > 0 && rows.every((r) => r.frozen);
  return (
    <div className={`pointer-events-auto absolute left-3 top-[104px] bottom-[150px] flex w-[min(368px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl shadow-2xl max-[520px]:bottom-[96px] ${chrome}`} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2 px-3.5 pb-2 pt-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-semibold tracking-wide">Marine life</span>
            {bakeSummary.ready && (
              <span className="rounded-full border border-[#34d399]/40 bg-[#10b981]/18 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[#6ee7b7]">
                Instant
              </span>
            )}
          </div>
          <div className="truncate text-[11px] text-white/55">
            {state?.busy ? `Growing ${state.busy}…` : under ? (bakeSummary.ready ? `${bakeSummary.totalBaked} pre-baked for zero-freeze spawn` : "Spawns in front of you, side on") : "Dive under water to spawn fishes"}
          </div>
        </div>
        <span className="rounded-full border border-white/15 px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-white/70">
          {state?.count ?? rows.length}/{state?.max ?? 32}
        </span>
        <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {state?.busy && <div className="mx-3.5 mb-2 h-[3px] overflow-hidden rounded-full bg-white/10"><div className="h-full w-1/3 animate-pulse rounded-full bg-[#5fb6ea]" /></div>}
      <div className="mx-3 flex gap-1 rounded-xl bg-white/5 p-1">
        {tabBtn("atlas", <>Atlas <span className="font-mono text-[10px] opacity-70">{species.length}</span></>)}
        {bakedRandoms.length > 0 && tabBtn("pack", <>Baked <span className="font-mono text-[10px] opacity-70">{bakedRandoms.length}</span></>)}
        {tabBtn("new", "Generate")}
        {tabBtn("water", <>Water <span className="font-mono text-[10px] opacity-70">{rows.length}</span></>)}
      </div>
      {tab !== "water" && (
        <div className="flex flex-wrap items-center gap-2 px-3.5 pt-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">How many</span>
          <Seg label="How many" value={count} onChange={setCount} options={COUNTS.map((n) => [n, String(n)] as [number, string])} />
          <span className="ml-auto" />
          <Seg label="Size" value={size} onChange={setSize} options={SIZES} />
        </div>
      )}
      {tab === "atlas" && (
        <>
          <div className="flex gap-2 px-3.5 pb-2 pt-2.5">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={`Search ${species.length} species…`} aria-label="Search the species" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-2.5 py-1.5 text-[12.5px] text-white placeholder:text-white/35 focus:border-[#5fb6ea] focus:outline-none" />
            <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group" className="max-w-[128px] rounded-lg border border-white/15 bg-[#0c1a26] px-1.5 py-1.5 text-[11.5px] text-white focus:outline-none">
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
            {shown.map((s) => {
              const baked = api.isBaked("atlas:" + s.id);
              return (
                <button key={s.id} disabled={!under} onClick={() => done(api.spawn(s.id, { count, size }))} title={under ? `Spawn ${s.name}${baked ? " (instant baked)" : ""}` : "Dive under water first"} className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left hover:bg-white/10 disabled:opacity-45">
                  <Plate sp={s} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-[12.5px] font-semibold leading-tight">
                      <span className="truncate">{s.name}</span>
                      {baked && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34d399]" title="Pre-baked (instant spawn)" />}
                    </span>
                    <span className="block truncate text-[10.5px] italic leading-tight text-white/50">{s.sci}</span>
                    <span className="block truncate text-[10px] leading-tight text-white/40">
                      {fishLength(s.lenM)} · {SWIM_LABEL[s.swim.mode] ?? s.swim.mode}
                    </span>
                  </span>
                </button>
              );
            })}
            {!shown.length && <div className="px-3 py-6 text-center text-[12px] text-white/45">No species matches</div>}
          </div>
        </>
      )}
      {tab === "pack" && (
        <>
          <div className="flex gap-1.5 px-3.5 pb-2 pt-2.5">
            <input value={pq} onChange={(e) => setPq(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={`Search ${bakedRandoms.length} random…`} aria-label="Search baked random fishes" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-2.5 py-1.5 text-[12px] text-white placeholder:text-white/35 focus:border-[#5fb6ea] focus:outline-none" />
            <select value={pKind} onChange={(e) => setPKind(e.target.value)} aria-label="Filter baked random fishes" className="max-w-[112px] rounded-lg border border-white/15 bg-[#0c1a26] px-1.5 py-1.5 text-[11px] text-white focus:outline-none">
              <option value="all">All ({bakedRandoms.length})</option>
              <option value="fish">Wild fish</option>
              <option value="show">Ornamental</option>
              <option value="horse">Seahorses</option>
              {habitats.map((h) => (
                <option key={h.id} value={`hab:${h.id}`}>{h.name}</option>
              ))}
            </select>
            <button disabled={!under || !shownPack.length} onClick={spawnRandomFromPack} title="Spawn a random fish from this list instantly" className="shrink-0 rounded-lg bg-[#2e7fb8] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#3a8fca] disabled:opacity-45">
              Random
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
            {shownPack.map((e) => (
              <button key={e.key} disabled={!under} onClick={() => done(api.spawnBaked(e.key, { count, size }))} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-white/10 disabled:opacity-45">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15" style={{ background: `radial-gradient(circle at 35% 30%, ${e.color || "#5fb6ea"}66, rgba(8,20,32,0.85))` }}>
                  <span className="h-3 w-3 rounded-full ring-1 ring-white/40" style={{ background: e.color || "#5fb6ea" }} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-semibold leading-tight">
                    <span className="truncate">{e.name}</span>
                    {e.kind === "horse" && <span className="shrink-0 rounded bg-white/10 px-1 text-[9px] uppercase text-[#9ad9fa]">Horse</span>}
                    {e.want === "show" && <span className="shrink-0 rounded bg-white/10 px-1 text-[9px] uppercase text-[#fde68a]">Show</span>}
                  </span>
                  <span className="block truncate text-[10.5px] italic leading-tight text-white/50">{e.sci}</span>
                  <span className="block truncate text-[10px] leading-tight text-white/40">
                    {fishLength(e.lenM)} · {habNames[e.habitat] || e.habitat || e.group} · {SWIM_LABEL[e.swim] ?? e.swim}
                  </span>
                </span>
              </button>
            ))}
            {!shownPack.length && <div className="px-3 py-6 text-center text-[12px] text-white/45">No baked fish matches</div>}
          </div>
        </>
      )}
      {tab === "new" && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pb-3 pt-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">Kind</div>
          <div className="mt-1.5">
            <Seg
              label="Kind"
              value={want}
              onChange={setWant}
              options={[
                ["", "Any fish"],
                ["horse", "Seahorse / dragon"],
                ["show", "Ornamental"]
              ]}
            />
          </div>
          <div className="mt-3 text-[10.5px] font-semibold uppercase tracking-wider text-white/45">Habitat it evolved in</div>
          <select value={want ? "ornamental" : habitat} disabled={!!want} onChange={(e) => setHabitat(e.target.value)} aria-label="Habitat" className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0c1a26] px-2 py-2 text-[12.5px] text-white focus:outline-none disabled:opacity-50">
            <option value="">Any habitat (surprise me)</option>
            {habitats.map((h) => (
              <option key={h.id} value={h.id}>
                {h.glyph} {h.name} · {h.realm}
              </option>
            ))}
          </select>
          {bakedRandoms.length > 0 ? (
            <>
              <button disabled={!under} onClick={() => generate(false)} className="mt-3.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2e7fb8] text-[13.5px] font-semibold text-white shadow-lg hover:bg-[#3a8fca] disabled:opacity-45">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" />
                </svg>
                Instant random (from {bakedRandoms.length} baked)
              </button>
              <button disabled={!under} onClick={() => generate(true)} className="mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 text-[12px] font-semibold text-white/80 hover:bg-white/10 disabled:opacity-45">
                Live-generate a brand-new seed
              </button>
              <p className="mt-2 text-[11px] leading-snug text-white/45">Instant random spawns straight from your pre-baked pack with zero freeze. Use live-generate if you want an unbaked one-off species.</p>
            </>
          ) : (
            <>
              <button disabled={!under} onClick={() => generate(true)} className="mt-3.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2e7fb8] text-[13.5px] font-semibold text-white shadow-lg hover:bg-[#3a8fca] disabled:opacity-45">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.500 15.500 18 18M18 6l-2.500 2.500M8.500 15.500 6 18" />
                </svg>
                Generate a new species
              </button>
              <p className="mt-2 text-[11px] leading-snug text-white/45">Every press grows a species nobody has seen. Bake the fish pack from the main menu to spawn them instantly without waiting.</p>
            </>
          )}
          {last && (
            <div className="mt-3 rounded-xl border border-white/12 bg-white/5 px-3 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8fd0f5]">{last.tier || "New species"}</div>
              <div className="mt-0.5 text-[13.5px] font-semibold leading-tight">{last.name}</div>
              <div className="text-[11.5px] italic text-white/55">{last.sci}</div>
              <div className="mt-1 font-mono text-[10px] text-white/40">
                {last.habitat} · seed {last.seed}
              </div>
            </div>
          )}
        </div>
      )}
      {tab === "water" && (
        <>
          <div className="flex flex-wrap gap-1.5 px-3.5 pb-2 pt-2.5">
            <button className={small} disabled={!rows.length} onClick={() => api.freeze("all", !allHeld)}>
              {allHeld ? "Release all" : "Freeze all"}
            </button>
            <button className={small} disabled={!rows.length} onClick={() => api.gather()}>
              Call to me
            </button>
            <button className={`${small} ml-auto`} disabled={!rows.length} onClick={() => api.clear()}>
              Remove all
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
            {rows.map((r) => (
              <div key={r.uid} className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 hover:bg-white/5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${r.frozen ? "bg-[#8fd0f5]" : "bg-[#63d09a]"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold leading-tight">{r.name}</span>
                  <span className="block truncate text-[10.5px] leading-tight text-white/50">
                    {fishLength(r.lenM)} · {r.doing} · {r.away < 10 ? r.away.toFixed(1) : Math.round(r.away)} m away
                  </span>
                </span>
                <button onClick={() => api.freeze(r.uid, !r.frozen)} aria-pressed={r.frozen} title={r.frozen ? "Let it swim on" : "Freeze: hold it where it is"} className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${r.frozen ? "border-[#5fb6ea] bg-[rgba(46,127,184,0.5)] text-white" : "border-white/15 text-white/75 hover:bg-white/10"}`}>
                  {r.frozen ? "Frozen" : "Freeze"}
                </button>
                <button onClick={() => api.inspect(r.uid)} title="Freeze it and take a closer look" className="rounded-lg border border-white/15 px-2 py-1.5 text-[11px] font-semibold text-white/85 hover:bg-white/10">
                  Look
                </button>
                <button onClick={() => api.remove(r.uid)} aria-label={`Remove ${r.name}`} title="Remove" className="flex h-7 w-7 items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
            ))}
            {!rows.length && <div className="px-3 py-8 text-center text-[12px] leading-relaxed text-white/45">No fishes in the water yet.<br />Pick one from the Atlas, or generate a new species.</div>}
          </div>
        </>
      )}
      {state?.error && <div className="border-t border-white/10 px-3.5 py-2 text-[11.5px] text-[#ffb4a8]">{state.error}</div>}
    </div>
  );
}
const VIEWS: [string, string][] = [
  ["side", "Side"],
  ["three", "¾"],
  ["front", "Front"],
  ["portrait", "Head"],
  ["gills", "Gills"],
  ["tail", "Tail"],
  ["top", "Top"],
  ["below", "Below"]
];
// A closer look: the held fish under an orbiting camera at the fishes project's own field of view. The whole
// screen takes the pointer here — drag turns the camera, the wheel or a pinch moves it in and out.
export function FishInspectOverlay({ api, info }: { api: FishApi; info: FishInspect }) {
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape") api.inspect(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [api]);
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = 0;
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const p = pts.current.get(e.pointerId);
    if (!p) return;
    if (pts.current.size === 1) api.orbitBy(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.current.size === 2) {
      const [a, b] = Array.from(pts.current.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0 && d > 0) api.dolly(pinch.current / d);
      pinch.current = d;
    }
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    pts.current.delete(e.pointerId);
    pinch.current = 0;
  };
  const btn = "rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition-colors";
  const idle = "text-white/75 hover:bg-white/10";
  const lit = "bg-[#2e7fb8] text-white";
  return (
    <>
      <div className="pointer-events-auto absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onWheel={(e) => api.dolly(Math.exp(e.deltaY * 0.0012))} onContextMenu={(e) => e.preventDefault()} />
      <div className={`pointer-events-none absolute left-1/2 top-3 max-w-[78vw] -translate-x-1/2 rounded-2xl px-4 py-2 text-center shadow-lg ${chrome}`}>
        <div className="truncate text-[14px] font-semibold tracking-wide">{info.name}</div>
        <div className="truncate text-[11px] text-white/55">
          <span className="italic">{info.sci}</span> · {fishLength(info.lenM)} · {SWIM_LABEL[info.swim] ?? info.swim}
        </div>
      </div>
      <div className="absolute bottom-4 left-1/2 flex w-max max-w-[96vw] -translate-x-1/2 flex-col items-center gap-2">
        <div className="pointer-events-none rounded-full bg-black/35 px-3 py-1 text-[11px] text-white/70">Drag to orbit · scroll or pinch to zoom · Esc when done</div>
        <div className={`pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-2xl p-1.5 shadow-xl ${chrome}`}>
          {VIEWS.map(([id, text]) => (
            <button key={id} onClick={() => api.setView(id)} aria-pressed={info.view === id} className={`${btn} ${info.view === id ? lit : idle}`}>
              {text}
            </button>
          ))}
        </div>
        <div className={`pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-2xl p-1.5 shadow-xl ${chrome}`}>
          <button onClick={() => api.setMotion(!info.motion)} aria-pressed={info.motion} title="Swimming, fins, eyes and breathing" className={`${btn} ${info.motion ? lit : idle}`}>
            {info.motion ? "Motion on" : "Motion off"}
          </button>
          <button onClick={() => api.setLamp(!info.lamp)} aria-pressed={info.lamp} title="White light on the fish: no water colour, no murk" className={`${btn} ${info.lamp ? lit : idle}`}>
            Lamp
          </button>
          <button onClick={() => api.strike()} title="A feeding strike" className={`${btn} ${idle}`}>
            Strike
          </button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <button onClick={() => api.dolly(0.76)} aria-label="Closer" className={`${btn} ${idle}`}>
            +
          </button>
          <button onClick={() => api.dolly(1.29)} aria-label="Farther" className={`${btn} ${idle}`}>
            −
          </button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <button onClick={() => api.inspect(null)} className={`${btn} bg-white/12 text-white hover:bg-white/20`}>
            Done
          </button>
        </div>
      </div>
    </>
  );
}
