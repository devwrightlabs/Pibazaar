// Regression coverage for homepage maps, product cards, and support validation.
// MAP_TEST_BASE_URL=http://127.0.0.1:PORT node --test deploy/cloudflare/_homepageMapQa.browser.test.mjs
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { startBrowserTestServer } from "./_browserTestServer.mjs";

const require = createRequire(import.meta.url);
// MAP_TEST_BASE_URL is optional: without it the test serves the local build itself.
let BASE = process.env.MAP_TEST_BASE_URL;
let localServer = null;
const OUT = process.env.MAP_TEST_OUT;
const { chromium } = require(
  process.env.PLAYWRIGHT_CORE_PATH || "playwright-core",
);
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
];
const listing = {
  id: "77777777-7777-4777-8777-000000000001",
  sellerId: "55555555-5555-4555-8555-555555555555",
  title: "Handmade island lamp",
  description: "Listing with a map location",
  priceInPi: 12,
  category: "Home",
  condition: "good",
  productType: "physical",
  status: "active",
  images: [],
  locationLat: 25.0343,
  locationLng: -77.3963,
  city: "Nassau",
  country: "Bahamas",
  createdAt: "2026-12-01T00:00:00Z",
};
const listings = [
  listing,
  {
    ...listing,
    id: "77777777-7777-4777-8777-000000000002",
    title: "Woven market basket",
    priceInPi: 8,
  },
];

let browser;
before(async () => {
  if (!BASE) {
    localServer = await startBrowserTestServer();
    BASE = localServer.base;
  }
  if (BASE)
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
      args: ["--no-sandbox"],
    });
});
after(async () => {
  if (browser) await browser.close();
  if (localServer) await localServer.close();
});

async function size(locator, label) {
  await locator.waitFor({ state: "visible" });
  await locator.evaluate((e) =>
    e.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await locator.page().waitForTimeout(150);
  const b = await locator.boundingBox();
  assert.ok(
    b && b.width >= 43.9 && b.height >= 43.9,
    label + " must be at least 44x44: " + JSON.stringify(b),
  );
  const hit = await locator.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [
      [3, r.height / 2],
      [r.width - 3, r.height / 2],
      [r.width / 2, 3],
      [r.width / 2, r.height - 3],
      [r.width / 2, r.height / 2],
    ].filter(([x, y]) => {
      const target = document.elementFromPoint(r.x + x, r.y + y);
      return target && (target === e || e.contains(target));
    }).length;
  });
  assert.equal(
    hit,
    5,
    label + " hit area is obstructed: " + hit + "/5 points receive taps",
  );
  return b;
}
async function poll(fn, label, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out: " + label);
}
async function shot(page, name) {
  if (!OUT) return;
  fs.mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(350);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
    name + ": horizontal overflow",
  );
  assert.doesNotMatch(await page.locator("body").innerText(), /\$|\bUSD\b|π/);
  await page.screenshot({ path: OUT + "/" + name + ".png" });
}

