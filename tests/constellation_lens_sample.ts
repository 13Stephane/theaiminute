// A well-formed lens record and the filing text its quotes come from. The
// judgments are illustrative test data, not a read of the company.

import type { Lenses } from "../supabase/functions/constellation/lenses.ts";

const NO_FENCE = { condition: "none", asset: "", fence_origin: "none", clock_type: "none", driver: "", falsifier: "", falsifier_by: "" } as const;
const annual = (section: string, quote: string) => ({ doc: "annual" as const, section, quote });
const proxy = (section: string, quote: string) => ({ doc: "proxy" as const, section, quote });

export const Q = {
  rivalry: "We face intense competition in all of our businesses.",
  entrants: "Barriers to entry are low in many of the markets in which we compete.",
  substitutes: "Customers may choose to build or operate their own infrastructure.",
  buyers: "Our customers can switch providers with limited cost.",
  suppliers: "We depend on a limited number of suppliers for specialised chips.",
  vector: "Customers are moving workloads from their own data centres to the cloud.",
  scale: "Our fulfillment network and data centres let us operate at a cost few rivals can match.",
  switching: "Customers that build on our services integrate them deeply into their operations.",
  data: "We use data from customer interactions to improve our services.",
  network: "Third-party sellers account for a majority of units sold in our stores.",
  regulation: "We are subject to antitrust investigations in several jurisdictions.",
  bet: "We are investing heavily in infrastructure to support generative AI.",
  mbt1: "Demand for our AI services has grown faster than our capacity.",
  tension: "Capital expenditures may grow faster than the revenue they support.",
  ceo: "Andrew R. Jassy has served as President and Chief Executive Officer since July 2021.",
  pay: "The majority of executive compensation is delivered in restricted stock units that vest over several years.",
  culture: "Our culture is built on our Leadership Principles.",
};

export const ANNUAL_HTML = `<html><body>
<p>Table of contents</p><p>Item 1. Business 4</p><p>Item 1A. Risk Factors 9</p><p>Item 1B. Unresolved Staff Comments 20</p><p>Item 7. Management's Discussion and Analysis 22</p><p>Item 7A. Quantitative and Qualitative Disclosures 40</p>
<div><p>Item 1. Business</p><p>${Q.vector} ${Q.scale} ${Q.data} ${Q.network}</p><p>${Q.culture}</p><p>${"Business narrative. ".repeat(120)}</p></div>
<div><p>Item 1A. Risk Factors</p><p>${Q.rivalry} ${Q.entrants} ${Q.substitutes} ${Q.buyers} ${Q.suppliers}</p>
<p>${Q.regulation} ${Q.tension}</p><p>${"Risk narrative. ".repeat(120)}</p></div>
<div><p>Item 1B. Unresolved Staff Comments</p><p>None.</p></div>
<div><p>Item 7. Management&#8217;s Discussion and Analysis of Financial Condition</p><p>${Q.bet} ${Q.mbt1} ${Q.switching}</p><p>${"MD&amp;A narrative. ".repeat(120)}</p></div>
<div><p>Item 7A. Quantitative and Qualitative Disclosures</p></div>
</body></html>`;

export const PROXY_HTML = `<html><body>
<p>Item 1&#8212;Election of Directors</p><p>Compensation Discussion and Analysis</p>
<div><p>ITEM 1&#8212; ELECTION OF DIRECTORS</p><p>${Q.ceo}</p><p>${"Director biography. ".repeat(80)}</p></div>
<div><p>Corporate Governance</p></div>
<div><p>Compensation Discussion and Analysis</p><p>${Q.pay}</p><p>${"Compensation narrative. ".repeat(120)}</p></div>
<div><p>Summary Compensation Table</p></div>
</body></html>`;

