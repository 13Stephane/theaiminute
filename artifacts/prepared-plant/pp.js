// The Prepared Plant: what team.html, console.html and wall.html share. Each
// page sets API_URL before loading this file. Every rule and every number
// comes from the server; this file only talks to it and formats.

const BUILD = "pp-0.6"; // raise it with BUILD in supabase/functions/prepared-plant/handler.ts
const POLL_MS = 3000;
const FAM = { build: "var(--build)", learn: "var(--learn)", deal: "var(--deal)", steer: "var(--steer)", pivot: "var(--pivot)" };
const SEAT_NAMES = { tech: "Technology", ops: "Operations", market: "Market and policy", finance: "Finance" };
const COMP_NAMES = { P: "Product", S: "Plant", A: "Approval", C: "Channel" };

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem("pp." + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("pp." + k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem("pp." + k); } catch { /* private mode */ } },
};

// codes: {code, team?}
async function api(codes, method, path, body) {
  let r;
  try {
    r = await fetch(API_URL.replace(/\/+$/, "") + path, {
      method,
      headers: { "content-type": "application/json", "x-code": codes.code || "", "x-team": codes.team || "" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    const e = new Error("You are offline. Retrying.");
    e.code = "network";
    throw e;
  }
  let j = null;
  try { j = await r.json(); } catch { /* empty */ }
  if (!r.ok) {
    const e = new Error((j && j.error) || "HTTP " + r.status);
    e.status = r.status;
    e.body = j;
    throw e;
  }
  return j;
}

// Polls while the page is visible; fn returns a promise.
function poll(fn) {
  let t = null;
  const tick = () => { if (document.visibilityState === "visible") fn(); };
  t = setInterval(tick, POLL_MS);
  document.addEventListener("visibilitychange", tick);
  return () => clearInterval(t);
}

function left(deadline, now = Date.now()) {
  if (!deadline) return null;
  const s = Math.max(0, Math.round((new Date(deadline).getTime() - now) / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// The time left in the pause between rounds, on every page that shows it.
const pauseLeft = (p) => { const t = left(p.until); return t === "0:00" ? "Time is up" : t; };

function toast(msg, bad) {
  let t = $("#toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    t.className = "toast";
    t.setAttribute("role", "status");
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = "toast"), 3200);
}

const tok = (n) => (Math.round(n * 100) / 100).toString();
const dots = (n) => '<span class="dots" aria-hidden="true">' + "<i></i>".repeat(Math.max(0, Math.min(14, Math.floor(n)))) + "</span>";

function deviceId() {
  let d = store.get("device");
  if (!d) {
    d = Math.random().toString(36).slice(2, 10);
    store.set("device", d);
  }
  return d;
}

// The six phase chips on the console and the team screen.
function phaseOf(room) {
  if (room.phase === "setup") return "Setup";
  if (room.phase === "plan") return "Plan";
  if (room.phase === "locked") return "Locked";
  if (room.phase === "done") return "2040";
  if (room.phase === "resolved") return "Slips out";
  const s = room.next;
  return s === "shocks" ? "Shocks" : ["upkeep", "grants", "strings"].includes(s) ? "Upkeep" : "Resolve";
}
