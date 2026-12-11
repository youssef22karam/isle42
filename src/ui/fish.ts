// Marine life (src/isle/fish/FishLife.js), as the overlay sees it: the fishes project's catalogue, generator,
// pre-baked instant-spawn pack, and the fishes now in the water.
import type { Species } from "../isle/fish/engine/types";
export type FishRow = { uid: number; name: string; sci: string; id: string; lenM: number; frozen: boolean; doing: string; swim: string; away: number };
export type FishInspect = { uid: number; name: string; sci: string; lenM: number; view: string; motion: boolean; lamp: boolean; swim: string };
export type FishState = { version: number; busy: string | null; error: string | null; max: number; count: number; frozen: boolean; inspect: FishInspect | null };
export type SpawnResult = { ok: boolean; baked?: boolean; reason?: string; name?: string; sci?: string; tier?: string; habitat?: string; seed?: number };
export type HabitatInfo = { id: string; name: string; glyph: string; realm: string };
export type BakedEntry = {
  key: string;
  source: "atlas" | "random";
  kind: "fish" | "horse";
  id: string;
  name: string;
  sci: string;
  group: string;
  lenM: number;
  swim: string;
  habitat: string;
  tier: string;
  want: string;
  seed: number;
  bytes: number;
  color?: string;
};
export type BakeSummary = {
  atlasBaked: number;
  atlasTotal: number;
  randomBaked: number;
  randomTarget: number;
  totalBaked: number;
  totalBytes: number;
  preset: "full" | "turbo" | string;
  createdAt: number;
  mountedOnly: boolean;
  ready: boolean;
  complete: boolean;
};
export type FishApi = {
  // every catalogued species, and the habitats the generator knows
  catalogue(): Species[];
  habitats(): HabitatInfo[];
  // pre-baked instant-spawn pack queries
  isBaked(key: string): boolean;
  bakedSummary(): BakeSummary;
  bakedRandoms(): BakedEntry[];
  // "" when fishes can be put here, or why not (the eye has to be under water)
  canSpawn(): string;
  // `count` individuals of a catalogued species in front of the eye, `size` times life size (instant if baked)
  spawn(id: string, o?: { count?: number; size?: number }): SpawnResult;
  // spawn any baked fish directly by key (atlas:* or rand:*)
  spawnBaked(key: string, o?: { count?: number; size?: number }): SpawnResult;
  // a random species (instant from baked 400 when available, or live-generated with forceLive)
  spawnRandom(o?: { habitat?: string; count?: number; size?: number; novelty?: number; want?: string; forceLive?: boolean }): SpawnResult;
  list(): FishRow[];
  state(): FishState;
  // hold a fish where it is (it swims on the spot) or let it go; "all" for every fish
  freeze(uid: number | "all", on: boolean): void;
  remove(uid: number): void;
  clear(): void;
  // bring the free fishes back in front of the eye
  gather(): void;
  // the fish nearest the middle of the view (its uid), or null when there is none
  nearest(): number | null;
  // hold a fish and look at it closely with an orbiting camera (null: back to the diver's eye)
  inspect(uid: number | null): void;
  setView(name: string): void;
  orbitBy(dx: number, dy: number): void;
  dolly(k: number): void;
  setMotion(on: boolean): void;
  setLamp(on: boolean): void;
  strike(): void;
};
export function getFish(): FishApi | null {
  const app = (window as unknown as { __islands?: { fish?: FishApi } }).__islands;
  return app?.fish ?? null;
}
export const fishLength = (m: number) => (m >= 1 ? `${m.toFixed(m >= 10 ? 0 : 1)} m` : `${Math.max(1, Math.round(m * 100))} cm`);
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
// How each swimming mode moves, in a few words (engine/types.ts SwimSpec.mode).
export const SWIM_LABEL: Record<string, string> = {
  carangiform: "tail-driven cruiser",
  subcarangiform: "body-and-tail swimmer",
  thunniform: "stiff-bodied sprinter",
  anguilliform: "eel-like undulator",
  ostraciiform: "rigid body, sculling tail",
  labriform: "rows with its pectorals",
  rajiform: "flies on its wings",
  syngnathiform: "upright fin flutterer",
  selachian: "shark sweep",
  still: "sit-and-wait",
  ornate: "slow display swimmer",
};