export function sampleLenses(): Lenses {
  return {
    arena: {
      arena_name: "Cloud infrastructure and online retail",
      profit_pool: "moderate",
      forces: [
        { force: "rivalry", intensity: "high", why: "Several scaled rivals in each arena.", cite: annual("Item 1A. Risk factors", Q.rivalry) },
        { force: "new_entrants", intensity: "low", why: "Entry at scale needs years of capital.", cite: annual("Item 1A. Risk factors", Q.entrants) },
        { force: "substitutes", intensity: "medium", why: "Large customers can run their own infrastructure.", cite: annual("Item 1A. Risk factors", Q.substitutes) },
        { force: "buyer_power", intensity: "medium", why: "Switching is possible but costly at depth.", cite: annual("Item 1A. Risk factors", Q.buyers) },
        { force: "supplier_power", intensity: "high", why: "Few chip suppliers.", cite: annual("Item 1A. Risk factors", Q.suppliers) },
      ],
      value_vector: { direction: "toward", from_layer: "on-premise infrastructure", to_layer: "cloud platforms", why: "Workloads migrate to the cloud.", cite: annual("Item 1. Business", Q.vector) },
      delta_l1: 2,
      delta_l2: 4,
    },
    moat: {
      dims: [
        { dim: "algorithm_ip", state: "neutral", ai_direction: "not_examined", why: "No condition broken by IP alone.", cite: { doc: "none", section: "", quote: "" }, fence: { ...NO_FENCE } },
        { dim: "data", state: "neutral", ai_direction: "strengthens", why: "Data improves services but rivals hold similar data.", cite: annual("Item 1. Business", Q.data), fence: { ...NO_FENCE } },
        { dim: "counter_positioning", state: "absent", ai_direction: "not_examined", why: "Not examinable from these sections.", cite: { doc: "none", section: "", quote: "" }, fence: { ...NO_FENCE } },
        { dim: "network", state: "neutral", ai_direction: "none", why: "Marketplace effects are real but contestable.", cite: annual("Item 1. Business", Q.network), fence: { ...NO_FENCE } },
        {
          dim: "scale", state: "reinforcing", ai_direction: "strengthens", why: "Scale breaks free entry.", cite: annual("Item 1. Business", Q.scale),
          fence: {
            condition: "free_entry", asset: "fulfillment network and data-centre footprint", fence_origin: "built", clock_type: "commercial",
            driver: "operating margin", falsifier: "A rival matches one-day delivery coverage in the US", falsifier_by: "2029-12-31",
          },
        },
        {
          dim: "switching", state: "reinforcing", ai_direction: "weakens", why: "Deep integration raises the cost of leaving.", cite: annual("Item 7. Management's discussion and analysis", Q.switching),
          fence: {
            condition: "fungibility", asset: "integration of customer workloads", fence_origin: "built", clock_type: "technical",
            driver: "revenue growth", falsifier: "Cloud net revenue retention falls below 100%", falsifier_by: "2028-12-31",
          },
        },
        { dim: "regulation", state: "eroding", ai_direction: "none", why: "Antitrust exposure is rising.", cite: annual("Item 1A. Risk factors", Q.regulation), fence: { ...NO_FENCE } },
      ],
      half_life: { withheld: true, why: "No base rate exists for how fast a named fence decays.", decided_by: "method rule E2", would_change: "A dated record of fence decay across comparable firms." },
      delta_l3: 5,
    },
    bet: {
      statement: "Capture AI workloads by building capacity ahead of demand.",
      cite: annual("Item 7. Management's discussion and analysis", Q.bet),
      must_be_true: [
        { claim: "AI demand keeps outrunning capacity through 2027.", odds: 0.6, cite: annual("Item 7. Management's discussion and analysis", Q.mbt1) },
        { claim: "Custom chips cut cost per workload below rivals'.", odds: 0.5, cite: { doc: "none", section: "", quote: "" } },
      ],
      delta_l4: 3,
      tensions: [{ tension: "Capex could outrun the revenue it supports.", kind: "capex_vs_monetization", cite: annual("Item 1A. Risk factors", Q.tension) }],
      delta_l5: -3,
    },
    people: {
      leaders: [{ name: "Andrew R. Jassy", role: "President and CEO", since: "2021", cite: proxy("Proxy statement: directors and executive compensation", Q.ceo) }],
      incentives: { summary: "Pay is mostly multi-year stock.", cite: proxy("Proxy statement: directors and executive compensation", Q.pay) },
      capital_allocation: "Reinvests nearly all operating cash flow; no dividend.",
      culture_signals: [{ signal: "Written leadership principles.", tier: "filed", cite: annual("Item 1. Business", Q.culture) }],
      delta_l6: 2,
    },
    trajectory: { reading: "ROIC above its cost of capital in each of the last three years.", delta_l7: 2 },
    thesis: {
      statement: "Holds or gains relative position against the peer set over three years.",
      basis: "WMT, COST, MSFT; reference class: US mega-caps keeping their rank over three years",
      horizon: "3 years",
      base_rate: 40,
      probability: 55,
      falsifier: "ROIC falls below the cost of capital for two consecutive fiscal years",
      falsifier_by: "2029-12-31",
      structural_threat: "",
    },
  };
}
