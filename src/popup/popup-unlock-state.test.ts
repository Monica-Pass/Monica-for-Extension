import { describe, expect, it, vi } from "vitest";
import { createPopupUnlockController } from "./popup-unlock-state";

function harness() {
  let initializeRevision = 0;
  let unlocking = false;
  let helloUnlocking = false;
  let lifecycle: "locked" | "unlocked" = "locked";
  let password = "secret";
  let status = "";
  const handleError = vi.fn();
  const clearHelloPoll = vi.fn();
  const controller = createPopupUnlockController({
    getInitializeRevision: () => initializeRevision,
    isBusy: () => unlocking || helloUnlocking,
    setUnlocking: value => { unlocking = value; },
    setHelloUnlocking: value => { helloUnlocking = value; },
    clearHelloPoll,
    clearStatus: () => { status = ""; },
    clearPassword: () => { password = ""; },
    clearHelp: () => undefined,
    reinitialize: async () => {
      initializeRevision += 1;
      controller.resetBusy();
      lifecycle = "unlocked";
    },
    handleError
  });
  const sessionChanged = (next: "locked" | "unlocked") => {
    initializeRevision += 1;
    controller.resetBusy();
    lifecycle = next;
  };
  return {
    controller,
    sessionChanged,
    handleError,
    clearHelloPoll,
    state: () => ({ initializeRevision, unlocking, helloUnlocking, lifecycle, password, status }),
    setStatus: (value: string) => { status = value; }
  };
}

describe("popup unlock busy-state lifecycle", () => {
  it.each(["password", "hello"] as const)("clears %s busy state when initialize runs before session change, allowing relock resubmit", async kind => {
    const h = harness();
    const first = h.controller.runUnlock(kind, async () => undefined);
    await expect(first).resolves.toBe(true);
    expect(h.state()).toMatchObject({ lifecycle: "unlocked", unlocking: false, helloUnlocking: false, password: "" });

    h.sessionChanged("locked");
    expect(h.state()).toMatchObject({ lifecycle: "locked", unlocking: false, helloUnlocking: false });
    await expect(h.controller.runUnlock(kind, async () => undefined)).resolves.toBe(true);
    expect(h.state()).toMatchObject({ lifecycle: "unlocked", unlocking: false, helloUnlocking: false });
  });

  it.each(["password", "hello"] as const)("clears %s busy state when session change arrives before the unlock promise resolves", async kind => {
    const h = harness();
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const first = h.controller.runUnlock(kind, () => waiting);
    h.sessionChanged("unlocked");
    release();
    await expect(first).resolves.toBe(false);
    expect(h.state()).toMatchObject({ lifecycle: "unlocked", unlocking: false, helloUnlocking: false });

    h.sessionChanged("locked");
    expect(h.state()).toMatchObject({ lifecycle: "locked", unlocking: false, helloUnlocking: false });
    await expect(h.controller.runUnlock(kind, async () => undefined)).resolves.toBe(true);
    expect(h.state()).toMatchObject({ lifecycle: "unlocked", unlocking: false, helloUnlocking: false });
  });

  it("prevents a superseded unlock completion from clearing a newer unlock request's busy flag", async () => {
    const h = harness();
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    const first = h.controller.runUnlock("password", () => new Promise<void>(resolve => { releaseFirst = resolve; }));
    h.sessionChanged("locked");
    const second = h.controller.runUnlock("password", () => new Promise<void>(resolve => { releaseSecond = resolve; }));
    expect(h.state().unlocking).toBe(true);

    releaseFirst();
    await expect(first).resolves.toBe(false);
    expect(h.state().unlocking).toBe(true);

    releaseSecond();
    await expect(second).resolves.toBe(true);
    expect(h.state()).toMatchObject({ lifecycle: "unlocked", unlocking: false, helloUnlocking: false });
  });
});
