import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendTestNotification } from "./notifications";

const clientDir = path.resolve(process.cwd(), "client");
const publicFile = (url: string) => path.join(clientDir, "public", url);

/** Width and height from a PNG's IHDR chunk. */
function pngSize(url: string): string {
  const bytes = readFileSync(publicFile(url));
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe("app icons", () => {
  afterEach(() => vi.unstubAllGlobals());

  const html = readFileSync(path.join(clientDir, "index.html"), "utf8");
  const links = [...html.matchAll(/<link\s[^>]*>/g)].map(([tag]) => ({
    tag,
    rel: /rel="([^"]+)"/.exec(tag)?.[1],
    href: /href="([^"]+)"/.exec(tag)?.[1] ?? "",
  }));

  it("ships every icon the page links to", () => {
    const icons = links.filter((l) => ["icon", "apple-touch-icon", "manifest"].includes(l.rel ?? ""));
    expect(icons.map((l) => l.rel)).toContain("manifest");
    for (const { href } of icons) expect(existsSync(publicFile(href)), href).toBe(true);
  });

  it("gives Apple devices a 180px PNG", () => {
    const touch = links.find((l) => l.rel === "apple-touch-icon");
    expect(pngSize(touch!.href)).toBe("180x180");
  });

  it("sends the manifest request with the site login", () => {
    // Browsers omit HTTP Basic Auth on manifest requests unless told otherwise.
    const manifest = links.find((l) => l.rel === "manifest");
    expect(manifest?.tag).toContain('crossorigin="use-credentials"');
  });

  it("lists PNG icons at the sizes they really are", () => {
    const manifest = JSON.parse(readFileSync(publicFile("manifest.webmanifest"), "utf8"));
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(["192x192", "512x512"]);
    for (const icon of manifest.icons) expect(pngSize(icon.src)).toBe(icon.sizes);
  });

  it("shows notifications with an icon that exists", () => {
    const shown: NotificationOptions[] = [];
    class FakeNotification {
      static permission = "granted";
      constructor(_title: string, options: NotificationOptions) {
        shown.push(options);
      }
    }
    vi.stubGlobal("Notification", FakeNotification);
    vi.stubGlobal("window", { Notification: FakeNotification });

    sendTestNotification();

    expect(existsSync(publicFile(shown[0].icon!)), shown[0].icon).toBe(true);
  });
});
