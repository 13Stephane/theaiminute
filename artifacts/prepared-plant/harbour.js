// The Prepared Plant: the wall's harbour look, and the print of it after 2040.
// Load after pp.js. It draws only what the wall already receives, so it can
// show nothing the plain look doesn't: no hidden lean, no pathway, no names of
// teams that were paid.
//
//   a building   one need; its area is the pool, so a grown market is a bigger building
//   lanterns     the public odds, lit out of six, until the need lands
//   dark         not landed
//   ivory        landed, and nobody was ready
//   gold         landed, and a team was ready; one reflection for each team
//
// Gold is kept for that last one. Nothing else in this look uses it.

const HB = { sky: "#022438", far: "#0A3042", farLine: "#164557", wall: "#15494B", shade: "#0F383D", roof: "#0B2B38", line: "#4C8486", quay: "#102638", wave: "#15494B", lamp: "#9CC3C4" };
const HB_W = 1920, HB_QUAY = 580, HB_WATER = 715, HB_SLOT = 296, HB_LEFT = 72, HB_SIZE = 1.12;
const HB_POOL = 43.5; // the largest pool there is: nitrogen, grown

const hbR = (x, y, w, h, f = HB.wall) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
const hbP = (d, f = HB.wall) => `<path d="${d}" fill="${f}"/>`;
const hbL = (d, w = 2, c = HB.line) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const hbWin = (x, y, w, h) => `<rect class="w" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
function hbGrid(x, y, cols, rows, dx, dy, w, h) {
  let s = "";
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s += hbWin(x + i * dx, y + j * dy, w, h);
  return s;
}

// Each building stands in a box 280 wide and 350 high, on the line y = 350.
const HB_BUILDINGS = {
  // grain silos, their elevator and a store
  food: () => [8, 62, 116].map((x) =>
      hbP(`M${x} 350V128Q${x + 25} 96 ${x + 50} 128V350Z`) + hbP(`M${x + 34} 350V113Q${x + 44} 117 ${x + 50} 128V350Z`, HB.shade) +
      hbL(`M${x} 350V128Q${x + 25} 96 ${x + 50} 128V350M${x} 168H${x + 50}M${x} 226H${x + 50}M${x} 284H${x + 50}`) + hbGrid(x + 13, 140, 1, 4, 0, 57, 14, 20)).join("") +
    hbR(170, 42, 40, 308) + hbR(196, 42, 14, 308, HB.shade) + hbP("M164 42L190 18L216 42Z", HB.roof) + hbL("M170 350V42M210 350V42M164 42L190 18L216 42ZM170 72L33 104M170 80L33 112") + hbGrid(178, 58, 1, 7, 0, 40, 12, 20) +
    hbP("M210 350V262L244 232L278 262V350Z") + hbL("M210 262L244 232L278 262V350") + hbGrid(220, 274, 3, 2, 18, 34, 11, 20),
  // ammonia: columns, a pressure sphere, a works with a stack
  nitrogen: () => hbP("M14 350V60Q28 40 42 60V350Z") + hbP("M32 350V50Q38 52 42 60V350Z", HB.shade) + hbP("M54 350V116Q66 98 78 116V350Z") + hbP("M70 350V106Q75 109 78 116V350Z", HB.shade) +
    hbL("M14 350V60Q28 40 42 60V350M54 350V116Q66 98 78 116V350M8 120H48M8 200H48M8 280H48M48 170H84M48 250H84M42 84H98V250M78 140H98") + hbGrid(20, 74, 1, 7, 0, 38, 9, 16) + hbGrid(59, 130, 1, 5, 0, 42, 8, 16) +
    `<circle cx="126" cy="284" r="42" fill="${HB.wall}" stroke="${HB.line}" stroke-width="2"/>` + hbP("M126 242A42 42 0 0 1 126 326A62 62 0 0 0 126 242Z", HB.shade) + hbL("M94 312V350M126 326V350M158 312V350M84 284Q126 298 168 284") + hbGrid(102, 262, 3, 1, 19, 0, 10, 14) +
    hbR(238, 14, 22, 200) + hbR(251, 14, 9, 200, HB.shade) + hbL("M238 214V14H260V214M238 40H260M238 52H260") + hbGrid(242, 66, 1, 4, 0, 36, 7, 14) +
    hbP("M174 350V214L200 192V214L226 192V214L252 192V214H278V350Z") + hbL("M174 350V214L200 192V214L226 192V214L252 192V214H278V350") + hbGrid(184, 230, 5, 3, 19, 38, 11, 24),
  // a hospital
  pandemic: () => hbR(4, 180, 92, 170) + hbR(184, 180, 92, 170, HB.shade) + hbR(92, 66, 96, 284) + hbR(166, 66, 22, 284, HB.shade) + hbR(86, 56, 108, 12, HB.roof) + hbR(0, 172, 92, 10, HB.roof) + hbR(188, 172, 92, 10, HB.roof) +
    hbL("M4 350V180M276 350V180M92 350V66M188 350V66M86 56H194M0 172H92M188 172H280M140 56V26M128 34H152") +
    `<path class="w" d="M132 84h16v14h14v16h-14v14h-16v-14h-14v-16h14Z"/>` + hbGrid(103, 142, 4, 4, 20, 38, 12, 22) + hbGrid(15, 196, 4, 3, 20, 42, 12, 24) + hbGrid(199, 196, 4, 3, 20, 42, 12, 24) + hbP("M118 350V310Q140 292 162 310V350Z", HB.roof) + hbGrid(126, 316, 2, 1, 16, 0, 12, 34),
  // an old apothecary house and a hall of fermenters
  medicines: () => hbP("M8 350V120H20V98H32V76H44V54H76V76H88V98H100V120H112V350Z") + hbP("M92 350V98H100V120H112V350Z", HB.shade) + hbL("M8 350V120H20V98H32V76H44V54H76V76H88V98H100V120H112V350M8 128H112") + hbGrid(50, 70, 1, 1, 0, 0, 20, 30) + hbGrid(20, 142, 4, 4, 22, 50, 13, 32) +
    hbP("M112 350V196Q196 118 278 196V350Z") + hbP("M250 350V175Q266 183 278 196V350Z", HB.shade) + hbL("M112 196Q196 118 278 196V350M112 206H278") +
    [128, 177, 226].map((x) => `<path class="w" d="M${x} 330V244Q${x + 18} 220 ${x + 36} 244V330Q${x + 18} 344 ${x} 330Z"/>` + hbL(`M${x + 18} 232V214M${x} 268H${x + 36}M${x} 300H${x + 36}`, 3, HB.shade)).join(""),
  // a control tower, a hangar and the tail of an aircraft
  aviation: () => hbP("M46 350L54 104H86L94 350Z") + hbP("M76 350V104H86L94 350Z", HB.shade) + hbP("M26 104L14 48H126L114 104Z") + hbR(22, 36, 96, 12, HB.roof) + hbL("M46 350L54 104M86 104L94 350M26 104L14 48H126L114 104ZM22 48V36H118V48M70 36V6M58 16H82") + hbGrid(27, 60, 5, 1, 18, 0, 13, 28) + hbGrid(62, 126, 1, 5, 0, 44, 15, 22) +
    hbP("M104 350V250Q190 160 278 250V350Z") + hbP("M250 350V227Q266 237 278 250V350Z", HB.shade) + hbL("M104 350V250Q190 160 278 250V350M120 350V262H262V350") + hbGrid(130, 272, 6, 1, 21, 0, 15, 28) + hbGrid(130, 310, 6, 1, 21, 0, 15, 40) + hbP("M196 350L236 298H256L248 350Z", HB.roof) + hbL("M196 350L236 298H256L248 350"),
  // a polder mill and its pump house
  water: () => hbP("M92 350L112 146H168L188 350Z") + hbP("M158 350L152 146H168L188 350Z", HB.shade) + hbP("M106 146Q140 92 174 146Z", HB.roof) + hbL("M92 350L112 146H168L188 350M106 146Q140 92 174 146ZM74 262H206M82 262L96 290M198 262L184 290") + hbGrid(122, 166, 2, 2, 20, 42, 12, 24) + hbGrid(118, 278, 2, 1, 26, 0, 14, 30) +
    hbP("M204 350V288L241 262L278 288V350Z") + hbL("M204 350V288L241 262L278 288V350") + hbGrid(216, 300, 3, 1, 18, 0, 11, 26) +
    `<g transform="rotate(24 140 128)">` + [0, 90, 180, 270].map((a) => `<g transform="rotate(${a} 140 128)">` + hbL("M140 128V6", 5) + hbL("M140 12H162V108H140M140 36H162M140 60H162M140 84H162") + "</g>").join("") + `</g><circle cx="140" cy="128" r="8" fill="${HB.line}"/>`,
};

// The far bank never changes: canal houses, a tower, port cranes, turbines. All dark.
const HB_FAR = (() => {
  let k = 7, x = -10, s = hbP(`M0 ${HB_QUAY}V520Q260 470 560 512T1180 500T1920 508V${HB_QUAY}Z`, "#06293B");
  const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
  while (x < HB_W) {
    const w = 34 + rnd() * 26, h = 74 + rnd() * 66, top = HB_QUAY - h, m = x + w / 2, kind = Math.floor(rnd() * 3);
    const gable = kind === 0 ? `L${m} ${top - 24}` : kind === 1 ? `V${top - 9}H${x + w * .25}V${top - 18}H${x + w * .75}V${top - 9}H${x + w}` : `Q${x + w * .3} ${top - 4} ${x + w * .34} ${top - 22}H${x + w * .66}Q${x + w * .7} ${top - 4} ${x + w} ${top}`;
    s += `<path d="M${x} ${HB_QUAY}V${top}${gable}L${x + w} ${top}V${HB_QUAY}Z" fill="${HB.far}" stroke="${HB.farLine}" stroke-width="1.5"/>`;
    x += w;
  }
  s += `<path d="M936 ${HB_QUAY}V408H944V372H950V340L960 286L970 340V372H976V408H984V${HB_QUAY}Z" fill="${HB.far}" stroke="${HB.farLine}" stroke-width="1.5"/>`;
  for (const c of [14, 330]) s += hbL(`M${c} 580V410M${c + 44} 580V410M${c - 8} 410H${c + 118}M${c + 22} 410V372L${c + 112} 410M${c + 22} 372L${c - 8} 410M${c} 500L${c + 44} 440M${c + 92} 410V452`, 4, HB.farLine);
  for (const [c, h] of [[1566, 190], [1850, 220]]) {
    s += hbL(`M${c} 580V${580 - h}`, 5, HB.farLine);
    for (const a of [10, 130, 250]) s += `<path d="M${c} ${580 - h}l-4 -18l4 -52l4 52Z" fill="${HB.farLine}" transform="rotate(${a} ${c} ${580 - h})"/>`;
  }
  let stars = "", waves = "";
  for (let i = 0; i < 70; i++) stars += `<circle cx="${Math.round(rnd() * HB_W)}" cy="${Math.round(rnd() * 330)}" r="${(0.8 + rnd() * 1.3).toFixed(1)}"/>`;
  for (let i = 0; i < 90; i++) { const wx = Math.round(rnd() * HB_W), wy = Math.round(HB_WATER + 8 + rnd() * 78); waves += `M${wx} ${wy}h${Math.round(20 + rnd() * 70)}`; }
  return { town: s, stars: `<g fill="#FAF6EC" opacity=".35">${stars}</g>`, waves: hbL(waves, 2, HB.wave) };
})();

const hbLit = (n) => !n.landed ? "dark" : n.ready ? "gold" : "pale";

// was: how each building was lit before, so a building that has just landed lights up in view.
function harbourScene(needs, { was = {}, odds = true, faint = false, height = 1080, from = 0, label = "" } = {}) {
  const at = (i) => HB_LEFT + i * HB_SLOT + HB_SLOT / 2;
  return `<svg class="scene" viewBox="0 ${from} ${HB_W} ${height}" role="img" aria-label="${esc(label)}">
    <defs><radialGradient id="hbGlow"><stop offset="0" stop-color="#F3BF66" stop-opacity=".42"/><stop offset="1" stop-color="#F3BF66" stop-opacity="0"/></radialGradient></defs>
    <rect width="${HB_W}" height="1080" fill="${HB.sky}"/>${HB_FAR.stars}${HB_FAR.town}
    ${needs.map((n, i) => {
      const k = HB_SIZE * Math.sqrt(Math.min(n.pool, HB_POOL) / HB_POOL), lit = hbLit(n), draw = HB_BUILDINGS[n.id];
      return `<g${faint && n.quiet ? ' opacity=".45"' : ""}><g class="b ${was[n.id] || lit}" data-need="${esc(n.id)}" data-lit="${lit}"><ellipse class="glow" cx="${at(i)}" cy="${HB_QUAY - 150 * k}" rx="${240 * k}" ry="${230 * k}" fill="url(#hbGlow)"/>
        <g transform="translate(${at(i) - 140 * k} ${HB_QUAY - 350 * k}) scale(${k})">${draw ? draw() : hbR(40, 60, 200, 290) + hbGrid(60, 90, 5, 6, 34, 42, 20, 26)}</g></g></g>`;
    }).join("")}
    <rect y="${HB_QUAY}" width="${HB_W}" height="${HB_WATER - HB_QUAY}" fill="${HB.quay}"/><path d="M0 ${HB_QUAY}H${HB_W}M0 ${HB_WATER}H${HB_W}" stroke="${HB.line}" stroke-width="3"/>
    ${odds ? needs.map((n, i) => n.landed ? "" : `<g class="lamps"${faint && n.quiet ? ' opacity=".45"' : ""}>${[0, 1, 2, 3, 4, 5].map((j) => { const x = at(i) - 75 + j * 30, on = j < n.odds; return `<path d="M${x} ${HB_QUAY}V${HB_QUAY - 22}" stroke="${HB.lamp}" stroke-width="3"/><circle cx="${x}" cy="${HB_QUAY - 28}" r="8" fill="${on ? HB.lamp : HB.sky}" stroke="${HB.lamp}" stroke-width="2.5"/>`; }).join("")}</g>`).join("") : ""}
    ${HB_FAR.waves}
    ${needs.map((n, i) => {
      const c = n.landed ? Math.min(6, n.ready) : 0;
      return c ? `<g class="b ${was[n.id] || hbLit(n)}" data-lit="gold">${Array.from({ length: c }, (_, t) => {
        const x = at(i) + (t - (c - 1) / 2) * 44;
        return [0, 1, 2, 3, 4, 5].map((j) => `<rect class="r" x="${x - (17 - j * 2) + (j % 2 ? 4 : -4)}" y="${HB_WATER + 10 + j * 13}" width="${34 - j * 4}" height="5" rx="2.5"/>`).join("");
      }).join("")}</g>` : "";
    }).join("")}
    ${label && height < 1080 ? needs.map((n, i) => `<text x="${at(i)}" y="634" class="pn">${esc(n.name)}</text><text x="${at(i)}" y="676" class="pt">${n.landed ? n.landed + ", " + harbourReady(n).toLowerCase() : "Did not land"}</text>`).join("") : ""}
  </svg>`;
}
// The next frame, so the lights change in view.
function harbourLight(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => { for (const g of root.querySelectorAll(".b[data-lit]")) g.setAttribute("class", "b " + g.dataset.lit); }));
}

const harbourReady = (n) => n.ready ? WORDS[n.ready] + (n.ready === 1 ? " team ready" : " teams ready") : "Nobody ready";
const NUMBER = (n) => WORDS[n] || String(n);
// "Two needs landed. Teams were ready for one."
function harbourSays(landed) {
  if (!landed.length) return "Nothing landed.";
  const k = landed.filter((n) => n.ready).length, all = k === landed.length;
  return `${NUMBER(landed.length)} ${landed.length === 1 ? "need" : "needs"} landed. ` +
    (k === 0 ? "Nobody was ready." : landed.length === 1 ? "The room was ready." : all ? "The room was ready for " + (k === 2 ? "both." : "all of them.") : `The room was ready for ${NUMBER(k).toLowerCase()}.`);
}

function harbourLabel(n) {
  const c = S.recap, hit = c && c.landed.find((x) => x.id === n.id), late = c && c.late.find((x) => x.name === n.name);
  let l, p;
  if (S.final) { l = n.landed ? "Landed " + n.landed : "Not landed by 2037"; p = n.landed ? harbourReady(n) : ""; }
  else if (hit) { l = "Landed " + c.year; p = hit.paid ? teamsPaid(hit.paid) + " ready and paid" : "Nobody was ready"; }
  else if (late) { l = "Landed " + n.landed; p = teamsPaid(late.paid) + " paid late"; }
  else if (n.landed) { l = "Landed " + n.landed; p = harbourReady(n); }
  else if (c) { l = "Still to come"; p = ""; }
  else { l = `Not yet · ${n.odds} in 6`; p = `Pool ${n.pool}${n.grown ? " (grown)" : ""} · ${n.holder || "no holder"}`; }
  return `<div class="lab${c && !hit ? " quiet" : ""}${n.quiet && !S.final ? " minor" : ""}"><b>${esc(n.name)}</b><span>${esc(l)}</span><span class="p">${esc(p)}</span>${n.quiet && !S.final ? '<span class="p">No table starts here</span>' : ""}</div>`;
}

function harbourMoves() {
  return S.moves.length ? `<div class="mv">${S.moves.map((m) => `<div>${esc(m)}</div>`).join("")}</div>` : `<div class="mv one"><div>${S.room.phase === "plan" ? "Teams are planning." : S.recap ? "No public moves this round." : "Nothing public yet."}</div></div>`;
}
// Shows the moves that fit, in smaller type if need be, and counts the rest. Columns that run out of room spill sideways.
function harbourFit(root) {
  const el = root.querySelector(".mv:not(.one)");
  if (!el) return;
  if (el.scrollWidth > el.clientWidth + 1) el.classList.add("small");
  const items = [...el.children];
  for (let keep = items.length - 1; el.scrollWidth > el.clientWidth + 1 && keep > 0; keep--) {
    el.replaceChildren(...items.slice(0, keep), Object.assign(document.createElement("div"), { textContent: `And ${items.length - keep} more` }));
  }
}
const hbIcons = (n, of, on, off, w) => `<svg width="${of * (w + 10)}" height="38" aria-hidden="true">${Array.from({ length: of }, (_, i) => `<g transform="translate(${i * (w + 10)} 0)">${i < n ? on : off}</g>`).join("")}</svg>`;
const HB_BARGE = (full) => `<path d="M2 22H70L62 36H10Z" fill="${full ? "#FAF6EC" : "none"}" stroke="#FAF6EC" stroke-width="2"/>` + (full ? `<path d="M12 20Q24 4 36 20ZM36 20Q48 4 60 20Z" fill="#FAF6EC"/>` : "");
const HB_PLANT = (full) => `<path d="M2 36V16L14 8V16L26 8V16L38 8V36Z" fill="${full ? "#FAF6EC" : "none"}" stroke="#FAF6EC" stroke-width="2" stroke-linejoin="round"/>`;
const HB_CRATE = (full) => `<path d="M2 12H38V36H2ZM2 24H38M20 12V36" fill="${full ? "#FAF6EC" : "none"}" stroke="${full ? HB.sky : "#FAF6EC"}" stroke-width="2"/>`;