for (const viewport of VIEWPORTS) {
  const vp = viewport.width + "x" + viewport.height;
  function scenario(name, fn, { signedIn = true } = {}) {
    return test(
      vp + ": " + name,
      {},
      async () => {
        const ctx = await browser.newContext({
          viewport,
          isMobile: true,
          hasTouch: true,
          reducedMotion: "reduce",
          serviceWorkers: "block",
        });
        ctx.setDefaultTimeout(15000);
        const state = {
          favorites: [],
          toggles: [],
          blockedWrites: [],
          tiles: [],
          violations: [],
        };
        try {
          await ctx.addInitScript((signedIn) => {
            if (signedIn)
              localStorage.setItem("pibazaar-token", "browser-test-token");
            Object.defineProperty(navigator, "geolocation", {
              configurable: true,
              value: {
                getCurrentPosition: (_ok, fail) =>
                  setTimeout(() => fail({ code: 1, message: "denied" }), 0),
                watchPosition: () => 0,
                clearWatch() {},
              },
            });
            window.__csp = [];
            document.addEventListener("securitypolicyviolation", (e) =>
              window.__csp.push(e.effectiveDirective + " " + e.blockedURI),
            );
          }, signedIn);
          await ctx.route("**/*", async (rt) => {
            const q = rt.request();
            const u = new URL(q.url());
            if (!["GET", "HEAD", "OPTIONS"].includes(q.method())) {
              if (
                u.origin === new URL(BASE).origin &&
                u.pathname === "/api/favorites/" + listing.id &&
                q.method() === "POST"
              ) {
                state.toggles.push(u.pathname);
                const favorited = state.favorites.length === 0;
                state.favorites = favorited
                  ? [
                      {
                        id: "favorite-1",
                        listingId: listing.id,
                        createdAt: listing.createdAt,
                        listing,
                      },
                    ]
                  : [];
                return rt.fulfill({ json: { favorited } });
              }
              state.blockedWrites.push(q.method() + " " + u.pathname);
              return rt.abort();
            }
            if (
              /tile\.openstreetmap\.org$|basemaps\.cartocdn\.com$/.test(
                u.hostname,
              )
            ) {
              state.tiles.push({ url: q.url(), type: q.resourceType() });
              if (
                process.env.MAP_TEST_LIVE_TILES === "1" &&
                u.hostname.endsWith(".tile.openstreetmap.org")
              )
                return rt.continue();
              return rt.abort();
            }
            if (u.origin !== new URL(BASE).origin) return rt.abort();
            if (signedIn && u.pathname === "/api/auth/me") {
              return rt.fulfill({
                json: {
                  user: {
                    id: "44444444-4444-4444-8444-444444444444",
                    piUid: "browser-test",
                    username: "browser_test",
                    walletAddress: null,
                  },
                },
              });
            }
            if (u.pathname === "/api/listings")
              return rt.fulfill({
                json: {
                  listings,
                  total: listings.length,
                  limit: 100,
                  offset: 0,
                },
              });
            if (u.pathname === "/api/favorites")
              return rt.fulfill({ json: { favorites: state.favorites } });
            return rt.continue();
          });
          const page = await ctx.newPage();
          const errors = [];
          page.on("pageerror", (e) => errors.push(e.message));
          await fn(page, state);
          assert.deepEqual(errors, [], "no uncaught page errors");
          const violations = await page.evaluate(() => window.__csp || []);
          assert.deepEqual(
            violations.filter((v) => v.includes("openstreetmap")),
            [],
            "OpenStreetMap tiles are allowed by CSP",
          );
        } finally {
          await ctx.close();
        }
      },
    );
  }

  async function checkMap(page, scope, state, label) {
    await scope.locator(".leaflet-tile").first().waitFor({ state: "attached" });
    const urls = await scope
      .locator(".leaflet-tile")
      .evaluateAll((els) => els.map((e) => e.src).filter(Boolean));
    assert.ok(urls.length > 0);
    assert.ok(
      await scope
        .locator(".leaflet-tile")
        .evaluateAll((els) => els.every((e) => e.tagName === "IMG")),
    );
    for (const url of urls)
      assert.match(
        new URL(url).hostname,
        /^tile\.openstreetmap\.org$/,
        label,
      );
    const attribution = scope.locator(".leaflet-control-attribution");
    await attribution.waitFor({ state: "visible" });
    assert.match(await attribution.innerText(), /©\s*OpenStreetMap\s*contributors/);
    assert.doesNotMatch(await attribution.innerText(), /CARTO/);
    assert.equal(
      await attribution.evaluate((e) => {
        const s = getComputedStyle(e);
        return (
          s.display !== "none" &&
          s.visibility !== "hidden" &&
          Number(s.opacity) > 0
        );
      }),
      true,
    );
    assert.equal(
      state.tiles.some((t) => t.url.includes("cartocdn")),
      false,
    );
    assert.ok(
      state.tiles.every((t) => ["image", "other"].includes(t.type)),
      "tiles are not loaded through fetch or XHR",
    );
    const layers = scope.locator(".leaflet-control-layers-toggle");
    await size(layers, label + " Layers");
  }

  scenario(
    "homepage and location modal use OpenStreetMap tiles",
    async (page, state) => {
      const response = await page.goto(BASE + "/");
      const csp = response.headers()["content-security-policy"];
      assert.ok(csp, "page serves a content security policy");
      assert.match(csp, /img-src[^;]*https:/);

      await page.getByRole("button", { name: "Choose a location" }).tap();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await checkMap(page, dialog, state, "location modal");
      await shot(page, "location-modal-" + vp);

      await dialog.locator(".leaflet-control-layers-toggle").tap();
      await dialog.locator(".leaflet-control-layers-expanded").waitFor();
      for (const label of ["Night View", "Street View"]) {
        await dialog.getByRole("radio", { name: label }).check();
        await poll(
          async () => dialog.getByRole("radio", { name: label }).isChecked(),
          label + " selected",
        );
        await dialog
          .locator(".leaflet-tile")
          .first()
          .waitFor({ state: "attached" });
        assert.match(
          await dialog.locator(".leaflet-control-attribution").innerText(),
          /©\s*OpenStreetMap\s*contributors/,
        );
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });

      await page.getByRole("tab", { name: "Map", exact: true }).tap();
      await page.locator(".bn-map-shell").waitFor();
      await checkMap(page, page, state, "homepage");
      await page
        .locator(".bn-map-shell")
        .evaluate((e) =>
          e.scrollIntoView({ block: "end", behavior: "instant" }),
        );
      if (process.env.MAP_TEST_LIVE_TILES === "1") {
        await poll(
          async () => (await page.locator(".leaflet-tile-loaded").count()) > 0,
          "live tiles",
          10000,
        ).catch(() => {});
      }
      await shot(page, "home-map-" + vp);

      await page.goto(BASE + "/map");
      await page
        .locator(".leaflet-tile")
        .first()
        .waitFor({ state: "attached" });
      const homeAttribution = await page
        .locator(".leaflet-control-attribution")
        .innerText();
      assert.match(homeAttribution, /©\s*OpenStreetMap\s*contributors/);
      const reference = await page
        .locator(".leaflet-tile")
        .first()
        .getAttribute("src");
      assert.match(
        new URL(reference).hostname,
        /^tile\.openstreetmap\.org$/,
      );
    },
  );

  scenario(
    "homepage map controls have 44px tap targets and open the map",
    async (page) => {
      await page.goto(BASE + "/");
      const grid = page.getByRole("tab", { name: "Grid", exact: true });
      const map = page.getByRole("tab", { name: "Map", exact: true });
      await size(grid, "Grid tab");
      await size(map, "Map tab");
      await shot(page, "home-tabs-" + vp);
      await map.tap();
      assert.equal(await map.getAttribute("aria-selected"), "true");
      await size(grid, "Grid tab in map view");
      await size(map, "Map tab in map view");
      const full = page.getByRole("button", {
        name: "Full Screen",
        exact: true,
      });
      const expand = page.getByRole("button", { name: "Expand", exact: true });
      await size(full, "Full Screen");
      await size(expand, "Expand");
      await shot(page, "home-map-controls-" + vp);
      for (const [name, href] of [
        ["Seller hub →", "/analytics"],
        ["Post item (60s)", "/create"],
        ["Price-drop alerts", "/saved-searches"],
      ]) {
        const link = page
          .locator('a[href="' + href + '"]')
          .filter({ hasText: name });
        assert.equal(await link.count(), 1, name);
        await size(link, name);
      }
      await page
        .getByRole("link", { name: "Seller hub →", exact: true })
        .evaluate((e) =>
          e.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      await shot(page, "home-remaining-links-" + vp);

      const slider = page.locator("#map-radius");
      const sliderBox = await size(slider, "Radius slider");
      // Chromium reports the whole input for getComputedStyle() on slider thumbs,
      // so read the applied stylesheet rule instead.
      const thumb = await slider.evaluate(() => {
        const rules = [];
        const collect = (list) => {
          for (const rule of list) {
            if (
              rule.selectorText &&
              rule.selectorText.startsWith(".bn-home-radius")
            )
              rules.push(rule);
            if (rule.cssRules) collect(rule.cssRules);
          }
        };
        for (const sheet of document.styleSheets) {
          if (sheet.href && new URL(sheet.href).origin !== location.origin)
            continue;
          collect(sheet.cssRules);
        }
        const thumbs = ["::-webkit-slider-thumb"].map((pseudo) => {
          const matching = rules.filter((r) =>
            r.selectorText.includes(".bn-home-radius" + pseudo),
          );
          const style = matching.find(
            (r) => r.style.width && r.style.height,
          )?.style;
          return {
            width: parseFloat(style?.width || "0"),
            height: parseFloat(style?.height || "0"),
          };
        });
        return {
          width: Math.min(...thumbs.map((t) => t.width)),
          height: Math.min(...thumbs.map((t) => t.height)),
        };
      });
      assert.ok(
        thumb.width >= 44 && thumb.height >= 44,
        "radius thumb must be at least 44x44: " + JSON.stringify(thumb),
      );
      await shot(page, "home-remaining-radius-" + vp);

      if (OUT) {
        const measured = await page.evaluate((thumb) => {
          const dims = (e) => {
            const r = e.getBoundingClientRect();
            return { width: +r.width.toFixed(1), height: +r.height.toFixed(1) };
          };
          const link = (href, name) =>
            [...document.querySelectorAll('a[href="' + href + '"]')].find((e) =>
              e.textContent.includes(name),
            );
          const input = document.querySelector("#map-radius");
          return {
            "Seller hub": dims(link("/analytics", "Seller hub")),
            "Post item": dims(link("/create", "Post item (60s)")),
            "Price-drop alerts": dims(
              link("/saved-searches", "Price-drop alerts"),
            ),
            "Radius slider": dims(input),
            "Radius thumb": thumb,
          };
        }, thumb);
        fs.writeFileSync(
          OUT + "/remaining-sizes-" + vp + ".json",
          JSON.stringify(measured, null, 2),
        );
      }

      // Grab the enlarged thumb above its visible center and drag it.
      const initial = Number(await slider.inputValue());
      const startX =
        sliderBox.x + 22 + ((initial - 5) / 195) * (sliderBox.width - 44);
      await page.mouse.move(startX, sliderBox.y + 5);
      await page.mouse.down();
      await page.mouse.move(startX + 60, sliderBox.y + 5, { steps: 6 });
      await page.mouse.up();
      await poll(
        async () => Number(await slider.inputValue()) > initial,
        "dragging above the visible thumb changes radius",
      );

      await page.touchscreen.tap(
        sliderBox.x + sliderBox.width * 0.85,
        sliderBox.y + 4,
      );
      await poll(
        async () => Number(await slider.inputValue()) > 130,
        "tap near top of slider increases radius",
      );
      const high = Number(await slider.inputValue());
      await poll(
        async () =>
          (await page.locator('label[for="map-radius"]').innerText()) ===
          "Radius: " + high + " km",
        "radius label follows slider",
      );
      const lower = await size(slider, "Radius slider");
      await page.touchscreen.tap(
        lower.x + lower.width * 0.15,
        lower.y + lower.height - 4,
      );
      await poll(
        async () => Number(await slider.inputValue()) < 65,
        "tap near bottom of slider decreases radius",
      );
      const low = Number(await slider.inputValue());
      await slider.focus();
      await page.keyboard.press("ArrowRight");
      await poll(
        async () => Number(await slider.inputValue()) === low + 1,
        "arrow key changes radius",
      );

      const small = await page.evaluate(() => {
        const selector =
          'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"]';
        return [...document.querySelectorAll(selector)].flatMap((e) => {
          const rect = e.getBoundingClientRect();
          if (
            rect.width <= 1 ||
            rect.height <= 1 ||
            !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
            return [];
          const target =
            e instanceof HTMLInputElement &&
            ["checkbox", "radio"].includes(e.type)
              ? e.closest("label") || e
              : e;
          const r = target.getBoundingClientRect();
          const inline =
            e.tagName === "A" &&
            getComputedStyle(e).display === "inline" &&
            e.closest("p,li,span,dd,td");
          return !inline && (r.width < 43.9 || r.height < 43.9)
            ? [
                {
                  name: (
                    e.getAttribute("aria-label") ||
                    e.textContent ||
                    e.id ||
                    e.tagName
                  )
                    .trim()
                    .replace(/\s+/g, " "),
                  width: r.width,
                  height: r.height,
                },
              ]
            : [];
        });
      });
      assert.deepEqual(
        small,
        [],
        "homepage map view has no undersized controls",
      );

      await size(page.locator(".leaflet-control-layers-toggle"), "Layers");
      for (const control of [full, expand]) {
        await control.tap();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
      await grid.tap();
      assert.equal(await grid.getAttribute("aria-selected"), "true");
      await page.locator("article.pb-card").first().waitFor();
    },
  );

  scenario(
    "Save is separate from the listing and both controls work in every card layout",
    async (page, state) => {
      await page.goto(BASE + "/");
      for (const layout of ["Grid", "List", "Swipe"]) {
        await page.goto(BASE + "/");
        await page.locator(".pb-card").first().waitFor();
        if (layout !== "Grid")
          await page
            .getByRole("button", { name: layout + " view", exact: true })
            .tap();
        const card = page
          .locator(".pb-card")
          .filter({ hasText: listing.title })
          .first();
        await card.waitFor();
        const save = card.getByRole("button", {
          name: "Save listing",
          exact: true,
        });
        await save.waitFor();
        const stateInfo = await card.evaluate((c) => {
          const b = c.querySelector('button[aria-label="Save listing"]');
          const image = c.querySelector(":scope > button");
          const r = b.getBoundingClientRect(),
            i = image.getBoundingClientRect();
          return {
            nested: Boolean(
              b.parentElement.closest(
                'button, a[href], [role="button"], [role="link"], [role="tab"]',
              ),
            ),
            count: c.querySelectorAll(
              'button button, a button, button a, [role="button"] [role="button"]',
            ).length,
            withinImage:
              r.x >= i.x - 1 &&
              r.right <= i.right + 1 &&
              r.y >= i.y - 1 &&
              r.bottom <= i.bottom + 1,
          };
        });
        assert.equal(stateInfo.nested, false, layout + ": Save is nested");
        assert.equal(stateInfo.count, 0, layout + ": nested controls");
        assert.equal(
          stateInfo.withinImage,
          true,
          layout + ": Save remains over the listing image",
        );
        await size(save, layout + " Save");
        await shot(page, "save-" + layout.toLowerCase() + "-" + vp);

        const before = state.toggles.length;
        await save.tap();
        const saved = card.getByRole("button", {
          name: "Remove from saved",
          exact: true,
        });
        await saved.waitFor();
        assert.equal(state.toggles.length, before + 1);
        assert.equal(
          new URL(page.url()).pathname,
          "/",
          "saving does not open the listing",
        );
        assert.equal(await saved.getAttribute("aria-pressed"), "true");

        const image = card.locator(":scope > button").first();
        await image.tap();
        await page.waitForURL(BASE + "/products/" + listing.id);
        state.favorites = [];

        // Keyboard activation of Save also stays independent of opening the card.
        await page.goto(BASE + "/");
        await page.locator(".pb-card").first().waitFor();
        if (layout !== "Grid") {
          await page
            .getByRole("button", { name: layout + " view", exact: true })
            .tap();
        }
        await save.focus();
        await page.keyboard.press("Enter");
        await saved.waitFor();
        assert.equal(new URL(page.url()).pathname, "/");
        await saved.focus();
        await page.keyboard.press("Space");
        await save.waitFor();
        assert.equal(new URL(page.url()).pathname, "/");
      }
    },
  );

  scenario(
    "tiles use the bare OpenStreetMap host, attribution links to the copyright page, and Night View is darkened",
    async (page, state) => {
      await page.goto(BASE + "/");
      await page.getByRole("tab", { name: /^Map$/ }).tap();
      await page.locator(".leaflet-tile").first().waitFor({ state: "attached" });
      const hosts = await page
        .locator(".leaflet-tile")
        .evaluateAll((els) => els.map((e) => e.src).filter(Boolean).map((s) => new URL(s).hostname));
      assert.ok(hosts.length > 0);
      assert.ok(hosts.every((h) => h === "tile.openstreetmap.org"), "no a/b/c tile subdomains: " + hosts.join(","));
      assert.equal(state.tiles.some((t) => /\/\/[abc]\.tile\./.test(t.url)), false);
      const links = await page
        .locator(".leaflet-control-attribution a")
        .evaluateAll((els) => els.map((e) => e.href));
      assert.ok(links.includes("https://www.openstreetmap.org/copyright"), "attribution links to copyright: " + links.join(","));

      const streetFilter = await page
        .locator(".leaflet-tile")
        .first()
        .evaluate((e) => getComputedStyle(e).filter);
      const toggle = page.locator(".leaflet-control-layers-toggle");
      await toggle.tap();
      await page.locator(".leaflet-control-layers").getByText("Night View", { exact: true }).tap();
      await page.locator(".leaflet-layer.bn-night-tiles .leaflet-tile").first().waitFor({ state: "attached" });
      const nightFilter = await page
        .locator(".leaflet-layer.bn-night-tiles .leaflet-tile")
        .first()
        .evaluate((e) => getComputedStyle(e).filter);
      assert.notEqual(nightFilter, "none", "Night View tiles are filtered");
      assert.notEqual(nightFilter, streetFilter, "Night View looks different from Street View");
      await shot(page, "night-view-" + vp);

      await page.goto(BASE + "/map");
      await page.locator(".leaflet-tile").first().waitFor({ state: "attached" });
      const mapHosts = await page
        .locator(".leaflet-tile")
        .evaluateAll((els) => els.map((e) => e.src).filter(Boolean).map((s) => new URL(s).hostname));
      assert.ok(mapHosts.every((h) => h === "tile.openstreetmap.org"), "/map uses bare host: " + mapHosts.join(","));
      const mapLinks = await page
        .locator(".leaflet-control-attribution a")
        .evaluateAll((els) => els.map((e) => e.href));
      assert.ok(mapLinks.includes("https://www.openstreetmap.org/copyright"), "/map attribution links to copyright");
    },
  );

  scenario(
    "swipe and list image buttons are named View {title}, even without a photo",
    async (page) => {
      for (const layout of ["Swipe", "List"]) {
        await page.goto(BASE + "/");
        await page.locator(".pb-card").first().waitFor();
        await page.getByRole("button", { name: layout + " view", exact: true }).tap();
        const card = page.locator(".pb-card").filter({ hasText: listing.title }).first();
        await card.waitFor();
        const image = card.locator(":scope > button").first();
        assert.equal(await image.getAttribute("aria-label"), "View " + listing.title, layout + " image button label");
        assert.equal(
          await page.getByRole("button", { name: "View " + listing.title, exact: true }).count() > 0,
          true,
          layout + " exposes View {title}",
        );
        assert.equal(await page.getByRole("button", { name: "Good", exact: true }).count(), 0, layout + " no condition-named button");
      }
    },
  );

  scenario(
    "Save keeps keyboard focus while the save request is pending",
    async (page, state) => {
      let release;
      const gate = new Promise((r) => { release = r; });
      await page.route((u) => u.pathname === "/api/favorites/" + listing.id, async (rt) => {
        if (rt.request().method() !== "POST") return rt.fallback();
        await gate;
        return rt.fallback();
      });
      await page.goto(BASE + "/");
      const card = page.locator(".pb-card").filter({ hasText: listing.title }).first();
      await card.waitFor();
      const save = card.locator('button[aria-label="Save listing"]');
      await save.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector('button[aria-label="Save listing"]')?.getAttribute("aria-disabled") === "true");
      assert.equal(await save.evaluate((e) => e.disabled), false, "Save is not disabled while pending");
      assert.equal(await save.evaluate((e) => document.activeElement === e), true, "focus stays on Save while pending");
      release();
      await card.locator('button[aria-label="Remove from saved"]').waitFor();
      assert.equal(
        await card.locator('button[aria-label="Remove from saved"]').evaluate((e) => document.activeElement === e),
        true,
        "focus stays on Save after it finishes",
      );
    },
  );

  scenario(
    "support error does not steal focus after the user starts typing again",
    async (page) => {
      let release;
      const gate = new Promise((r) => { release = r; });
      await page.route((u) => u.pathname.startsWith("/api/support"), async (rt) => {
        if (rt.request().method() === "GET") return rt.fallback();
        await gate;
        return rt.fulfill({ status: 500, json: { error: "Could not submit right now. Try again." } });
      });
      await page.goto(BASE + "/support");
      await page.getByRole("button", { name: /^New$/ }).tap();
      const form = page.locator("form");
      await form.waitFor();
      const title = form.locator('input[type="text"]').first();
      const desc = form.locator("textarea").first();
      await title.fill("Valid title");
      await desc.fill("Enough details here");
      await form.getByRole("button", { name: "Submit", exact: true }).tap();
      await desc.click();
      await desc.pressSequentially(" more");
      release();
      const alert = form.getByRole("alert");
      await alert.waitFor();
      await page.waitForTimeout(300);
      assert.equal(await desc.evaluate((e) => document.activeElement === e), true, "focus stays in the field being edited");
      assert.equal(await alert.evaluate((e) => document.activeElement === e), false, "late error does not take focus");
    },
    { signedIn: true },
  );

  for (const signedIn of [true, false]) {
    scenario(
      "repeated support errors refocus the alert (" +
        (signedIn ? "signed in" : "signed out") +
        ")",
      async (page, state) => {
        await page.goto(BASE + "/support");
        await page.getByRole("button", { name: /^New$/ }).tap();
        const form = page.locator("form");
        await form.waitFor();
        const submit = form.getByRole("button", {
          name: "Submit",
          exact: true,
        });
        const alert = form.getByRole("alert");
        async function repeat(message, keyboard = false) {
          for (let i = 0; i < 3; i++) {
            await submit.focus();
            if (keyboard || i === 2) await page.keyboard.press("Enter");
            else await submit.tap();
            await poll(
              async () =>
                (await alert.count()) === 1 &&
                (await alert.innerText()) === message &&
                (await alert.evaluate((e) => document.activeElement === e)),
              "support alert focused after attempt " + (i + 1),
            );
            assert.equal(await alert.getAttribute("tabindex"), "-1");
            const b = await alert.boundingBox();
            assert.ok(
              b && b.y >= 0 && b.y + b.height <= viewport.height,
              "support error is visible",
            );
          }
        }
        if (signedIn) {
          await repeat("Please enter a title of at least 3 characters.");
          await shot(page, "support-repeat-error-" + vp);
          await form.locator('input[type="text"]').fill("Valid title");
          await repeat("Please share a few details (at least 5 characters).");
        } else {
          await repeat(
            "Please sign in with Pi first to submit feedback or a private ticket.",
          );
        }
        assert.equal(
          state.blockedWrites.some((w) => w.includes("/support")),
          false,
          "invalid form sends no submission",
        );
      },
      { signedIn },
    );
  }

  scenario(
    "list view Save does not overlap the SAMPLE badge on any card",
    async (page) => {
      const samples = Array.from({ length: 8 }, (_, i) => ({
        ...listing,
        id: "77777777-7777-4777-8777-00000000010" + i,
        title: "Sample listing " + (i + 1),
        isSample: true,
      }));
      await page.route(
        (u) => u.pathname === "/api/listings",
        (rt) =>
          rt.fulfill({
            json: { listings: samples, total: 8, limit: 100, offset: 0, showcaseFallback: true },
          }),
      );
      await page.goto(BASE + "/");
      await page.locator(".pb-card").first().waitFor();
      await page.getByRole("button", { name: "List view", exact: true }).tap();
      await page.locator('[data-testid="sample-badge"]').first().waitFor();
      const cards = page.locator(".pb-card");
      const n = await cards.count();
      assert.equal(n, 8, "all 8 sample cards render in list view");
      let checked = 0;
      for (let i = 0; i < n; i++) {
        const card = cards.nth(i);
        const badge = card.locator('[data-testid="sample-badge"]');
        const save = card.locator('button[aria-label="Save listing"], button[aria-label="Remove from saved"]');
        if ((await badge.count()) === 0 || (await save.count()) === 0) continue;
        await badge.scrollIntoViewIfNeeded();
        const b = await badge.boundingBox();
        const sBox = await save.boundingBox();
        assert.ok(b && sBox, "badge and Save have boxes");
        const overlapX = Math.min(b.x + b.width, sBox.x + sBox.width) - Math.max(b.x, sBox.x);
        const overlapY = Math.min(b.y + b.height, sBox.y + sBox.height) - Math.max(b.y, sBox.y);
        assert.ok(
          overlapX <= 0 || overlapY <= 0,
          "card " + i + ": Save overlaps SAMPLE badge by " + overlapX.toFixed(1) + "x" + overlapY.toFixed(1),
        );
        assert.ok(sBox.width >= 43.5 && sBox.height >= 43.5, "Save stays 44x44: " + JSON.stringify(sBox));
        const image = await card.locator(":scope > button").first().boundingBox();
        assert.ok(
          b.x >= image.x - 1 && b.x + b.width <= image.x + image.width + 1 && b.y >= image.y - 1 && b.y + b.height <= image.y + image.height + 1,
          "card " + i + ": SAMPLE badge stays on the thumbnail",
        );
        checked++;
      }
      assert.equal(checked, 8, "checked every card");
      await shot(page, "list-sample-badge-" + vp);
    },
  );

  scenario(
    "showcase banner asks signed-in users to post the first live listing",
    async (page) => {
      await page.route(
        (u) => u.pathname === "/api/listings",
        (rt) =>
          rt.fulfill({
            json: { listings: [{ ...listing, isSample: true }], total: 1, limit: 100, offset: 0, showcaseFallback: true },
          }),
      );
      await page.goto(BASE + "/");
      const banner = page.getByTestId("showcase-banner");
      await banner.waitFor();
      const text = (await banner.innerText()).replace(/\s+/g, " ").trim();
      assert.doesNotMatch(text, /sign in/i, "signed-in banner does not ask to sign in: " + text);
      assert.match(text, /post the first live listing/);
      const link = banner.getByRole("link", { name: "post the first live listing" });
      assert.equal(await link.getAttribute("href"), "/create");
      await shot(page, "showcase-banner-signed-in-" + vp);
      await link.tap();
      await page.waitForURL(BASE + "/create");
    },
  );

  scenario(
    "showcase banner keeps the sign-in copy for signed-out users",
    async (page) => {
      await page.route(
        (u) => u.pathname === "/api/listings",
        (rt) =>
          rt.fulfill({
            json: { listings: [{ ...listing, isSample: true }], total: 1, limit: 100, offset: 0, showcaseFallback: true },
          }),
      );
      await page.goto(BASE + "/");
      const banner = page.getByTestId("showcase-banner");
      await banner.waitFor();
      assert.equal(
        (await banner.innerText()).replace(/\s+/g, " ").trim(),
        "Showing preview sample listings — sign in with Pi to publish the first live listing.",
      );
      assert.equal(await banner.getByRole("link").count(), 0);
    },
    { signedIn: false },
  );

  scenario(
    "attribution text and links have readable contrast in Night View and Street View",
    async (page) => {
      const data = {};
      // Local tile images keep the screenshot representative without any network.
      await page.route("https://tile.openstreetmap.org/**", (rt) =>
        rt.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#f2efe9"/><path d="M0 64H256M0 192H256M80 0V256M200 0V256" stroke="#ffffff" stroke-width="10"/><rect x="100" y="90" width="70" height="70" fill="#cde5c4"/></svg>',
        }),
      );

      const measure = async (label) => {
        const attr = page.locator(".bn-map-shell .leaflet-control-attribution");
        await attr.waitFor({ state: "visible" });
        const values = await attr.evaluate((el) => {
          const parse = (c) => {
            const m = c.match(/^rgba?\((.*)\)$/);
            if (!m) throw new Error("Unsupported color: " + c);
            const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
            return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
          };
          const over = (f, b) => {
            const a = f[3] + b[3] * (1 - f[3]);
            if (a === 0) return [0, 0, 0, 0];
            return [0, 1, 2]
              .map((i) => (f[i] * f[3] + b[i] * b[3] * (1 - f[3])) / a)
              .concat(a);
          };
          const backgroundOf = (node) => {
            let bg = [0, 0, 0, 0];
            for (let n = node; n; n = n.parentElement) {
              bg = over(bg, parse(getComputedStyle(n).backgroundColor));
              if (bg[3] >= 1) break;
            }
            return bg;
          };
          const lum = (c) => {
            const v = c.slice(0, 3).map((x) => {
              x /= 255;
              return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
          };
          const ratio = (node) => {
            const bg = backgroundOf(node);
            const fg = parse(getComputedStyle(node).color);
            const solid = over(fg, bg);
            const a = lum(solid), b = lum(bg);
            return {
              foreground: getComputedStyle(node).color,
              background: getComputedStyle(node).backgroundColor === "rgba(0, 0, 0, 0)"
                ? "rgb(" + bg.slice(0, 3).join(", ") + ")"
                : getComputedStyle(node).backgroundColor,
              ratio: Number(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2)),
            };
          };
          const effects = [];
          for (let n = el; n; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (cs.filter !== "none" || Number(cs.opacity) !== 1)
              effects.push({ element: n.className || n.tagName, filter: cs.filter, opacity: cs.opacity });
          }
          const links = [...el.querySelectorAll("a")].map((a) => {
            const cs = getComputedStyle(a);
            if (cs.filter !== "none" || Number(cs.opacity) !== 1)
              effects.push({ element: a.textContent, filter: cs.filter, opacity: cs.opacity });
            return { href: a.href, label: a.textContent, ...ratio(a) };
          });
          return {
            background: getComputedStyle(el).backgroundColor,
            backgroundAlpha: parse(getComputedStyle(el).backgroundColor)[3],
            text: ratio(el),
            links,
            effects,
          };
        });
        assert.equal(values.backgroundAlpha, 1, label + ": attribution background is opaque: " + values.background);
        assert.deepEqual(values.effects, [], label + ": no filter or transparency on attribution or its ancestors");
        assert.ok(values.text.ratio >= 4.5, label + " text contrast: " + JSON.stringify(values.text));
        assert.ok(values.links.some((l) => l.href === "https://www.openstreetmap.org/copyright"), label + ": OSM link present");
        for (const link of values.links)
          assert.ok(link.ratio >= 4.5, label + " link contrast (" + link.label + "): " + JSON.stringify(link));
        data[label] = values;
      };

      const select = async (name) => {
        const layers = page.locator(".leaflet-control-layers");
        if (!(await page.locator(".leaflet-control-layers-expanded").count()))
          await page.locator(".leaflet-control-layers-toggle").tap();
        await layers.getByRole("radio", { name }).check();
        await poll(async () => layers.getByRole("radio", { name }).isChecked(), name + " selected");
        if (name === "Night View")
          await page.locator(".leaflet-layer.bn-night-tiles .leaflet-tile").first().waitFor({ state: "attached" });
        else
          await poll(async () => (await page.locator(".bn-night-tiles").count()) === 0, "street tiles");

      };

      for (const theme of ["dark", "light"]) {
        await page.goto(BASE + "/");
        await page.evaluate((theme) => {
          localStorage.setItem(
            "bazaarnet-ui-preferences",
            JSON.stringify({ state: { themeMode: theme, themePreset: theme }, version: 0 }),
          );
        }, theme);
        await page.reload();
        await page.getByRole("tab", { name: "Map", exact: true }).tap();
        await page.locator(".leaflet-tile").first().waitFor({ state: "attached" });
        await page.locator(".bn-map-shell").evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));

        if (theme === "dark") {
          await page.locator(".leaflet-layer.bn-night-tiles .leaflet-tile").first().waitFor({ state: "attached" });
          await poll(async () => page.evaluate(() => document.documentElement.classList.contains("dark")), "dark theme");
          const tileFilter = await page.locator(".leaflet-layer.bn-night-tiles .leaflet-tile").first().evaluate((e) => getComputedStyle(e).filter);
          assert.notEqual(tileFilter, "none", "Night View tiles remain darkened");
          await measure("dark theme / Night View");
          if (process.env.MAP_TEST_CONTRAST_OUT) {
            fs.mkdirSync(process.env.MAP_TEST_CONTRAST_OUT, { recursive: true });
            await page.waitForTimeout(350);
            await page.screenshot({ path: process.env.MAP_TEST_CONTRAST_OUT + "/night-view-" + vp + ".png" });
          }
          await select("Street View");
          await measure("dark theme / Street View");
        } else {
          await poll(async () => (await page.locator(".bn-night-tiles").count()) === 0, "default street tiles");
          await measure("light theme / Street View");
          await select("Night View");
          await measure("light theme / Night View");
        }
      }

      await page.goto(BASE + "/map");
      await page.locator(".leaflet-tile").first().waitFor({ state: "attached" });
      await measure("/map / Street View");

      console.log("Attribution contrast " + vp + ": " + JSON.stringify(
        Object.fromEntries(Object.entries(data).map(([k, v]) => [k, {
          text: v.text.ratio,
          links: Object.fromEntries(v.links.map((l) => [l.label, l.ratio])),
        }])),
      ));
      if (process.env.MAP_TEST_CONTRAST_OUT) {
        fs.writeFileSync(
          process.env.MAP_TEST_CONTRAST_OUT + "/contrast-" + vp + ".json",
          JSON.stringify({ viewport: vp, ...data }, null, 2) + "\n",
        );
      }
    },
  );
}
