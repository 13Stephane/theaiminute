// A small Chrome driver for tests that must use the real pages: it starts its
// own headless Chrome with an empty profile, opens each device in a separate
// browser context (its own localStorage, like a separate phone), and clicks
// with real mouse events, so a covered or disabled button fails as it would
// for a person. No packages: it speaks the DevTools protocol over a WebSocket.
//
// CHROME=/path/to/chrome overrides where Chrome is found. Playwright's headless
// shell is used first if this computer has it: sixteen phones need far less memory.

function shells(): string[] {
  const out: string[] = [], base = (Deno.env.get("HOME") ?? "") + "/Library/Caches/ms-playwright";
  try {
    for (const d of Deno.readDirSync(base)) {
      if (!d.name.startsWith("chromium_headless_shell-")) continue;
      for (const e of Deno.readDirSync(`${base}/${d.name}`)) out.push(`${base}/${d.name}/${e.name}/chrome-headless-shell`);
    }
  } catch { /* not installed */ }
  return out.sort().reverse();
}
const PLACES = [
  Deno.env.get("CHROME") ?? "",
  ...shells(),
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// deno-lint-ignore no-explicit-any
type Any = any;

export class Chrome {
  gone = false;
  private seq = 0;
  private waiting = new Map<number, { ok: (v: Any) => void; no: (e: Error) => void }>();
  private listeners = new Map<string, (method: string, params: Any) => void>();
  private constructor(private ws: WebSocket, private proc: Deno.ChildProcess, private dir: string) {
    ws.onclose = () => {
      this.gone = true;
      for (const w of this.waiting.values()) w.no(new Error("Chrome closed unexpectedly. The computer may be short of memory."));
      this.waiting.clear();
    };
    ws.onmessage = (m) => {
      const x = JSON.parse(m.data);
      if (x.id) {
        const w = this.waiting.get(x.id);
        this.waiting.delete(x.id);
        if (x.error) w?.no(new Error(x.error.message));
        else w?.ok(x.result);
      } else if (x.sessionId) this.listeners.get(x.sessionId)?.(x.method, x.params);
    };
  }

  static async start(): Promise<Chrome> {
    const bin = PLACES.find((p) => { try { return !!p && Deno.statSync(p).isFile; } catch { return false; } });
    if (!bin) throw new Error("Chrome was not found. Set CHROME to its path.");
    const dir = await Deno.makeTempDir({ prefix: "pages-chrome-" });
    const proc = new Deno.Command(bin, {
      args: ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + dir, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"],
      stdout: "null", stderr: "null",
    }).spawn();
    for (let i = 0; i < 400; i++) {
      try {
        const [port, path] = (await Deno.readTextFile(dir + "/DevToolsActivePort")).trim().split("\n");
        const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        return new Chrome(ws, proc, dir);
      } catch { await sleep(100); }
    }
    try { proc.kill(); } catch { /* it had already quit */ }
    await proc.status;
    await Deno.remove(dir, { recursive: true }).catch(() => {});
    throw new Error("Chrome did not start.");
  }

  send(method: string, params: Any = {}, sessionId?: string): Promise<Any> {
    if (this.gone) return Promise.reject(new Error("Chrome closed unexpectedly. The computer may be short of memory."));
    const id = ++this.seq;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  // A new device: nothing is shared with the others.
  async device(name: string, width: number, height: number, mobile = false): Promise<Page> {
    const { browserContextId } = await this.send("Target.createBrowserContext");
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const p = new Page(this, sessionId, name);
    this.listeners.set(sessionId, (m, x) => p.on(m, x));
    await Promise.all([
      p.cdp("Page.enable"), p.cdp("Runtime.enable"), p.cdp("Network.enable"), p.cdp("Log.enable"),
      p.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile }),
      p.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }),
      p.cdp("Network.setBlockedURLs", { urls: ["*fonts.googleapis.com*", "*fonts.gstatic.com*"] }),
    ]);
    return p;
  }

  async stop() {
    try { await Promise.race([this.send("Browser.close"), sleep(2000)]); } catch { /* already gone */ }
    try { this.proc.kill(); } catch { /* already gone */ }
    await this.proc.status;
    // its helpers can still be writing for a moment
    for (let i = 0; i < 20; i++) {
      try { await Deno.remove(this.dir, { recursive: true }); return; } catch { await sleep(150); }
    }
  }
}

export class Page {
  problems: string[] = []; // uncaught errors, console errors and failed requests
  dialogs: string[] = [];
  offline = false;
  constructor(private chrome: Chrome, private session: string, public name: string) {}
  cdp(method: string, params: Any = {}) { return this.chrome.send(method, params, this.session); }

