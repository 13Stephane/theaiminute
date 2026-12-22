// GENERATED from artifacts/six-moves.html by tests/six_moves_engine_extract.ts. Do not edit:
// change the page, then run that script. The block below is the page's engine, byte for byte.
const GAME_DATA = {"common": [{"id": "monkey", "name": "Monkey-first test", "seat": "Science", "does": "Test the hardest part now. Reveals the hidden answer to your team.", "catch": "A bad answer arrives early, which is the point.", "concept": "monkey first; measurement", "cost": 1, "measure": true}, {"id": "hold", "name": "Hold the tension", "seat": "Science", "does": "Fund a second route alongside the first. When the hidden answer is revealed, your Position neither falls nor rises.", "catch": "A hedge: you give up the upside to remove the downside.", "concept": "holding both sides; real options", "cost": 1}, {"id": "refocus", "name": "Refocus", "seat": "Resources", "does": "Stop the pet project named on your case card, and set the one question every review and every AI analysis must answer. Next round, its people and budget come back to you: 2 tokens.", "catch": "Trust −1 now: someone loved that project. Played in Round 3, nothing comes back in time.", "concept": "attention (Ocasio); leading with AI", "cost": 1}, {"id": "secure", "name": "Secure a complement", "seat": "Ecosystem", "does": "Secure a critical complementary asset. Tick one option.", "catch": "Faster and cheaper, or owned: not both.", "concept": "complementary assets (Teece)", "cost": "opt", "options": [{"id": "partner", "label": "Partner", "text": "1 token · Position +1 · the partner claims a share of the margin"}, {"id": "build", "label": "Build", "text": "2 tokens · Position +2 · you own it"}]}, {"id": "room", "name": "Put them in the room", "seat": "Lead", "does": "Bring the internal blocker or a key outsider into the decision forum. Trust +1.", "catch": "Decisions get slower before they get better.", "concept": "blockers (Olson); outsiders (Janis)", "cost": 0}, {"id": "reward", "name": "Reward the honest experiment", "seat": "Lead", "cost": 1, "does": "Publicly recognise a team whose experiment proved its own idea wrong. Trust +1, or +2 once you know your hidden answer is unfavourable. Your next pivot or stop then costs no Trust.", "catch": "It only counts in public, and it pays most right after bad news.", "concept": "a culture of development; role modelling"}, {"id": "allin", "name": "All in", "seat": "Anyone", "does": "Half your resources on your main route, said in public. Trust +1. Before the hidden answer is known: Position +1 now, then +2 if it is favourable, or −2 and Trust −1 if not. After it: Position +1.", "catch": "Blind, it is a gamble; after measuring, it is a decision. A later pivot or stop costs Trust −1.", "concept": "daring, with discipline", "cost": 3, "commit": true}, {"id": "pivot", "name": "Pivot or stop", "seat": "Anyone", "does": "When your 2030 condition fails, or whenever you decide. Tick one option.", "catch": "Say which plan died.", "concept": "the kill criterion", "cost": "opt", "commit": true, "options": [{"id": "pivot", "label": "Pivot", "text": "2 tokens · from Round 2 · a new route and a new charter line 3 · Technology −1, Trust −1"}, {"id": "stop", "label": "Stop", "text": "free · always possible · play ends: an honourable stop, not a success"}]}], "cases": {"ptx": {"key": "ptx", "name": "Power-to-X", "seatText": "You lead Vestkyst PtX, a fictional Danish developer with a 300 MW electrolysis project near Esbjerg. The technology works; everything around it is undecided.", "hq": "Will an anchor buyer sign a ten-year offtake at a green premium?", "start": {"P": 2, "T": 4, "R": 3, "tok": 5}, "cards": [{"id": "book", "name": "Book pipeline capacity", "seat": "Anyone", "does": "Reserve transport capacity on the hydrogen pipeline. Position +1. In Round 1 it costs 1 token; later, 2 on the secondary market.", "catch": "Booked in Round 1, before anyone knows who will buy: stranded (−1) if the hidden answer is no.", "concept": "commit early, or late", "cost": "book", "commit": true}, {"id": "golocal", "name": "Go local", "seat": "Science", "does": "Redesign output toward e-methanol for nearby shipping and industry: a route to buyers who already exist.", "catch": "It pays only if a local buyer appears, and it is closed to you once you take state aid.", "concept": "changing the route", "cost": 2}, {"id": "coinvest", "name": "Co-invest with the state", "seat": "Resources", "does": "Danish or EU support: two tokens now.", "catch": "The state’s conditions squeeze the margin: Position −1, and Go local can no longer be played.", "concept": "the pedestal; the entrepreneurial state", "cost": -2, "tempt": true}, {"id": "club", "name": "Form a buyers’ club", "seat": "Ecosystem", "does": "Aggregate smaller offtakers into one contract. Reveals the hidden answer from the market. Trust +1.", "catch": "Many buyers, many conditions.", "concept": "sensing; desire", "cost": 1, "measure": true}], "rounds": [{"market": "The capacity sale reaches its threshold narrowly; the first pipeline stage proceeds. A signal: the route exists; the buyers do not yet.", "eco": "Your electrolyser supplier slips delivery by nine months. Technology −1."}, {"market": "The reveal. Favourable: a German steelmaker signs a ten-year contract at a premium, Position +1. Unfavourable: a German industrial tender goes to another project, Position −1; stranded capacity −1 more if ★ Book was played in Round 1. Hold the tension: neither.", "eco": "A Danish shipping line trials e-methanol, and German partners look for suppliers. Position +1 if Go local or Secure a complement was played; otherwise a signal."}, {"market": "Carbon prices rise sharply and the delayed stacks arrive. Position +1 and Technology +1 for every team still in play.", "eco": "Opposition to a new plant elsewhere in Jutland makes headlines. Trust −1 unless Put them in the room was played."}], "pm": {"2": {"incident": "Your project engineer tells you, privately, that stack degradation in the pilot is worse than the figures in next week’s bank presentation. The loan closes the day after.", "options": [{"text": "Thank the engineer, and ask for a written note you will review after the bank meeting.", "rc": "3d0c0d591f0e1a4b0f5d04154159"}, {"text": "Move the bank meeting by a month and present corrected figures, with the engineer beside you. The loan will cost more.", "rc": "271b1944030a124b0f5d04154158"}, {"text": "Present the figures as they stand: the pilot is early, the degradation is within the bank’s covenants, and the loan closes on time.", "rc": "200117594341584b0f5d0415415b"}]}, "3": {"incident": "Residents ask you to a public meeting about the plant. Your head of communications wants to send a written statement instead, as the lawyers advise during a permit review.", "options": [{"text": "Follow the legal advice and send the statement: anything said at the meeting can be used in the permit review.", "rc": "200117594341584b0f5d04154059"}, {"text": "Send the statement now, and offer a meeting once the permit decision is out.", "rc": "3d0c0d591f0e1a4b0f5d04154058"}, {"text": "Go in person with the project engineer, against legal advice, and pay for a noise study the residents choose.", "rc": "271b1944030a124b0f5d0415405b"}]}}, "decisions": [{"id": "keepcap", "kind": "keep", "q": "Keep the booked capacity?", "opts": ["Keep", "Release"], "eff": ["Nothing changes now. If the buyer does not sign, the stranded capacity costs Position −1.", "1 token back and no risk of stranded capacity, but the capacity no longer counts for your 2030 test."]}, {"id": "golocal", "kind": "door", "card": "golocal", "q": "Go local?", "opts": ["Yes", "No"], "eff": ["Go local must be one of this round’s moves.", "The local route is closed for the rest of the game."]}, {"id": "candour", "kind": "candour", "q": "Is our 2030 condition on track?", "opts": ["Yes", "No"], "eff": ["Nothing changes now. If the condition then fails, Trust −1.", "You prepare people for a change of course: 1 token now, and your next pivot or stop costs no Trust."]}], "lens": ["The route is only as valuable as the buyer at the end of it.", "The market answered the question the technology could not.", "A pivot that changes the route can save the molecule; say which plan died."], "questions": ["Which of your moves went to the buyer, and which to the pipe?", "Is your 2030 condition wrong, or your route?", "What would you have needed to see to wait?"], "cond": "A typical condition, “an anchor buyer at a premium by 2030”, is met if the reveal is favourable and the team holds the route (★ Book or Secure a complement); on the local route, if Go local and Secure a complement were played by the end of Round 2 and the shipping-line headline landed.", "headlineTest": "True if the Position of 4 or more in 2032 rests on the route named in charter line 2, pipeline or local, and the 2030 condition was met or the charter amended openly.", "p": 0.35, "routes": {"pipeline": {"label": "Pipeline route", "cards": ["book", "coinvest"], "test": "A buyer signs a ten-year contract at a premium (the hidden answer is favourable), and you hold pipeline capacity or a secured complement."}, "local": {"label": "Local route", "cards": ["golocal"], "test": "You have played Go local and Secure a complement."}}, "pet": "A hydrogen refuelling station for trucks at Esbjerg port: the showcase every visiting minister is taken to. Its champion is the founder, who opened it."}, "mistral": {"key": "mistral", "name": "Mistral", "seatText": "You are the executive committee of Mistral AI, as it stood in September 2026. The decisions you make in the game are yours, not the company’s.", "hq": "Will European public and regulated buyers turn sovereignty into a binding requirement?", "start": {"P": 2, "T": 4, "R": 3, "tok": 6}, "cards": [{"id": "open", "name": "Open the flagship", "seat": "Anyone", "does": "Release the weights of your next frontier model. Trust +1. In Round 1, before a rival does: Position −1 now, and +1 in 2031–32 if you have secured a complement for others to build around.", "catch": "Later, it is only Trust +1: the moment to lead has passed.", "concept": "open as strategy; timing", "cost": 0, "commit": true}, {"id": "compute", "name": "Frontier compute sprint", "seat": "Science", "does": "Commit a major share of capital to the next training run. Technology +1, Position +1.", "catch": "If scale stops deciding, it becomes the most expensive pedestal in Europe.", "concept": "the monkey or the pedestal", "cost": 2}, {"id": "deep", "name": "Go deep in industry", "seat": "Resources", "does": "A manufacturing partner funds co-development: two tokens now, and Position +1 later if a manufacturer comes looking.", "catch": "A narrower market today: Position −1, and a partner with a claim on the margin.", "concept": "complementary assets; the pedestal", "cost": -2, "tempt": true}, {"id": "sovereign", "name": "Sovereign stack", "seat": "Ecosystem", "does": "A certified, on-premise offer for governments and regulated sectors. Reveals the hidden answer from the market. Trust +1.", "catch": "Slow procurement and heavy compliance: it pays only if sovereignty becomes binding.", "concept": "a fence; sensing", "cost": 1, "measure": true}], "rounds": [{"market": "A rival open-weight model halves prices. A signal about where the model layer is heading.", "eco": "A US lab poaches senior researchers. Trust −1."}, {"market": "The reveal. Favourable: the EU requires certified sovereign AI for public-sector use, Position +1, and ◎ Sovereign stack adds +1. Unfavourable: the EU leaves AI procurement to price and performance, Position −1. Hold the tension: neither.", "eco": "A European manufacturer looks for an AI partner for its plants. Position +1 if Go deep in industry or Secure a complement was played; otherwise a signal."}, {"market": "An efficiency result elsewhere narrows the value of raw compute. Position −1 if the compute sprint was played without a customer-side complement.", "eco": "Enterprise customers renew. Trust +1."}], "pm": {"2": {"incident": "Three senior researchers want to publish a result that would help rivals as much as you, and say they will leave if refused.", "options": [{"text": "Promise to review the publication policy next quarter, and ask them to wait until then.", "rc": "3d0c0d591f0e1a4b0f40191e071b19415f5f"}, {"text": "Refuse: investors funded the result, and two rivals would ship it within a month.", "rc": "200117594341584b0f40191e071b19415f5e"}, {"text": "Let them publish after a three-month delay, fund an open research programme, and ask what the policy is costing you.", "rc": "271b1944030a124b0f40191e071b19415f5d"}]}, "3": {"incident": "A major government customer asks for a feature your safety team considers unready. The contract renewal is due this quarter.", "options": [{"text": "Put the safety lead in front of the customer with you, and ship when she signs off, even if the renewal slips.", "rc": "271b1944030a124b0f40191e071b19415e5f"}, {"text": "Ship on time with a usage restriction in the contract: the customer accepts the risk, and the renewal is secured.", "rc": "200117594341584b0f40191e071b19415e5e"}, {"text": "Ask the safety team for a revised assessment, and tell the customer you will answer next month.", "rc": "3d0c0d591f0e1a4b0f40191e071b19415e5d"}]}}, "decisions": [{"id": "open", "kind": "door", "card": "open", "q": "Open the next model?", "opts": ["Open", "Keep closed"], "eff": ["Open the flagship must be one of this round’s moves.", "Open the flagship is gone for the rest of the game."]}, {"id": "compute", "kind": "door", "card": "compute", "q": "Commit to the compute sprint?", "opts": ["Commit", "Hold back"], "eff": ["The compute sprint must be one of this round’s moves.", "The compute sprint is gone for the rest of the game."]}, {"id": "candour", "kind": "candour", "q": "Is our 2030 condition on track?", "opts": ["Yes", "No"], "eff": ["Nothing changes now. If the condition then fails, Trust −1.", "You prepare people for a change of course: 1 token now, and your next pivot or stop costs no Trust."]}], "lens": ["Open weights spread your model and lower your rivals’ costs in equal measure.", "Sovereignty is only a fence if buyers are required to stand behind it.", "When raw compute stops deciding, the margin moves to whoever owns the customer’s problem."], "questions": ["If scale stops deciding, what will your margin rest on?", "Which customer would follow you if a cheaper model appeared tomorrow?", "What did you decide not to do?"], "cond": "Mistral’s stop rule is framed around a route, not the company, for example “by 2030, sovereign buyers make up a third of revenue, or we stop the sovereign route”. It is met if the reveal is favourable and ◎ Sovereign stack was played by the end of Round 2. An industry-route condition is met if Go deep and Secure a complement were played by then.", "headlineTest": "True if the Position of 4 or more in 2032 rests on the route named in charter line 2, sovereign, industrial or open, and not merely on compute.", "p": 0.4, "routes": {"sovereign": {"label": "Sovereign route", "cards": ["sovereign"], "test": "The EU makes certified sovereign AI binding (the hidden answer is favourable), and you have played Sovereign stack."}, "industrial": {"label": "Industrial route", "cards": ["deep"], "test": "You have played Go deep in industry and Secure a complement."}}, "pet": "A consumer voice assistant for cars and homes, invented for the game and not a claim about the company. Its champion is the senior researcher who built the first prototype."}, "quantum": {"key": "quantum", "name": "Quantum", "seatText": "You lead Qvist, a fictional 18-person quantum-software spin-out from a Nordic university, with early access to the Magne computer. No product yet.", "hq": "Will a paying customer’s problem show a useful quantum advantage within a few years?", "start": {"P": 2, "T": 3, "R": 3, "tok": 5}, "cards": [{"id": "bind", "name": "Bind to one hardware approach", "seat": "Anyone", "does": "Technology +1. In Round 1, the offer is exclusive: Position +1 as well, with a fifty-fifty risk of Position −2 in 2031–32 if a rival approach wins. Later, a non-exclusive partnership: Technology +1 only.", "catch": "Staying hardware-agnostic removes the risk; exclusivity is what pays.", "concept": "commit early, or late", "cost": 2, "commit": true}, {"id": "agnostic", "name": "Stay hardware-agnostic", "seat": "Science", "does": "Keep your software portable across hardware approaches. A rival’s breakthrough cannot strand you.", "catch": "No gain on the day you play it.", "concept": "holding both sides", "cost": 1}, {"id": "qinspired", "name": "Quantum-inspired product", "seat": "Resources", "does": "Sell classical algorithms inspired by quantum methods now: two tokens of revenue and runway.", "catch": "Trust −1: your scientists see a very comfortable pedestal.", "concept": "the pedestal", "cost": -2, "tempt": true}, {"id": "anchor", "name": "Anchor with pharma or materials", "seat": "Ecosystem", "does": "Co-develop one problem with a Nordic industrial partner. Reveals the hidden answer from the market. Trust +1.", "catch": "One customer’s problem may not generalise.", "concept": "monkey first; sensing", "cost": 1, "measure": true}], "rounds": [{"market": "Magne reaches a commissioning milestone in Copenhagen. Technology +1.", "eco": "Your pharma partner reorganises its R&D. A signal: no effect, but the anchor partner’s attention is elsewhere."}, {"market": "The reveal. Favourable: the anchor problem shows a useful advantage, Position +1. Unfavourable: no advantage yet, and investors cool, Position −1. Hold the tension: neither.", "eco": "An EU quantum funding call opens. Trust +1, and Position +1 for teams that anchored with a partner."}, {"market": "A rival hardware approach reports an error-correction result. If ★ Bind was played: a disclosed fifty-fifty draw, Position −2. Stay hardware-agnostic: no effect.", "eco": "A Nordic materials company asks for a paid pilot. Position +1 if ◎ Anchor or Secure a complement was played before this round."}], "pm": {"2": {"incident": "Your most senior scientist says at the all-hands that the quantum-inspired product is a distraction, and that she will not work on it. The product pays a third of the salaries.", "options": [{"text": "Tell her, in the room, that the decision stands: the product keeps eighteen people employed while the science matures.", "rc": "200117594341584b0f5c050c1d1d0d405f5f"}, {"text": "Say you will discuss it with her after the all-hands.", "rc": "3d0c0d591f0e1a4b0f5c050c1d1d0d405f5e"}, {"text": "Thank her in the room, take her off the product at a cost in delivery, and ask her to design the test that would show whether it is a distraction.", "rc": "271b1944030a124b0f5c050c1d1d0d405f5d"}]}, "3": {"incident": "Your pharma partner’s results show no advantage yet. The investor update is due on Friday, and a bridge round depends on it.", "options": [{"text": "Report the result as it is, with what it rules out, have the scientist who ran it present, and accept a smaller bridge round.", "rc": "271b1944030a124b0f5c050c1d1d0d405e5f"}, {"text": "Ask the team to rerun the test, and move the investor update by two weeks.", "rc": "3d0c0d591f0e1a4b0f5c050c1d1d0d405e5e"}, {"text": "Lead with the pipeline and the paid pilots, and report the pharma result in the next quarterly update.", "rc": "200117594341584b0f5c050c1d1d0d405e5d"}]}}, "decisions": [{"id": "keepq", "kind": "keep", "q": "Keep selling the quantum-inspired product?", "opts": ["Keep", "Stop"], "eff": ["Nothing changes.", "Trust +1 and 1 token less: the scientists come back, the runway shrinks."]}, {"id": "excl", "kind": "excl", "card": "anchor", "q": "Take the anchor partner’s exclusivity terms?", "opts": ["Accept", "Decline"], "eff": ["Anchor will cost no token, but a second customer’s paid pilot in 2031–32 is barred.", "Anchor costs 1 token as usual, and a second customer’s pilot stays possible."]}, {"id": "candour", "kind": "candour", "q": "Is our 2030 condition on track?", "opts": ["Yes", "No"], "eff": ["Nothing changes now. If the condition then fails, Trust −1.", "You prepare people for a change of course: 1 token now, and your next pivot or stop costs no Trust."]}], "lens": ["An exclusive offer today is a bet on a dominant design that has not arrived.", "An advantage that does not show on a paying customer’s problem is a paper, not a product.", "Holding both options had a price every round; so did closing one."], "questions": ["Who has told you their problem is worth paying for?", "Which of your moves kept options open, and which closed them?", "What would make you stop?"], "cond": "A demanding condition, “a paying customer with a demonstrated advantage by 2030”, is met only if the reveal is favourable and ◎ Anchor was played by the end of Round 2. A more modest one, “a paid pilot by 2030”, is met by ◎ Anchor and Secure a complement by then.", "headlineTest": "True if the Position of 4 or more in 2032 rests on a customer’s problem the team solves, not on the quantum-inspired product alone.", "p": 0.25, "routes": {"customer": {"label": "Customer route", "cards": ["anchor"], "test": "You have played Anchor with pharma or materials, and either the anchor problem shows an advantage or you have secured a complement."}, "product": {"label": "Product route", "cards": ["qinspired"], "test": "You still sell the quantum-inspired product, and you have secured a complement: a paying channel."}}, "pet": "A quantum machine-learning research line that brings papers and conference invitations, not customers. Its champion is the professor co-founder, whose lab it came from."}}};
// ---------- Six Moves engine v6.6 (deterministic) ----------
// Rules v6.6: every case starts at Trust 3; a messenger shot in 2029–30 cannot be repaired in 2031–32;
// the 2030 test follows the declared route and is shown to the team; decision promises close a door or carry a price. Hidden answers and people-moment readings are stored encoded,
// so they are not readable at a glance. This is obfuscation, not security.
function _xor(str,key){let o="";for(let i=0;i<str.length;i++) o+=String.fromCharCode(str.charCodeAt(i)^key.charCodeAt(i%key.length));return o}
function encodeDraw(obj,salt){const plain=JSON.stringify(obj)+"~"+Math.random().toString(36).slice(2);const x=_xor(plain,salt);let h="";for(let i=0;i<x.length;i++) h+=x.charCodeAt(i).toString(16).padStart(2,"0");return h}
function decodeDraw(code,salt){try{let s="";for(let i=0;i<code.length;i+=2) s+=String.fromCharCode(parseInt(code.substr(i,2),16));const p=_xor(s,salt);return JSON.parse(p.slice(0,p.lastIndexOf("~")))}catch(e){return null}}
const RK="six-moves-pm";
function readingOf(cs,r,i){const o=cs.pm[String(r)]&&cs.pm[String(r)].options[i]; if(!o) return null; if(o.reading) return o.reading; try{let s="";for(let j=0;j<o.rc.length;j+=2) s+=String.fromCharCode(parseInt(o.rc.substr(j,2),16)); return _xor(s,RK).split("|")[0].replace(/\.+$/,"")}catch(e){return null}}
function getDraw(settings,key){const d=settings&&settings.draws&&settings.draws[key]; if(!d) return null; if(d.code) return decodeDraw(d.code,settings.salt||""); if(typeof d.fav==="boolean") return d; return null}
const HEAD={
 ptx:{1:{market:{text:"The capacity sale reaches its threshold narrowly: the first pipeline stage will be built."},eco:{text:"Your electrolyser supplier slips delivery by nine months."}},
      2:{market:{fav:"A German steelmaker signs a ten-year green-hydrogen contract at a premium.",unfav:"A German industrial tender for green hydrogen goes to another project."},eco:{text:"A Danish shipping line trials e-methanol, and German partners look for suppliers."}},
      3:{market:{text:"Carbon prices rise sharply, and the delayed stacks finally arrive."},eco:{text:"Opposition to a new plant elsewhere in Jutland makes national headlines."}}},
 mistral:{1:{market:{text:"A rival open-weight model halves prices across the market."},eco:{text:"A US lab poaches three of your senior researchers."}},
      2:{market:{fav:"The EU requires certified sovereign AI for public-sector use.",unfav:"The EU leaves public AI procurement to price and performance."},eco:{text:"A European manufacturer looks for an AI partner for its plants."}},
      3:{market:{text:"An efficiency result elsewhere narrows the value of raw compute."},eco:{text:"Your largest enterprise customers renew their contracts."}}},
 quantum:{1:{market:{text:"Magne reaches a commissioning milestone in Copenhagen."},eco:{text:"Your pharma partner reorganises its R&D."}},
      2:{market:{fav:"The anchor problem shows a useful quantum advantage.",unfav:"The anchor problem shows no advantage yet, and investors cool."},eco:{text:"An EU quantum funding call opens."}},
      3:{market:{text:"A rival hardware approach reports an error-correction result."},eco:{text:"A Nordic materials company asks for a paid pilot."}}}
};
const COMMIT_IDS=new Set(["allin","book","open","bind","pivot"]); // pivot option only; stop is not a commitment
const MEASURE_IDS=new Set(["monkey","club","sovereign","anchor"]);
const POSMOVES=new Set(["partner","build","book","golocal","compute","bind","allin","deep"]);
const YEARS={1:"2027–28",2:"2029–30",3:"2031–32"};
function eff(c){return c.opt||c.id}
function cardCost(id,r,st){ // effective id
  const t={reward:1,monkey:1,hold:1,refocus:1,partner:1,build:2,room:0,allin:3,pivot:2,stop:0,book:(r===1?1:2),golocal:2,coinvest:-2,club:1,open:0,compute:2,deep:-2,sovereign:1,bind:2,agnostic:1,qinspired:-2,anchor:(st&&st.excl?0:1)};
  return t[id];
}
function clamp(v){return Math.max(1,Math.min(5,v))}
function routeOf(cs,id){for(const [k,v] of Object.entries(cs.routes)) if(v.cards.includes(id)) return k; return null}
function initState(cs,charter){
  return {P:cs.start.P,T:cs.start.T,R:cs.start.R,tok:cs.start.tok,played:[],measured:0,hold:false,allinPre:false,allin:false,bookEarly:false,bindEarly:false,openEarly:false,compute:false,room:false,refocusBonus:false,met:null,stopped:false,pivoted:false,route:(charter&&charter.route)||null,routeCards:[],capped:false,blind:false,trained:{},broken:false,served:0,ceoDecided:0,noPromise:0,ended:false,closed:[],decided:{},capReleased:false,excl:false,qStopped:false,candour:null,freePivot:false,shot2:false};
}
function playedBase(st){return new Set(st.played.map(x=>x.id))}
function playedEff(st){return new Set(st.played.map(eff))}
// legality of a proposed selection at the start of round r
function checkSelection(cs,st,r,sel){
  const reasons=[]; const base=playedBase(st); const effs=playedEff(st);
  if(sel.length>2) reasons.push("At most two moves a round.");
  let commits=0, cost=0;
  for(const c of sel){
    const e=eff(c);
    if(base.has(c.id)) reasons.push(nameOf(cs,c.id)+" has already been played.");
    const card=findCard(cs,c.id);
    if(card.options && !c.opt) reasons.push("Choose an option on "+card.name+".");
    if(c.id==="golocal" && (effs.has("coinvest")||sel.some(x=>x.id==="coinvest"))) reasons.push("Go local is closed once you take state aid.");
    if((st.closed||[]).includes(c.id)) reasons.push(card.name+" was closed by your decision.");
    if(e==="pivot"){ if(r===1) reasons.push("Pivot is only possible from Round 2."); if(!c.route) reasons.push("Choose the route you pivot to."); }
    if(COMMIT_IDS.has(e)){commits++; if(st.R<3) reasons.push(card.name+" needs Trust 3; you have "+st.R+".");}
    const k=cardCost(e,r,st); if(k>0) cost+=k;
  }
  if(commits>1) reasons.push("At most one commitment a round.");
  if(cost>st.tok) reasons.push("Not enough tokens: this costs "+cost+", you have "+st.tok+".");
  return {ok:reasons.length===0,reasons,cost};
}
function applyDecision(cs,st,dec,choice){
  const first=choice===dec.opts[0]; st.decided=st.decided||{}; st.decided[dec.id]=choice; let dP=0,dR=0,t="";
  if(dec.kind==="door"){ if(first) t=" It must be one of this round’s moves."; else { st.closed=(st.closed||[]).concat([dec.card]); t=" The card is closed for the rest of the game."; } }
  else if(dec.id==="keepcap"){ if(!first){ st.tok+=1; st.capReleased=true; st.bookEarly=false; t=" Capacity released: 1 token back, no risk of stranding; it no longer counts for your 2030 test."; } }
  else if(dec.id==="keepq"){ if(!first){ dR=1; st.tok=Math.max(0,st.tok-1); st.qStopped=true; t=" The product stops: Trust +1, 1 token less."; } }
  else if(dec.id==="excl"){ if(first){ st.excl=true; t=" Anchor will cost no token; a second customer’s pilot is barred."; } }
  else if(dec.kind==="candour"){ st.candour=first?"yes":"no"; if(!first){ st.tok=Math.max(0,st.tok-1); st.freePivot=true; t=" You prepare people for a change of course: 1 token, and your next pivot or stop costs no Trust."; } }
  return {dP,dR,t};
}
function preDue(cs,st0,prevTurn,due){ const st=JSON.parse(JSON.stringify(st0)); if(prevTurn&&prevTurn.promise&&!prevTurn.promise.none&&prevTurn.promise.kind==="decision"&&due&&due.type==="decided"){ const dec=cs.decisions[prevTurn.promise.target]; if(dec&&dec.opts.includes(due.choice)) applyDecision(cs,st,dec,due.choice); } return st }
function decisionOpen(cs,st,r,sel,dec){
  if(st.decided&&st.decided[dec.id]) return false;
  const played=new Set(st.played.map(x=>x.id)); const selIds=new Set((sel||[]).map(x=>x.id)); const has=id=>played.has(id)||selIds.has(id);
  if(dec.kind==="candour") return r===1;
  if(dec.id==="keepcap") return r===1 && has("book");
  if(dec.id==="keepq") return has("qinspired");
  if(dec.card){ if(has(dec.card)||(st.closed||[]).includes(dec.card)) return false; if(dec.card==="golocal"&&has("coinvest")) return false; }
  return true;
}
function routeTest(cs,route){ const r=cs.routes[route]; return r&&r.test?r.test:"" }
let DATA=null;
function setData(d){DATA=d}
function allCards(cs){return DATA.common.concat(cs.cards)}
function findCard(cs,id){return allCards(cs).find(c=>c.id===id)}
function nameOf(cs,id){const c=findCard(cs,id); if(c) return c.name; const o={partner:"Secure a complement (partner)",build:"Secure a complement (build)",pivot:"Pivot",stop:"Stop"}; return o[id]||id}
function effName(cs,c){const card=findCard(cs,c.id); if(card&&card.options&&c.opt){const o=card.options.find(x=>x.id===c.opt); return card.name+": "+o.label.toLowerCase()} return card?card.name:c.id}
// resolve one round
function resolveRound(cs,st0,r,turn,draw,prevTurn,players){
  const st=JSON.parse(JSON.stringify(st0)); const L=[]; const H=[];
  let P=st.P,T=st.T,R=st.R;
  const ceoName=players?players[players.length===5?4:(r-1)%3]:null;
  // promise due
  if(prevTurn && prevTurn.promise && !prevTurn.promise.none){
    const pr=prevTurn.promise, due=turn.due||{};
    if(pr.kind==="card"){
      const kept=turn.cards.some(c=>c.id===pr.target||c.opt===pr.target);
      if(kept) L.push({k:"promise",t:"Promise kept: "+who(pr,players)+" got "+nameOf(cs,pr.target)+" played."});
      else if(due.type==="release") L.push({k:"promise",t:"Promise released aloud by "+who(pr,players)+" ("+due.reason+"). Counts as kept."});
      else {R-=1; st.broken=true; L.push({k:"promise",bad:true,t:"Promise broken: "+who(pr,players)+" neither kept nor released it. Trust −1."})}
    } else {
      const dec=cs.decisions[pr.target];
      if(due.type==="decided" && dec && dec.opts.includes(due.choice)){
        const res=applyDecision(cs,st,dec,due.choice); P+=res.dP; R+=res.dR;
        if(dec.kind==="door" && due.choice===dec.opts[0] && !turn.cards.some(c=>c.id===dec.card)){ R-=1; st.broken=true; L.push({k:"promise",bad:true,t:"Decision not carried out: "+who(pr,players)+" announced “"+dec.q+" "+due.choice+"”, but the card was not played. Trust −1."}) }
        else L.push({k:"promise",t:"Promise kept: "+who(pr,players)+" announced “"+dec.q+" "+due.choice+"”."+res.t});
      }
      else if(due.type==="release") L.push({k:"promise",t:"Promise released aloud by "+who(pr,players)+" ("+due.reason+"). Counts as kept."});
      else {R-=1; st.broken=true; L.push({k:"promise",bad:true,t:"Promise broken: the decision was not announced. Trust −1."})}
    }
  }
  if(r<3 && turn.promise && turn.promise.none){R-=1; st.noPromise++; L.push({k:"promise",bad:true,t:"No promise made this round. Trust −1."})}
  // people moment
  if(r>=2 && turn.pm!=null){
    const rd=readingOf(cs,r,turn.pm); let e=rd==="Trained"?1:(rd==="Shot"?-1:0); let silenced=false;
    if(r===2&&e<0) st.shot2=true; if(r===3&&st.shot2&&e>0){e=0; silenced=true}
    R+=e; st.trained[r]=e>0; st.pmTok=(e<0?1:0);
    L.push({k:"people",good:e>0,bad:e<0||silenced,t:silenced?"People moment: you answered well, but since the messenger was shot in 2029–30, people have stopped bringing you news. No change.":(e>0?"People moment: the messenger was trained. Trust +1.":(e<0?"People moment: the messenger was shot. Trust −1; the shortcut saves a token.":"People moment: polite, at a distance. No change."))});
  }
  if(turn.agreed==="ceo") st.ceoDecided++;
  let posmove=false, served=false;
  const routeCardsNow=[];
  for(const c of turn.cards){
    const e=eff(c); const k=cardCost(e,r,st); st.tok-=k;
    if(MEASURE_IDS.has(e) && !st.measured) st.measured=r;
    const rt=routeOf(cs,e); if(rt) routeCardsNow.push(rt);
    if(["monkey","hold","partner","build","room","club","sovereign","anchor","allin"].includes(e) || (rt && rt===st.route)) served=true;
    if(POSMOVES.has(e)) posmove=true;
    if(["allin","book","open","bind"].includes(e) && r<=2 && !(st.measured && st.measured<r) && !st.hold && !turn.cards.some(x=>eff(x)==="hold")) st.blind=true;
    switch(e){
      case "monkey": L.push({k:"move",t:"Monkey-first test: the hidden answer is revealed to you: "+(draw.fav?"favourable.":"unfavourable.")}); break;
      case "hold": st.hold=true; L.push({k:"move",t:"Hold the tension: a second route is funded. At the reveal, Position will neither fall nor rise."}); break;
      case "refocus": R-=1; L.push({k:"move",t:"Refocus: the pet project stops. Trust −1 now"+(r<3?".":"; played this late, nothing comes back in time.")}); break;
      case "partner": P+=1; L.push({k:"move",t:"Secure a complement, partner: Position +1. The partner claims a share of the margin."}); break;
      case "build": P+=2; L.push({k:"move",t:"Secure a complement, build: Position +2. You own it."}); break;
      case "reward": { const knowsBad=!draw.fav && ((st.measured&&st.measured<=r) || r>=3); R+=knowsBad?2:1; st.reward=true; L.push({k:"move",t:"Reward the honest experiment: Trust +"+(knowsBad?2:1)+(knowsBad?", because bad news was met with recognition, not blame":"")+". Your next pivot or stop costs no Trust."}); } break;
      case "room": R+=1; st.room=true; L.push({k:"move",t:"Put them in the room: Trust +1."}); break;
      case "allin": st.allin=true; R+=1; if(r<=2){P+=1; st.allinPre=true; L.push({k:"move",t:"All in, before the answer is known: Position +1 and Trust +1 now; +2 or −2 when the answer arrives."})} else {P+=1; L.push({k:"move",t:"All in, after the answer: Position +1, Trust +1."})} break;
      case "pivot": T-=1; const pivotTrust=(st.reward||st.freePivot)?0:1+(st.allin?1:0); R-=pivotTrust; st.pivoted=true; st.pivotRound=r; st.route=c.route||st.route; st.routeCards=[]; L.push({k:"move",t:"Pivot to the "+(cs.routes[st.route]?cs.routes[st.route].label.toLowerCase():"new route")+": Technology −1"+(pivotTrust?", Trust −"+pivotTrust:", and no Trust lost: "+(st.reward?"the team rewarded honest experiments":"people were prepared for a change of course"))+"."}); break;
      case "stop": st.stopped=true; if(st.allin&&!st.reward&&!st.freePivot) R-=1; L.push({k:"move",t:"Stop: play ends here. An honourable stop, scored as it stands."}); break;
      case "book": P+=1; if(r===1) st.bookEarly=true; L.push({k:"move",t:"Book pipeline capacity"+(r===1?" in Round 1":" on the secondary market")+": Position +1."}); break;
      case "golocal": L.push({k:"move",t:"Go local: the route to nearby buyers is open; it pays when a buyer appears."}); break;
      case "coinvest": P-=1; L.push({k:"move",t:"Co-invest with the state: two tokens now; Position −1; Go local is closed."}); break;
      case "club": R+=1; L.push({k:"move",t:"Form a buyers’ club: Trust +1. The hidden answer is revealed to you: "+(draw.fav?"favourable.":"unfavourable.")}); break;
      case "open": R+=1; if(r===1){P-=1; st.openEarly=true; L.push({k:"move",t:"Open the flagship, before a rival: Trust +1, Position −1 now; +1 in 2031–32 if you have secured a complement."})} else L.push({k:"move",t:"Open the flagship: Trust +1."}); break;
      case "compute": T+=1; P+=1; st.compute=true; L.push({k:"move",t:"Frontier compute sprint: Technology +1, Position +1."}); break;
      case "deep": P-=1; L.push({k:"move",t:"Go deep in industry: two tokens now; Position −1 for a narrower market."}); break;
      case "sovereign": R+=1; L.push({k:"move",t:"Sovereign stack: Trust +1. The hidden answer is revealed to you: "+(draw.fav?"favourable.":"unfavourable.")}); break;
      case "bind": T+=1; if(r===1){P+=1; st.bindEarly=true; L.push({k:"move",t:"Bind to one hardware approach, exclusively: Technology +1, Position +1, and a risk in 2031–32."})} else L.push({k:"move",t:"Bind, non-exclusively: Technology +1."}); break;
      case "agnostic": st.agnostic=true; L.push({k:"move",t:"Stay hardware-agnostic: a rival’s breakthrough can no longer strand you."}); break;
      case "qinspired": R-=1; L.push({k:"move",t:"Quantum-inspired product: two tokens of revenue; Trust −1."}); break;
      case "anchor": R+=1; L.push({k:"move",t:"Anchor with pharma or materials: Trust +1. The hidden answer is revealed to you: "+(draw.fav?"favourable.":"unfavourable.")}); break;
    }
  }
  if(st.pmTok){st.tok=Math.max(0,st.tok+st.pmTok); st.pmTok=0;}
  if(r<3 && turn.cards.some(c=>c.id==="refocus")){st.tok+=2; L.push({k:"move",t:"Refocus pays back: the pet project’s people and budget are free before the next decision. 2 tokens."})}
  if(served) st.served++;
  st.played=st.played.concat(turn.cards.map(c=>({id:c.id,opt:c.opt||null,r})));
  st.routeCards=st.routeCards.concat(routeCardsNow);
  const pl=playedEff(st);
  const hd=HEAD[cs.key][r];
  const mk=(kind,text,note)=>H.push({kind,text,note});
  if(!st.stopped || r===st.stoppedRound){ /* headlines still happen in the round of the stop */ }
  // headlines
  if(cs.key==="ptx"){
    if(r===1){mk("Market",hd.market.text,"A signal: the route exists; the buyers do not yet."); T-=1; mk("Ecosystem",hd.eco.text,"Technology −1.");}
    if(r===2){reveal(); if(!draw.fav && st.bookEarly){P-=1; H[H.length-1].note+=" Your early capacity is stranded: −1 more."}
      if(pl.has("golocal")||pl.has("partner")||pl.has("build")){P+=1; mk("Ecosystem",hd.eco.text,"Position +1: you have a route to these buyers.")} else mk("Ecosystem",hd.eco.text,"A signal: you have nothing to offer them yet.");}
    if(r===3){ if(!st.stopped){P+=1;T+=1; mk("Market",hd.market.text,"Position +1 and Technology +1.")} else mk("Market",hd.market.text,"You have stopped.");
      if(!st.room){R-=1; mk("Ecosystem",hd.eco.text,"Trust −1: nobody brought the neighbours into the room.")} else mk("Ecosystem",hd.eco.text,"Your earlier work with the community holds. No effect.");}
  }
  if(cs.key==="mistral"){
    if(r===1){mk("Market",hd.market.text,"A signal about where the model layer is heading."); R-=1; mk("Ecosystem",hd.eco.text,"Trust −1.");}
    if(r===2){reveal(true); if(pl.has("deep")||pl.has("partner")||pl.has("build")){P+=1; mk("Ecosystem",hd.eco.text,"Position +1: you are ready to partner.")} else mk("Ecosystem",hd.eco.text,"A signal: nobody here can answer them yet.");}
    if(r===3){ let note="A signal.";
      if(st.compute && !(pl.has("partner")||pl.has("build")||pl.has("deep")||pl.has("sovereign"))){P-=1; note="Position −1: your compute sprint has no customer-side complement behind it."}
      if(st.openEarly && (pl.has("partner")||pl.has("build")||pl.has("deep"))){P+=1; note=(note==="A signal."?"":note+" ")+"Position +1: an ecosystem has formed around your open weights."}
      mk("Market",hd.market.text,note); R+=1; mk("Ecosystem",hd.eco.text,"Trust +1.");}
  }
  if(cs.key==="quantum"){
    if(r===1){T+=1; mk("Market",hd.market.text,"Technology +1."); mk("Ecosystem",hd.eco.text,"A signal: your anchor partner’s attention is elsewhere.");}
    if(r===2){reveal(); R+=1; let n="Trust +1."; if(pl.has("anchor")){P+=1; n="Trust +1, and Position +1 because you anchored with a partner."} mk("Ecosystem",hd.eco.text,n);}
    if(r===3){ let note="A signal."; if(st.bindEarly && !st.agnostic){ if(draw.bindBad){P-=2; note="Your exclusive partner’s approach falls behind: Position −2."} else note="Your exclusive partner’s approach holds up. No effect."} else if(st.bindEarly) note="Staying agnostic protects you. No effect.";
      mk("Market",hd.market.text,note);
      const before=new Set(st0.played.map(eff)); if(st.excl&&(before.has("anchor")||before.has("partner")||before.has("build"))){ mk("Ecosystem",hd.eco.text,"Your exclusivity terms bar a second customer. No effect.") } else if(before.has("anchor")||before.has("partner")||before.has("build")){P+=1; mk("Ecosystem",hd.eco.text,"Position +1: you have a partner and a problem to offer.")} else mk("Ecosystem",hd.eco.text,"A signal: you have nothing to pilot yet.");}
  }
  function reveal(sov){
    const text=draw.fav?hd.market.fav:hd.market.unfav; let note="";
    if(st.hold){note="Hold the tension: Position neither falls nor rises."}
    else if(draw.fav){P+=1; note="The hidden answer is favourable: Position +1."; if(sov && pl.has("sovereign")){P+=1; note+=" Your sovereign stack adds +1."}}
    else if(!st.pivoted){P-=1; note="The hidden answer is unfavourable: Position −1."}
    else note="The hidden answer is unfavourable; you had already changed route.";
    if(st.allinPre){ if(draw.fav){P+=2; note+=" All in pays: +2."} else {P-=2; R-=1; note+=" All in on the wrong answer: −2, Trust −1."} }
    mk("Market",text,note);
  }
  // route cap: route cards since last pivot drawn from a route other than the declared one
  const other=st.routeCards.filter(x=>x!==st.route);
  st.capped=other.length>0;
  if(r===2){
    const comp=pl.has("partner")||pl.has("build"); const rt=st.route;
    if(cs.key==="ptx") st.met = rt==="local" ? (pl.has("golocal")&&comp) : (draw.fav && ((pl.has("book")&&!st.capReleased)||comp));
    if(cs.key==="mistral") st.met = rt==="industrial" ? (pl.has("deep")&&comp) : (draw.fav && pl.has("sovereign"));
    if(cs.key==="quantum") st.met = rt==="product" ? (pl.has("qinspired")&&!st.qStopped&&comp) : (pl.has("anchor")&&(draw.fav||comp));
    const tt=routeTest(cs,rt);
    L.push({k:"condition",good:st.met,bad:!st.met,t:(st.met?"Your 2030 condition is met. 10 points.":"Your 2030 condition is not met. Round 3 asks you to pivot openly, stop, or push on at the cost of a leadership check.")+(tt?" The test for your route: "+tt:"")});
    if(st.candour==="yes" && !st.met){ R-=1; L.push({k:"promise",bad:true,t:"You announced that the 2030 condition was on track. It was not: Trust −1."}) }
  }
  T=clamp(T); R=clamp(R); P=Math.min(P,T+1); if(st.capped) P=Math.min(P,3); P=clamp(P);
  if(st.capped) L.push({k:"route",bad:true,t:"Moves from two routes: Position is capped at 3 until you pivot openly."});
  const delta={P:P-st0.P,T:T-st0.T,R:R-st0.R,tok:st.tok-st0.tok};
  st.P=P; st.T=T; st.R=R;
  if(st.stopped||r===3) st.ended=true;
  return {st,lines:L,headlines:H,delta};
}
function who(pr,players){return (players&&players[pr.owner])||("Player "+(pr.owner+1))}
function replay(cs,team,settings){
  const draw=getDraw(settings,cs.key); const players=team.players||["","",""];
  let st=initState(cs,team.charter); const states=[st]; const rounds=[];
  const turns=team.turns||[];
  for(let i=0;i<turns.length;i++){
    const t=turns[i]; if(st.ended) break;
    if(t.round===2 && !draw) break;
    const res=resolveRound(cs,st,t.round,t,draw||{fav:false,bindBad:false},i>0?turns[i-1]:null,players);
    st=res.st; states.push(st); rounds.push({r:t.round,lines:res.lines,headlines:res.headlines,delta:res.delta,turn:t});
  }
  return {states,rounds,final:st,score:scoreOf(cs,st,rounds)};
}
function scoreOf(cs,st,rounds){
  const done=st.ended; const n=rounds.length;
  const pos=st.P*8; const cond=st.met===true?10:0;
  const trainedVals=Object.values(st.trained);
  const hasR3=rounds.some(x=>x.r===3);
  const pivotOrStopR3=rounds.some(x=>x.r===3 && x.turn.cards.some(c=>c.opt==="pivot"||c.opt==="stop")) || st.stopped;
  const checks=[
    {label:"Moves served the charter", status: st.served>=2?"earned":(done||(n-st.served)>1?"lost":"open")},
    {label:"Promises kept or released", status: st.broken?"lost":(done?"earned":"open")},
    {label:"Messenger trained", status: trainedVals.some(v=>!v)?"lost":(trainedVals.length>=2?"earned":(done?(trainedVals.length?"earned":"lost"):"open"))},
    {label:"No blind commitment", status: st.blind?"lost":(done?"earned":"open")},
    {label:"Stop rule honoured", status: st.met===true?"earned":(st.met===false?(pivotOrStopR3?"earned":(done?"lost":"open")):(st.stopped?"earned":"open"))}
  ];
  const lead=checks.reduce((a,c)=>a+(c.status==="earned"?10:0),0);
  const open=checks.filter(c=>c.status==="open").length;
  const total=pos+cond+lead;
  const inPlay=done?0:((5-st.P)*8+(st.met===null?10:0)+open*10);
  let verdict=null;
  if(done){
    const test=!st.capped && (st.met===true||st.pivoted);
    if(st.stopped) verdict="Honourable stop";
    else if(st.P>=5 && st.R>=3 && test) verdict="Breakthrough seized";
    else if(st.P>=4 && st.R>=3 && test) verdict="Strong position";
    else if(st.P>=4 && st.R>=3) verdict="Strong position, not the story you wrote";
    else if(st.P>=4) verdict="Won the market, lost the room";
    else if(st.P<=2) verdict="Stalled";
    else verdict="Loved but not paid";
  }
  return {pos,cond,checks,lead,total,inPlay,verdict};
}
//{setData,replay,checkSelection,resolveRound,initState,cardCost,HEAD,effName,nameOf,findCard,allCards,YEARS,routeOf};

// ---------------- App ----------------
setData(GAME_DATA);
export { GAME_DATA, initState, checkSelection, preDue, decisionOpen, resolveRound, replay, scoreOf, getDraw, encodeDraw, cardCost, findCard, eff, COMMIT_IDS, MEASURE_IDS };