function harbourBottom() {
  const f = S.feedstock, R = S.rentals, n = S.final ? S.final.results.length : 0;
  if (S.final) {
    return `<div class="res" id="final"><div class="h">Value created, in tokens<span>Why your table got its result is on your phone.</span></div><div class="cards${n > 4 ? " many" : ""}" style="grid-template-columns:repeat(${n > 4 ? Math.ceil(n / 2) : n},minmax(0,1fr))">
      ${S.final.results.map((x) => `<div class="card2${x.ok ? " ok" : ""}"><span class="nm2"><b>${esc(x.name)}</b><span>${x.ok ? "Succeeded" : "Did not succeed"}</span></span><b>${tok(x.value)}</b></div>`).join("")}</div></div>`;
  }
  if (S.recap) {
    const p = S.pause;
    return `<div style="flex:1.1"><div class="h">What the room saw</div>${harbourMoves()}</div>${p ? `<div class="ask" id="pause"><div class="h">At your table<span class="clock pauseLeft">${pauseLeft(p)}</span></div><ol>${p.questions.map((q) => `<li>${esc(q)}</li>`).join("")}</ol></div>` : ""}`;
  }
  return `<div style="flex:1.55"><div class="h">On the wall ${S.movesYear && S.movesYear !== S.year ? "in " + S.movesYear : "this round"}</div>${harbourMoves()}</div>
    <div style="flex:1"><div class="h">Crop-fed plants</div><div role="img" aria-label="${f.users} of ${f.threshold} crop-fed plants before everyone pays">${hbIcons(f.users, Math.max(f.threshold, f.users), HB_BARGE(true), HB_BARGE(false), 72)}</div>
      <div class="s">${f.users >= f.threshold ? "Every crop-fed plant pays each round." : "At " + f.threshold + ", every one pays each round."}</div>
      <div class="s slots">${hbIcons(R.S.used, R.S.slots, HB_PLANT(true), HB_PLANT(false), 40)}<span>Rented plants</span></div><div class="s slots">${hbIcons(R.C.used, R.C.slots, HB_CRATE(true), HB_CRATE(false), 40)}<span>Rented channels</span></div></div>
    <div style="flex:.95"><div class="h">How to read it</div><div class="s">Bigger building, bigger pool. Lit lanterns: odds in 6. Ivory: nobody was ready. Gold: a team was.</div><div class="odds">${esc(S.lean)}</div></div>`;
}