  on(method: string, x: Any) {
    if (method === "Runtime.exceptionThrown") {
      this.problems.push("script error: " + (x.exceptionDetails.exception?.description ?? x.exceptionDetails.text).split("\n").slice(0, 3).map((l: string) => l.trim().replace(/https?:\/\/[^/]+\/artifacts\//, "")).join(" "));
    } else if (method === "Runtime.consoleAPICalled" && x.type === "error") {
      this.problems.push("console error: " + x.args.map((a: Any) => a.value ?? a.description).join(" "));
    } else if (method === "Network.responseReceived" && x.response.status >= 400 && !x.response.url.endsWith("/favicon.ico")) {
      this.problems.push(`HTTP ${x.response.status} from ${new URL(x.response.url).pathname}`);
    } else if (method === "Page.javascriptDialogOpening") {
      this.dialogs.push(x.message);
      this.cdp("Page.handleJavaScriptDialog", { accept: true });
    }
  }

  // Runs an expression in the page and returns its value.
  async js<T = Any>(expression: string): Promise<T> {
    const r = await this.cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] ?? r.exceptionDetails.text);
    return r.result.value as T;
  }

  async goto(url: string) {
    await this.cdp("Page.navigate", { url });
    await this.until(`document.readyState === "complete" && location.href !== "about:blank"`, "the page to load");
  }

  text(): Promise<string> { return this.js("document.body.innerText"); }

  async until(condition: string, what: string, ms = 30000): Promise<void> {
    const end = Date.now() + ms;
    for (;;) {
      let ok = false;
      try { ok = !!(await this.js(condition)); } catch (e) { if (this.chrome.gone) throw e; /* else the page is changing */ }
      if (ok) return;
      if (Date.now() > end) throw new Error(`${this.name}: waited ${ms / 1000} s for ${what}`);
      await sleep(60);
    }
  }

  // One real click on the element an expression returns, at a fraction of its width.
  async click(element: string, what: string, at = 0.5) {
    const end = Date.now() + 15000;
    for (;;) {
      const p = await this.js<{ x: number; y: number; bad?: string }>(`(() => {
        const e = ${element};
        if (!e) return { bad: "it is not on the page" };
        if (e.disabled) return { bad: "it is switched off" };
        e.scrollIntoView({ block: "center", behavior: "instant" });
        const b = e.getBoundingClientRect(), x = b.left + b.width * ${at}, y = b.top + b.height / 2;
        const top = document.elementFromPoint(x, y);
        if (!top || !(e === top || e.contains(top) || top.contains(e))) return { bad: "something covers it or it is off the screen" };
        return { x, y };
      })()`);
      if (!p.bad) {
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
          await this.cdp("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
        }
        return;
      }
      if (Date.now() > end) throw new Error(`${this.name}: can't press ${what}: ${p.bad}`);
      await sleep(100);
    }
  }

  // A slow tap: the finger stays down while the page may redraw.
  async hold(element: string, ms: number) {
    const p = await this.js<{ x: number; y: number }>(`(() => { const b = ${element}.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await this.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
    await sleep(ms);
    await this.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
  }

  button(label: string) {
    return `[...document.querySelectorAll("button, a.btn")].find((b) => b.innerText.replace(/\\s+/g, " ").trim().startsWith(${JSON.stringify(label)}))`;
  }
  press(label: string) { return this.click(this.button(label), `"${label}"`); }

  // Types into a field, as a keyboard would.
  async type(selector: string, value: string, what: string) {
    await this.click(`document.querySelector(${JSON.stringify(selector)})`, what);
    await this.js(`document.querySelector(${JSON.stringify(selector)}).select()`);
    await this.cdp("Input.insertText", { text: value });
  }

  // Picks an option: a native list can't be clicked in headless Chrome, so set it and tell the page.
  async pick(element: string, value: string, what: string) {
    const ok = await this.js(`(() => { const e = ${element}; if (!e) return false; e.value = ${JSON.stringify(value)};
      if (e.value !== ${JSON.stringify(value)}) return false; e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    if (!ok) throw new Error(`${this.name}: can't pick ${value} for ${what}`);
  }

  // A finger scrolls the page: the browser cancels the touch instead of ending it.
  async scroll(by: number) {
    await this.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    await this.cdp("Input.synthesizeScrollGesture", { x: 190, y: 500, yDistance: by, gestureSourceType: "touch", speed: 2000 });
    await this.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  }

  async setOffline(offline: boolean) {
    this.offline = offline;
    await this.cdp("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }

  async shot(path: string) {
    const r = await this.cdp("Page.captureScreenshot", { format: "png" });
    await Deno.writeFile(path, Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)));
  }
}
