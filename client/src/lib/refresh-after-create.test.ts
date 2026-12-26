import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { api } from "@shared/routes";
import { refreshAfterCreate } from "./refresh-after-create";

describe("refreshAfterCreate", () => {
  // The server queues a new bill's first payment, so a stale payment list
  // offers to create a second one.
  it.each([
    ["bills", api.bills.list.path],
    ["payments", api.payments.list.path],
  ])("refetches %s", async (_name, path) => {
    const client = new QueryClient();
    client.setQueryData([path], []);

    await refreshAfterCreate(client);

    expect(client.getQueryState([path])?.isInvalidated).toBe(true);
  });
});