function harbourView(was) {
  const r = S.room, c = S.recap;
  const label = r.phase === "setup" ? "Before 2029" : r.phase === "done" ? "The 2040 reckoning" : "Round " + r.round + " of 3";
  const lock = r.phase === "plan" ? left(S.deadline) : null, f = S.final;
  const says = f ? (f.won === 0 ? "No team succeeded" : f.won === f.results.length ? "Every team succeeded" : f.won + " of " + f.results.length + " teams succeeded") : c ? harbourSays(S.needs.filter((n) => n.landed === c.year)) : "";
  return `<div id="fit" class="harbour"><div id="stage">${harbourScene(S.needs, { was, odds: !c && !f, faint: !f, label: "A harbour at night. " + S.needs.map((n) => `${n.name}: ${n.landed ? "landed, " + harbourReady(n).toLowerCase() : "not landed"}`).join(". ") })}
    <div class="top"><div style="flex:none"><span class="kicker">The Prepared Plant · ${esc(label)}${c ? " · what happened" : ""}</span><div class="yr"><span class="year">${r.phase === "setup" ? "2029" : S.year}</span>${says ? `<span class="says">${esc(says)}</span>` : ""}</div></div>
      ${lock ? `<div class="lock"><div class="kicker">Plan · locks in</div><div class="clock" id="clock">${lock}</div></div>` : ""}
      ${f ? `<div class="ev">${esc(f.means)}</div>` : S.event && r.phase !== "done" ? `<div class="ev"><b>${esc(S.event.title)}.</b> ${esc(S.event.text)}</div>` : ""}</div>
    <div class="labs">${S.needs.map(harbourLabel).join("")}</div>
    <div class="low">${harbourBottom()}</div>
    <div class="room"><span class="nm">${esc(r.name)}</span><span style="flex:none">Room code <b>${esc(codes.code.toUpperCase())}</b></span><span class="acts">${f ? `<button type="button" onclick="window.print()">Print the harbour</button>` : ""}<button type="button" onclick="setLook('plain')">Plain look</button><button type="button" onclick="changeRoom()">Change room</button></span></div>
  </div></div>`;
}

// One A4 page, landscape, for the room to keep. It names no team.
function harbourPrint() {
  const hit = S.needs.filter((n) => n.landed);
  return `<div class="sheet">${harbourScene(S.needs, { odds: false, from: 25, height: 785, label: "The room's harbour in 2040" })}
    <div class="foot"><div><div class="t">What this room was ready for</div><div class="u">${esc(S.room.name)}, 2029 to 2040. ${esc(harbourSays(hit))}</div></div>
    <div class="key"><span><i style="background:#F3BF66"></i>Landed, and a team was ready</span><span><i style="background:#FAF6EC"></i>Landed, and nobody was ready</span><span><i style="background:#022438"></i>Did not land</span></div></div><div class="by">The Prepared Plant</div></div>`;
}
