import { afterEach, expect, test, vi } from "vitest";
import { JSDOM } from "jsdom";
import { createGame, encode, place, startWave, step } from "../src/game";

const saveKey = "lanterns-low-tide-v1";
let dom;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom?.window.close();
});

async function openHarbor({ saved, storageDenied = false } = {}) {
  vi.resetModules();
  dom = new JSDOM('<div id="app"></div>', { url: "http://127.0.0.1/" });
  const { window } = dom;
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const storage = window.localStorage;
  if (saved) storage.setItem(saveKey, saved);
  if (storageDenied) {
    const blocked = () => {
      throw new window.DOMException("Storage blocked", "SecurityError");
    };
    vi.spyOn(window.Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(blocked);
  }
  let frame,
    now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const audio = { resume: vi.fn(), start: vi.fn(), stop: vi.fn(), frequency: vi.fn() };
  const level = () => ({
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  class Audio {
    currentTime = 0;
    resume = audio.resume;
    createOscillator() {
      return {
        frequency: { ...level(), setValueAtTime: audio.frequency },
        connect() {},
        start: audio.start,
        stop: audio.stop,
      };
    }
    createGain() {
      return { gain: level(), connect() {} };
    }
  }
  for (const [key, value] of Object.entries({
    window,
    document,
    localStorage: storage,
    HTMLButtonElement: window.HTMLButtonElement,
    AudioContext: Audio,
    requestAnimationFrame(callback) {
      frame = callback;
    },
  }))
    vi.stubGlobal(key, value);
  await import("../src/main");
  const get = (s) => document.querySelector(s);
  const click = (s) => get(s).click();
  const text = (s) => get(s).textContent;
  return {
    get,
    click,
    text,
    audio,
    state: () => JSON.parse(storage.getItem(saveKey)),
    key(code, key = code, target = window, repeat = false) {
      target.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          code,
          key,
          bubbles: true,
          cancelable: true,
          repeat,
        }),
      );
    },
    ticks(n, milliseconds = 125) {
      for (let i = 0; i < n; i++) frame((now += milliseconds));
    },
    hide(hidden = true) {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new window.Event("visibilitychange"));
    },
    leave() {
      window.dispatchEvent(new window.Event("pagehide"));
    },
  };
}

const tile = (row, col) => `.tile[data-row="${row}"][data-col="${col}"]`;

test("field guide, keyboard selection, keeper upgrades, salvage, and generated light", async () => {
  const h = await openHarbor();
  expect(h.get("#guide").open).toBe(true);
  h.key("Digit2", "2");
  expect(h.get(".selected")).toBeNull();
  h.click("#close-help");
  h.click(tile(0, 0));
  expect(h.text("#notice")).toMatch(/choose a keeper first/i);
  h.key("Digit1", "1", undefined, true);
  expect(h.get(".selected")).toBeNull();
  h.key("Digit1", "1");
  expect(h.get(".selected").dataset.kind).toBe("wick");
  h.click('[data-kind="wick"]');
  expect(h.get(".selected")).toBeNull();
  h.click('[data-kind="wick"]');
  h.key("Escape");
  expect(h.get(".selected")).toBeNull();
  h.click('[data-kind="wick"]');
  h.click("#cancel");
  expect(h.get(".selected")).toBeNull();
  h.click('[data-kind="wick"]');
  h.click(tile(0, 0));
  expect(h.state().keepers).toMatchObject([{ kind: "wick", tier: 1 }]);
  h.click(tile(0, 0));
  h.click('[data-action="upgrade"]');
  expect(h.text("#keeper-health")).toMatch(/fully improved/);
  expect(h.get('[data-action="upgrade"]').disabled).toBe(true);
  h.click("#speed");
  expect(h.text("#speed")).toBe("2× tide");
  h.click("#speed");
  expect(h.text("#speed")).toBe("4× tide");
  h.ticks(18);
  expect(h.get(".mote")).not.toBeNull();
  const before = h.state().light;
  const value = Number(h.get(".mote small").textContent);
  h.click(".mote");
  expect(h.state().light).toBe(before + value);
  h.click("#speed");
  expect(h.text("#speed")).toBe("1× tide");
  h.click('[data-action="salvage"]');
  expect(h.state().keepers).toEqual([]);
  expect(h.get(".occupied")).toBeNull();
});

