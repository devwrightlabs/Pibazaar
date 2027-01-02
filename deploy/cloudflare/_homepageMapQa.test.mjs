import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { CSP_HEADER } from "./_worker.js";

const rootRequire = createRequire(
  new URL("../../package.json", import.meta.url),
);
const appRequire = createRequire(
  new URL("../../artifacts/pibazaar/package.json", import.meta.url),
);
const ts = rootRequire("typescript");
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");
const cheerio = appRequire("cheerio");
const read = (p) =>
  readFileSync(
    new URL("../../artifacts/pibazaar/src/" + p, import.meta.url),
    "utf8",
  );

function elements(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) elements(child, out);
  } else if (node && typeof node === "object" && node.props) {
    out.push(node);
    elements(node.props.children, out);
  }
  return out;
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (node && typeof node === "object")
    return node.props ? text(node.props.children) : "";
  return typeof node === "string" || typeof node === "number"
    ? String(node)
    : "";
}
const store = (value) => (selector) => (selector ? selector(value) : value);

function harness(doc = { querySelector: () => null }) {
  const slots = [];
  let index = 0;
  let pending = [];
  const hooks = {
    ...React,
    useState(initial) {
      const i = index++;
      if (!(i in slots)) {
        const slot = {
          value: typeof initial === "function" ? initial() : initial,
        };
        slot.set = (next) => {
          slot.value = typeof next === "function" ? next(slot.value) : next;
        };
        slots[i] = slot;
      }
      return [slots[i].value, slots[i].set];
    },
    useRef(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i];
    },
    useMemo(fn, deps) {
      const i = index++;
      const old = slots[i];
      if (!old || !deps || deps.some((d, j) => !Object.is(d, old.deps[j])))
        slots[i] = { value: fn(), deps };
      return slots[i].value;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const i = index++;
      const old = slots[i];
      if (!old || !deps || deps.some((d, j) => !Object.is(d, old.deps[j]))) {
        slots[i] = { deps };
        pending.push(fn);
      }
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;
  const stats = { focused: 0, scrolled: 0 };
  const alert = {
    focus() {
      stats.focused++;
    },
    scrollIntoView() {
      stats.scrolled++;
    },
  };
  return {
    hooks,
    stats,
    render(Component, props = {}) {
      index = 0;
      pending = [];
      const tree = Component(props);
      for (const el of elements(tree)) {
        if (el.props.role === "alert" && el.props.ref)
          el.props.ref.current = alert;
      }
      for (const fn of pending) fn();
      return tree;
    },
  };
}

function mockModule(values) {
  return { __esModule: true, ...values };
}
function passThrough(name) {
  const C = ({ children }) =>
    React.createElement("div", { "data-stub": name }, children);
  C.displayName = name;
  return C;
}
function fallbackModule(name) {
  const cache = { __esModule: true };
  return new Proxy(cache, {
    get(target, key) {
      if (key === "then") return undefined;
      if (!(key in target)) target[key] = passThrough(name + "." + String(key));
      return target[key];
    },
  });
}
function load(
  file,
  mocks,
  {
    h = null,
    immediateTimers = false,
    doc = { querySelector: () => null },
    append = "",
  } = {},
) {
  const hooks = h ? h.hooks : React;
  const { outputText } = ts.transpileModule(read(file) + "\n" + append, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module,
    exports: module.exports,
    console,
    React,
    document: doc,
    window: { scrollBy() {} },
    setTimeout: (fn) => {
      if (immediateTimers) queueMicrotask(fn);
      return 0;
    },
    queueMicrotask,
    clearTimeout() {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    require(name) {
      if (name === "react") return mockModule({ ...hooks, default: hooks });
      if (name.endsWith(".css")) return {};
      if (name in mocks) return mocks[name];
      if (name === "lucide-react") return appRequire(name);
      return fallbackModule(name);
    },
  });
  return module.exports;
}
const motion = new Proxy(
  {},
  {
    get(_target, tag) {
      return ({
        children,
        initial,
        animate,
        transition,
        whileTap,
        whileHover,
        ...props
      }) => React.createElement(tag, props, children);
    },
  },
);
const item = {
  id: "77777777-7777-4777-8777-000000000001",
  title: "Test listing",
  description: "A listing",
  priceInPi: 12,
  category: "Home",
  condition: "good",
  productType: "physical",
  status: "active",
  images: [],
  city: "Nassau",
  country: "Bahamas",
};

for (const signedIn of [true, false]) {
  for (const layout of ["grid", "list", "swipe"]) {
    test(
      "ProductCard " +
        layout +
        ": Save is a separate accessible control (" +
        (signedIn ? "signed in" : "signed out") +
        ")",
      () => {
        const navigations = [];
        const toggles = [];
        const favorite = load("components/marketplace/FavoriteButton.tsx", {
          "@/lib/api/hooks": mockModule({
            useFavorites: () => ({ data: { favorites: [] } }),
            useToggleFavorite: () => ({
              mutate: (id) => toggles.push(id),
              isPending: false,
            }),
          }),
          "@/store/useStore": mockModule({
            useStore: store({ currentUser: signedIn ? { id: "user" } : null }),
          }),
          "@/lib/utils": mockModule({
            cn: (...args) => args.filter(Boolean).join(" "),
          }),
        });
        const h = harness();
        const { default: ProductCard } = load(
          "components/marketplace/ProductCard.tsx",
          {
            wouter: mockModule({
              useLocation: () => ["/", (p) => navigations.push(p)],
            }),
            "framer-motion": mockModule({ motion }),
            "@/components/marketplace/FavoriteButton": favorite,
            "@/lib/formatPi": mockModule({ formatPi: String }),
          },
          { h },
        );
        const tree = h.render(ProductCard, { item, layout });
        const $ = cheerio.load(renderToStaticMarkup(tree));
        assert.equal(
          $('button button, button a, a button, a a, button [role="button"]')
            .length,
          0,
        );
        const save = $('button[aria-label="Save listing"]');
        assert.equal(save.length, signedIn ? 1 : 0);
        if (signedIn) {
          assert.equal(save.attr("type"), "button");
          assert.equal(save.attr("aria-pressed"), "false");
          assert.match(save.attr("class"), /\bmin-w-\[44px\]/);
          assert.match(save.attr("class"), /\bmin-h-\[44px\]/);
          const wrapper = React.Children.toArray(tree.props.children).find(
            (child) => child.props?.children?.type === favorite.default,
          );
          assert.ok(
            wrapper,
            "Save is a direct sibling of the listing controls",
          );
          const button = favorite.default(wrapper.props.children.props);
          let stopped = false;
          button.props.onClick({
            preventDefault() {},
            stopPropagation() {
              stopped = true;
            },
          });
          assert.deepEqual(toggles, [item.id]);
          assert.equal(stopped, true);
          assert.deepEqual(navigations, []);
        }
        elements(tree)
          .find((e) => e.type === "button")
          .props.onClick();
        assert.deepEqual(navigations, ["/products/" + item.id]);
      },
    );
  }
}

for (const themeMode of ["light", "dark"]) {
  test(
    "MapBase uses the same OpenStreetMap tiles and visible attribution as /map (" +
      themeMode +
      ")",
    () => {
      const h = harness();
      const Container = ({ children }) =>
        React.createElement("div", null, children);
      const Layers = Object.assign(
        ({ children }) => React.createElement("div", null, children),
        {
          BaseLayer: ({ name, checked, children }) =>
            React.createElement(
              "section",
              { "data-layer": name, "data-checked": String(Boolean(checked)) },
              children,
            ),
        },
      );
      const TileLayer = ({ url, attribution }) =>
        React.createElement("div", {
          "data-tile-url": url,
          "data-attribution": attribution,
        });
      const none = () => null;
      const { default: MapBase } = load(
        "components/MapBase.tsx",
        {
          "react-leaflet": mockModule({
            MapContainer: Container,
            LayersControl: Layers,
            TileLayer,
            Marker: none,
            Circle: none,
            useMapEvents() {},
          }),
          leaflet: mockModule({ default: { divIcon: (o) => o } }),
          "@/store/useUIStore": mockModule({
            useUIStore: store({
              mapCenter: [25.03, -77.39],
              mapZoom: 12,
              _hasHydrated: true,
              themeMode,
            }),
          }),
          "@/store/useStore": mockModule({
            useStore: store({ mapRadius: 50, userLocation: null }),
          }),
          "@/lib/api/hooks": mockModule({
            useListings: () => ({ data: { listings: [] } }),
          }),
        },
        { h },
      );
      const tree = h.render(MapBase, { listings: [] });
      const $ = cheerio.load(renderToStaticMarkup(tree));
      const view = read("components/MapView.tsx").match(
        /L\.tileLayer\('([^']+)',\s*\{\s*attribution:\s*'([^']+)'/,
      );
      assert.ok(view);
      const layers = layersOf(tree, Layers);
      assert.equal(layers.length, 3);
      for (const name of ["Street View", "Night View"]) {
        const layer = layers.find((l) => l.props.name === name);
        assert.equal(layer.props.children.props.url, view[1]);
        assert.equal(layer.props.children.props.attribution, view[2]);
      }
      assert.equal(
        $(
          '[data-layer="' +
            (themeMode === "dark" ? "Night View" : "Street View") +
            '"]',
        ).attr("data-checked"),
        "true",
      );
      assert.doesNotMatch(renderToStaticMarkup(tree), /carto|cartocdn/i);
      const map = elements(tree).find((e) => e.type === Container);
      assert.notEqual(map.props.attributionControl, false);
    },
  );
}
function layersOf(tree, Layers) {
  return elements(tree).filter((e) => e.type === Layers.BaseLayer);
}

test("content security policy allows OpenStreetMap tile images", () => {
  const headers = readFileSync(new URL("./_headers", import.meta.url), "utf8");
  const staticPolicy = headers.match(/Content-Security-Policy:\s*(.+)/)[1];
  const view = read("components/MapView.tsx").match(
    /L\.tileLayer\('([^']+)'/,
  )[1];
  const host = new URL(view.replace("{s}", "a").replace(/[{}]/g, "")).host;
  assert.equal(host, "a.tile.openstreetmap.org");
  for (const policy of [CSP_HEADER, staticPolicy]) {
    const directives = Object.fromEntries(
      policy
        .split(";")
        .map((d) => d.trim().split(/\s+/))
        .map(([k, ...v]) => [k, v]),
    );
    // Leaflet loads these tiles as <img> elements, which are governed by img-src.
    assert.ok(
      directives["img-src"].some((source) =>
        [
          "https:",
          "https://*.tile.openstreetmap.org",
          "https://" + host,
        ].includes(source),
      ),
    );
    // connect-src applies to fetch/XHR; keep the existing policy unchanged.
    assert.deepEqual(directives["connect-src"], [
      "'self'",
      "https://socialchain.app",
    ]);
  }
});

test("homepage Grid, Map, Full Screen, Expand, and Layers controls have 44px minimum targets", async () => {
  const h = harness();
  const home = load(
    "app/page.tsx",
    {
      "@/store/useStore": mockModule({
        useStore: store({
          isAuthenticated: true,
          currentUser: { username: "tester" },
          mapRadius: 50,
          setMapRadius() {},
        }),
      }),
      "@/components/providers/PiAuthProvider": mockModule({
        usePiAuth: () => ({ handleLogin() {} }),
      }),
      "framer-motion": mockModule({ motion }),
    },
    { h, immediateTimers: true, append: "export { MapWidget }" },
  );
  let tree = h.render(home.default);
  await Promise.resolve();
  const tabs = () => elements(tree).filter((e) => e.props.role === "tab");
  assert.deepEqual(tabs().map(text), ["Grid", "Map"]);
  for (const tab of tabs()) {
    assert.ok(tab.props.style.minHeight >= 44);
    assert.ok(tab.props.style.minWidth >= 44);
  }
  tabs()[1].props.onClick();
  tree = h.render(home.default);
  assert.equal(tabs()[1].props["aria-selected"], true);
  const full = elements(tree).find(
    (e) => e.type === "button" && text(e) === "Full Screen",
  );
  assert.ok(full);
  const widget = elements(tree).find((e) => e.type === home.MapWidget);
  assert.ok(widget);
  const expand = elements(home.MapWidget(widget.props)).find(
    (e) => e.type === "button" && text(e) === "Expand",
  );
  assert.ok(expand);
  for (const control of [full, expand]) {
    assert.match(control.props.className, /\bmin-h-\[44px\]/);
    assert.match(control.props.className, /\bmin-w-\[44px\]/);
  }
  for (const [label, href] of [
    ["Seller hub →", "/analytics"],
    ["Post item (60s)", "/create"],
    ["Price-drop alerts", "/saved-searches"],
  ]) {
    const matches = elements(tree).filter(
      (e) => e.props.href === href && text(e).trim() === label,
    );
    assert.equal(matches.length, 1, label);
    assert.match(matches[0].props.className, /\bmin-h-\[44px\]/, label);
    assert.match(matches[0].props.className, /\bmin-w-\[44px\]/, label);
  }
  const radius = elements(tree).find((e) => e.props.id === "map-radius");
  assert.ok(radius);
  assert.equal(radius.props.type, "range");
  assert.match(radius.props.className, /\bmin-h-\[44px\]/);
  assert.match(radius.props.className, /\bmin-w-\[44px\]/);
  assert.match(radius.props.className, /\bbn-home-radius\b/);
  const rules = new Map(
    [...read("index.css").matchAll(/([^{}]+)\{([^{}]+)\}/g)].map((m) => [
      m[1].replace(/\/\*[\s\S]*?\*\//g, "").trim(),
      m[2],
    ]),
  );
  for (const selector of [
    ".bn-home-radius",
    ".bn-home-radius::-webkit-slider-thumb",
    ".bn-home-radius::-moz-range-thumb",
  ]) {
    const rule = rules.get(selector);
    assert.ok(rule, selector);
    assert.match(rule, /(?:^|[;\s])height:\s*44px/, selector);
    if (selector !== ".bn-home-radius")
      assert.match(rule, /(?:^|[;\s])width:\s*44px/, selector);
  }

  const css = read("styles/map-controls.css");
  const layers = css.match(
    /\.leaflet-control-layers \.leaflet-control-layers-toggle,([\s\S]*?)\{([^}]+)\}/,
  );
  assert.ok(layers);
  for (const prop of ["min-width", "min-height"]) {
    assert.match(layers[2], new RegExp(prop + ":\\s*44px"));
  }
});

for (const signedIn of [true, false]) {
  test(
    "support errors regain focus on every repeated failed submission (" +
      (signedIn ? "validation" : "signed out") +
      ")",
    async () => {
      const h = harness();
      let submissions = 0;
      const { default: SupportPage } = load(
        "app/support/page.tsx",
        {
          "@/store/useStore": mockModule({
            useStore: () => ({ isAuthenticated: signedIn }),
          }),
          "@/lib/api/client": mockModule({
            supportApi: {
              listItems: async () => ({ items: [], boardAvailable: true }),
              createItem: async () => {
                submissions++;
                throw new Error("Could not submit right now. Try again.");
              },
            },
          }),
        },
        { h },
      );
      let tree = h.render(SupportPage);
      await new Promise((r) => setImmediate(r));
      tree = h.render(SupportPage);
      const newButton = elements(
        React.Children.toArray([tree.props.rightSlot]),
      ).find((e) => e.type === "button");
      assert.ok(newButton);
      newButton.props.onClick();
      tree = h.render(SupportPage);
      const submit = async () => {
        await elements(tree)
          .find((e) => e.type === "form")
          .props.onSubmit({ preventDefault() {} });
        tree = h.render(SupportPage);
      };
      const alert = () => elements(tree).find((e) => e.props.role === "alert");
      const repeat = async (message) => {
        for (let i = 0; i < 3; i++) {
          const before = h.stats.focused;
          await submit();
          assert.equal(text(alert()), message);
          assert.equal(alert().props.tabIndex, -1);
          assert.equal(h.stats.focused, before + 1);
        }
      };
      if (!signedIn) {
        await repeat(
          "Please sign in with Pi first to submit feedback or a private ticket.",
        );
      } else {
        await repeat("Please enter a title of at least 3 characters.");
        const input = elements(tree).find(
          (e) => e.type === "input" && e.props.type === "text",
        );
        input.props.onChange({ target: { value: "Valid title" } });
        tree = h.render(SupportPage);
        await repeat("Please share a few details (at least 5 characters).");
        const area = elements(tree).find((e) => e.type === "textarea");
        area.props.onChange({ target: { value: "Valid description" } });
        tree = h.render(SupportPage);
        assert.equal(submissions, 0);
        await repeat("Could not submit right now. Try again.");
        assert.equal(submissions, 3);
      }
      const focused = h.stats.focused;
      tree = h.render(SupportPage);
      assert.equal(
        h.stats.focused,
        focused,
        "unrelated renders do not steal focus",
      );
      assert.equal(h.stats.scrolled, focused);
    },
  );
}
