// What the form and the facilitator's page share. Each page sets API_URL first.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DID = [["yes", "Yes"], ["part", "In part"], ["not_yet", "Not yet"], ["no", "No, and I don't plan to"]];
const day = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
async function api(headers, method, path, body) {
  let r;
  try {
    r = await fetch(API_URL.replace(/\/+$/, "") + path, { method, cache: "no-store", headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error("You are offline. What you wrote is still here. Try again."); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error((j && j.error) || "The server did not answer. Try again."), { status: r.status });
  return j;
}
// Runs an action once, with its button switched off, and shows what went wrong beside it.
async function run(button, fn) {
  const box = $("#err");
  if (box) box.textContent = "";
  button.disabled = true;
  try { await fn(); } catch (e) { const b = $("#err"); if (b) b.textContent = e.message; } finally { button.disabled = false; }
}
