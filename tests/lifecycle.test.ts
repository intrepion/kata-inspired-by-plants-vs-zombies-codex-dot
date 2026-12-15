import { test, expect } from "vitest";
import {
  createGame,
  place,
  collect,
  salvage,
  upgrade,
  startWave,
  step,
  decode,
  encode,
  advance,
} from "../src/game";
test("motes can be collected only once and tier two can be bought once", () => {
  const g = createGame();
  place(g, "wick", 0, 0);
  for (let i = 0; i < 141; i++) step(g, 0.05);
  const id = g.motes[0].id;
  const before = g.light;
  expect(collect(g, id)).toBe(true);
  expect(collect(g, id)).toBe(false);
  expect(g.light).toBe(before + 25);
  const keeper = g.keepers[0];
  expect(upgrade(g, keeper.id)).toBe(true);
  const light = g.light;
  expect(upgrade(g, keeper.id)).toBe(false);
  expect(g.light).toBe(light);
});
test("pause freezes timers and mutations; reload restores exact active harbor paused", () => {
  const g = createGame();
  place(g, "bell", 0, 1);
  startWave(g);
  for (let i = 0; i < 100; i++) step(g, 0.05);
  const restored = decode(encode(g))!;
  expect(restored.enemies).toEqual(g.enemies);
  expect(restored.light).toBe(g.light);
  expect(restored.paused).toBe(true);
  const before = encode(restored);
  step(restored, 0.1);
  expect(place(restored, "wick", 1, 0)).toBe(false);
  expect(encode(restored)).toBe(before);
});
test("empty defense loses, cannot call repeated waves, retry is a fresh chapter", () => {
  const g = createGame(1);
  expect(startWave(g)).toBe(true);
  expect(startWave(g)).toBe(false);
  for (let i = 0; i < 3000; i++) step(g, 0.05);
  expect(g.phase).toBe("lost");
  expect(g.breaches).toBe(3);
  const retry = createGame(g.chapter);
  expect(retry.chapter).toBe(1);
  expect(retry.light).toBe(320);
  expect(retry.breaches).toBe(0);
});
test("invalid snapshots are rejected including hostile shapes and impossible progression", () => {
  expect(decode("{")).toBe(null);
  expect(decode(JSON.stringify({ ...createGame(), chapter: 9 }))).toBe(null);
  expect(decode(JSON.stringify({ ...createGame(), keepers: [null] }))).toBe(
    null,
  );
  expect(decode(JSON.stringify({ ...createGame(), phase: "complete" }))).toBe(
    null,
  );
  const g = createGame();
  place(g, "wick", 0, 0);
  g.keepers.push({ ...g.keepers[0] });
  expect(decode(encode(g))).toBe(null);
});
test("a earned four-keeper formation protects nine waves and earns the ending once", () => {
  let g = createGame();
  for (let chapter = 0; chapter < 3; chapter++) {
    // Resource collection during unbounded preparation, through commands.
    place(g, "wick", 0, 0);
    place(g, "wick", 1, 0);
    for (let i = 0; i < 3200; i++) {
      step(g, 0.05);
      for (const m of [...g.motes]) collect(g, m.id);
    }
    for (let row = 0; row < 5; row++) {
      expect(place(g, "bell", row, 1)).toBe(true);
      expect(place(g, "frost", row, 2)).toBe(true);
      expect(place(g, "anchor", row, 4)).toBe(true);
    }
    for (const k of [...g.keepers]) upgrade(g, k.id);
    for (let wave = 0; wave < 3; wave++) {
      expect(startWave(g)).toBe(true);
      for (let i = 0; i < 5000 && g.phase === "battle"; i++) {
        step(g, 0.05);
        for (const m of [...g.motes]) collect(g, m.id);
      }
      expect(g.phase).toBe(wave === 2 ? "won" : "prep");
      expect(g.breaches).toBe(0);
    }
    g = advance(g);
  }
  expect(g.phase).toBe("complete");
  expect(advance(g).phase).toBe("complete");
  expect(decode(encode(g))?.phase).toBe("complete");
});
test("a forged early victory cannot skip a chapter", () => {
  expect(decode(JSON.stringify({ ...createGame(), phase: "won" }))).toBe(null);
});
test("inherited keeper names cannot corrupt the economy", () => {
  const g = createGame();
  expect(place(g, "toString" as never, 0, 0)).toBe(false);
  expect(g.light).toBe(320);
});
test("long preparation retains a readable save for idle shooters", () => {
  const g = createGame();
  place(g, "bell", 0, 0);
  for (let i = 0; i < 100010; i++) step(g, 0.1);
  expect(decode(encode(g))).not.toBe(null);
});
test("a full pier of upgraded Wicks remains saveable without immediate collection", () => {
  const g = createGame();
  place(g, "wick", 0, 0);
  for (let i = 0; i < 20000; i++) {
    step(g, 0.05);
    for (const m of [...g.motes]) collect(g, m.id);
  }
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 7; col++) {
      if (row || col) place(g, "wick", row, col);
    }
  for (const k of g.keepers) upgrade(g, k.id);
  let maximum = 0;
  for (let i = 0; i < 1200; i++) {
    step(g, 0.05);
    maximum = Math.max(maximum, g.motes.length);
    expect(decode(encode(g))).not.toBe(null);
  }
  expect(maximum).toBeGreaterThan(150);
  expect(decode(encode(g))).not.toBe(null);
});
test("array-shaped save kinds are rejected rather than coerced", () => {
  const g = createGame();
  place(g, "wick", 0, 0);
  const snapshot = JSON.parse(encode(g));
  snapshot.keepers[0].kind = ["wick"];
  expect(decode(JSON.stringify(snapshot))).toBe(null);
});

