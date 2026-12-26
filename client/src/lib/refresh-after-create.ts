import type { QueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";

/** A new bill arrives with its first payment already queued, so both lists are stale. */
export function refreshAfterCreate(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: [api.bills.list.path] }),
    client.invalidateQueries({ queryKey: [api.payments.list.path] }),
  ]);
}
