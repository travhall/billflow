// Runs the startup work once and lets any number of callers wait for it. A
// failure isn't remembered, so the next caller tries again.
export function createStartupGate(work: () => Promise<void>): () => Promise<void> {
  let current: Promise<void> | null = null;
  return () => {
    current ??= work().catch((err) => {
      current = null;
      throw err;
    });
    return current;
  };
}
