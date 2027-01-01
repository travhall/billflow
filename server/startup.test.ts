import { describe, expect, it, vi } from "vitest";
import { createStartupGate } from "./startup";

describe("createStartupGate", () => {
  it("runs the startup work once however many requests wait on it", async () => {
    const work = vi.fn(async () => {});
    const ready = createStartupGate(work);
    await Promise.all([ready(), ready()]);
    await ready();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("holds callers until the work finishes", async () => {
    let finish!: () => void;
    const ready = createStartupGate(() => new Promise<void>((resolve) => { finish = resolve; }));
    let passed = false;
    const waiting = ready().then(() => { passed = true; });
    await Promise.resolve();
    expect(passed).toBe(false);
    finish();
    await waiting;
    expect(passed).toBe(true);
  });

  it("tries again on the next call after a failure", async () => {
    const work = vi.fn(async () => {}).mockRejectedValueOnce(new Error("database asleep"));
    const ready = createStartupGate(work);
    await expect(ready()).rejects.toThrow("database asleep");
    await expect(ready()).resolves.toBeUndefined();
    expect(work).toHaveBeenCalledTimes(2);
  });
});
