import { House, Receipt } from "@phosphor-icons/react";
import { describe, expect, it } from "vitest";
import { getCategoryIcon } from "./category-icons";

describe("getCategoryIcon", () => {
  it("maps a known category and falls back for anything else", () => {
    expect(getCategoryIcon("Housing")).toBe(House);
    expect(getCategoryIcon("Something I typed")).toBe(Receipt);
    expect(getCategoryIcon("")).toBe(Receipt);
  });

  it("does not treat object prototype keys as categories", () => {
    expect(getCategoryIcon("constructor")).toBe(Receipt);
  });
});