test("guide, visibility, keyboard and reset preserve the intended pause state", async () => {
  const h = await openHarbor({ saved: encode(createGame()) });
  expect(h.text("#notice")).toMatch(/harbor restored/i);
  h.click("#resume");
  h.key("Space", " ", h.get("#help"));
  expect(h.state().paused).toBe(false);
  h.key("Space", " ");
  expect(h.state().paused).toBe(true);
  h.click('[data-kind="bell"]');
  h.ticks(1);
  expect(h.text("#notice")).toMatch(/resume an active harbor/i);
  h.key("Space", " ");
  h.click("#help");
  expect(h.get("#guide").open).toBe(true);
  expect(h.state().paused).toBe(true);
  h.click("#close-help");
  h.click("#resume");
  h.click("#start");
  expect(h.state().phase).toBe("battle");
  h.hide();
  expect(h.state().paused).toBe(true);
  h.leave();
  expect(h.state().phase).toBe("battle");
  h.click("#reset");
  h.click("#keep-voyage");
  expect(h.state().phase).toBe("battle");
  h.click("#reset");
  h.click("#confirm-reset");
  expect(h.state()).toMatchObject({ phase: "prep", paused: false });
});

test("damaged and temporarily inaccessible saves keep the board playable", async () => {
  const h = await openHarbor({ saved: "{incomplete" });
  expect(h.text("#notice")).toMatch(/unreadable save/i);
  expect(h.state().phase).toBe("prep");
  vi.spyOn(dom.window.Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage full");
  });
  h.click('[data-kind="wick"]');
  h.click(tile(0, 0));
  expect(h.get(".occupied")).not.toBeNull();
  expect(h.text("#save-status")).toMatch(/save unavailable/i);
  h.ticks(67);
  h.ticks(2);
  expect(h.text("#notice")).toMatch(/keep every lane protected/i);
});

test("an inaccessible store at startup does not prevent using the field guide", async () => {
  const h = await openHarbor({ storageDenied: true });
  expect(h.get("#guide").open).toBe(true);
  expect(h.text("#save-status")).toMatch(/save unavailable/i);
  h.click("#close-help");
  expect(h.get(".tile")).not.toBeNull();
});

test("sound starts through the user command and subsequent audio respects the mute toggle", async () => {
  const h = await openHarbor({ saved: encode(createGame()) });
  h.click("#sound");
  expect(h.text("#sound")).toBe("Sound on");
  expect(h.audio.start).toHaveBeenCalledTimes(1);
  h.click("#resume");
  h.click("#start");
  expect(h.audio.start).toHaveBeenCalledTimes(2);
  h.click("#sound");
  expect(h.text("#sound")).toBe("Sound off");
  h.click("#reset");
  h.click("#confirm-reset");
  h.click("#start");
  expect(h.audio.start).toHaveBeenCalledTimes(2);
  expect(h.audio.stop).toHaveBeenCalledTimes(2);
});

test.each([0, 2])(
  "a protected harbor at chapter %i advances from its restored ending",
  async (chapter) => {
    const g = { ...createGame(chapter), phase: "won", wave: 2 };
    const h = await openHarbor({ saved: encode(g) });
    expect(h.text("#notice")).toMatch(/completed voyage is restored/i);
    expect(h.text("#phase")).toBe("Chapter protected");
    h.click("#next");
    if (chapter < 2) {
      expect(h.state()).toMatchObject({ phase: "prep", chapter: 1 });
    } else {
      expect(h.state().phase).toBe("complete");
      expect(h.text("#overlay")).toMatch(/voyage complete/i);
      h.click("#replay");
      expect(h.state()).toMatchObject({ phase: "prep", chapter: 0 });
    }
  },
);