test("paused or missing salvage and collection commands leave the state intact", () => {
  const g = createGame();
  expect(place(g, "wick", 0, 0)).toBe(true);
  for (let i = 0; i < 141; i++) step(g, 0.05);
  const { id: keeper } = g.keepers[0];
  const { id: mote } = g.motes[0];
  const initial = encode(g);
  expect(salvage(g, -1)).toBe(false);
  expect(encode(g)).toBe(initial);
  g.paused = true;
  const paused = encode(g);
  expect(salvage(g, keeper)).toBe(false);
  expect(collect(g, mote)).toBe(false);
  expect(encode(g)).toBe(paused);
});

test("a blocking keeper stops a spirit until its health runs out", () => {
  const g = createGame();
  expect(place(g, "anchor", 1, 4)).toBe(true);
  startWave(g);
  const k = g.keepers[0];
  const e = { id: g.nextId++, kind: "drifter" as const, row: 1, x: 4.2, hp: 1, slow: 0 };
  g.enemies = [e];
  k.hp = 1;
  step(g, 0.05);
  expect(e.x).toBe(4.2);
  expect(k.hp).toBeLessThan(1);
  for (let i = 0; i < 30 && g.keepers.length; i++) step(g, 0.05);
  expect(g.keepers).toEqual([]);
  step(g, 0.05);
  expect(e.x).toBeLessThan(4.2);
});

test("out-of-range rows, timers and inconsistent defeat do not restore", () => {
  const g = createGame();
  place(g, "wick", 0, 0);
  startWave(g);
  g.enemies = [{ id: g.nextId++, kind: "drifter", row: 2, x: 4, hp: 1, slow: 0 }];
  g.motes = [{ id: g.nextId++, value: 25, row: 2, col: 2, life: 2 }];
  expect(decode(encode(g))).not.toBeNull();
  for (const mutate of [
    (x: typeof g) => { x.keepers[0].row = 5; },
    (x: typeof g) => { x.enemies[0].slow = -1; },
    (x: typeof g) => { x.motes[0].life = -1; },
    (x: typeof g) => { x.schedule[0].at = -1; },
    (x: typeof g) => { x.phase = "lost"; x.breaches = 2; },
  ]) {
    const invalid = structuredClone(g);
    mutate(invalid);
    expect(decode(encode(invalid))).toBeNull();
  }
});

test("a saved procession must be ordered by arrival time", () => {
  const g = createGame();
  startWave(g);
  expect(g.schedule[0].at).toBeLessThan(g.schedule[1].at);
  [g.schedule[0], g.schedule[1]] = [g.schedule[1], g.schedule[0]];
  expect(decode(encode(g))).toBeNull();
});