test("battle redraw shows live spirits and defeat offers a fresh retry", async () => {
  const g = createGame();
  place(g, "frost", 0, 0);
  startWave(g);
  for (let i = 0; i < 60; i++) step(g, 0.05);
  const h = await openHarbor({ saved: encode(g) });
  h.click("#resume");
  h.click("#speed");
  h.click("#speed");
  h.ticks(20);
  expect(h.get(".spirit")).not.toBeNull();
  h.ticks(600);
  expect(h.text("#phase")).toBe("Harbor breached");
  h.click("#retry");
  expect(h.state()).toMatchObject({ phase: "prep", breaches: 0 });
});


test("blocked and unaffordable field actions preserve light and show a reason", async () => {
  const g = createGame();
  place(g, "wick", 0, 0);
  g.light = 0;
  g.motes.push({ id: g.nextId++, row: 0, col: 2, value: 25, life: 5 });
  const h = await openHarbor({ saved: encode(g) });
  // Decorative containers can receive clicks without selecting or spending.
  for (const id of ["#cards", "#tiles", "#inspector", "#overlay", "#motes"]) h.click(id);
  h.click(".mote");
  expect(h.state().light).toBe(0);
  h.click("#resume");
  h.click('[data-kind="bell"]');
  h.click(tile(0, 1));
  expect(h.text("#notice")).toMatch(/not enough light/i);
  h.click(tile(0, 0));
  expect(h.get('[data-action="upgrade"]').disabled).toBe(true);
  // Exercise the controller guard even when a stale event reaches a disabled control.
  h.get('[data-action="upgrade"]').dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  expect(h.text("#notice")).toMatch(/cannot update/i);
  expect(h.state().keepers[0].tier).toBe(1);
  h.click("#pause");
  expect(h.get('[data-action="salvage"]').disabled).toBe(true);
  expect(h.state().light).toBe(0);
  h.click("#resume");
  h.hide(false);
  h.ticks(2, 30);
  expect(h.state().paused).toBe(false);
  h.click("#start");
  const battle = h.state();
  h.get("#start").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  expect(h.state()).toEqual(battle);
});

test("named spirit artwork, bell trails and default audio read back correctly", async () => {
  const g = createGame(2);
  place(g, "bell", 0, 0);
  startWave(g);
  g.wave = 2;
  g.keepers[0].timer = 1.1;
  for (const [row, kind] of ["shell", "runner", "admiral"].entries())
    g.enemies.push({ id: g.nextId++, row, kind, x: 3, hp: 40, slow: 0 });
  const h = await openHarbor({ saved: encode(g) });
  expect(h.text("#wave")).toBe("Procession 3 / 3");
  expect(h.get('.spirit.shell path[fill="#697c80"]')).not.toBeNull();
  expect(h.get('.spirit.runner path[fill="#807397"]')).not.toBeNull();
  expect(h.get('.spirit.admiral path[fill="#f5cc88"]')).not.toBeNull();
  h.click("#sound");
  const { tone } = await import("../src/audio");
  tone();
  expect(h.audio.frequency).toHaveBeenLastCalledWith(660, 0);
  h.click("#resume");
  h.ticks(1);
  expect(h.get(".shot:not(.ice)")).not.toBeNull();
  h.hide(true);
  expect(h.state().paused).toBe(true);
});

test("visiting the guide after defeat does not re-open an active tide", async () => {
  const g = { ...createGame(), phase: "lost", breaches: 3 };
  const h = await openHarbor({ saved: encode(g) });
  h.click("#help");
  expect(h.get("#guide").open).toBe(true);
  h.click("#close-help");
  h.get("#pause").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  h.hide();
  expect(h.state()).toMatchObject({ phase: "lost", paused: false });
});

test("final harbor preparation announces the Admiral in the forecast", async () => {
  const g = { ...createGame(2), wave: 2 };
  const h = await openHarbor({ saved: encode(g) });
  expect(h.text("#forecast")).toMatch(/ARMOR.*ADMIRAL/i);
});
