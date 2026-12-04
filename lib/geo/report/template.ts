import type { GeoAnalysisResult, GeoLeadInput, ReportLanguage } from "../types";
import { scoreSteps, stepOfCriterion, stepOfDimension } from "../knowledge";
import type { CategoryScore, GeoAction } from "../types";
import { BRANDS, type Brand } from "../brand";

/**
 * NXTLI-branded HTML report. Self-contained (inline CSS) so it can be served
 * directly, printed to PDF by the browser, or rendered headlessly.
 *
 * Layout puts the key insights + priority improvements at the very top, then
 * the score breakdown, technical check and detailed findings — all with clear,
 * marker-coded bullet lists (✓ sterk, → kans, + gap, numbered priorities).
 * Category bars are colour-coded by performance and technical blockers are
 * escalated to the top so the report reads at a glance.
 */
/** Markeert [invullen: ...] (or the English [fill in: ...]) in een voorstel, zodat de lezer ziet wat nog ontbreekt. */
function fillIns(escaped: string): string {
  return escaped.replace(/\[(?:invullen|fill in):[^\]]*\]/gi, (m) => `<span class="fill">${m}</span>`);
}

/** Effort as the report shows it. The stored value stays laag/midden/hoog. */
const EFFORT_EN: Record<string, string> = { laag: "low", midden: "medium", hoog: "high" };

export function renderReportHtml(params: {
  lead: Pick<GeoLeadInput, "company_name" | "homepage_url" | "name">;
  analysis: GeoAnalysisResult;
  date: string;
  brand?: Brand;
  /** The report language; Dutch when absent. */
  language?: ReportLanguage;
}): string {
  const { lead, analysis, date } = params;
  const lang: ReportLanguage = params.language ?? "nl";
  const en = lang === "en";
  // Dutch text for the site's report, English when the caller asked for it.
  const L = (nl: string, english: string) => (en ? english : nl);
  const effortLabel = (effort: string) => (en ? (EFFORT_EN[effort] ?? effort) : effort);
  const brand = params.brand ?? BRANDS.nxtli;
  const col = brand.report.colors;
  const copy = (en && brand.reportEn) || brand.report;
  const score = analysis.visibility_score;
  const band = score >= 70 ? L("Sterk", "Strong") : score >= 45 ? L("Gemiddeld", "Average") : L("Te verbeteren", "Needs work");
  const bandColor = score >= 70 ? "#16a34a" : score >= 45 ? "#d97706" : "#dc2626";

  const a = analysis;
  const strategyUrl =
    brand.id === "nxtli"
      ? process.env.GEO_STRATEGY_CALL_URL || brand.cta.url
      : brand.cta.url;

  const hasBlocker = a.technical_checks.some((t) => t.status === "blokker");
  // Blockers jump to the top; everyone else keeps their original order.
  const techSorted = [...a.technical_checks].sort(
    (x, y) => (x.status === "blokker" ? 0 : 1) - (y.status === "blokker" ? 0 : 1),
  );

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(brand.product)}: ${esc(lead.company_name)}</title>
<style>
  :root { --brand:${col.brand}; --accent:${col.accent}; --ink:${col.ink}; --muted:${col.muted}; --subtle:#94a3b8; --border:#e6e8ee; --soft:${col.soft}; --bg:#f7f8fb; --good:#16a34a; --warn:#d97706; --bad:#dc2626; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: var(--ink); background: var(--bg); line-height:1.6; }
  .page { max-width: 800px; margin: 0 auto; padding: 40px 22px 64px; }
  .eyebrow { text-transform: uppercase; letter-spacing:.14em; font-size:11px; font-weight:800; color: var(--brand); }
  h1 { font-size:28px; margin:.4em 0 .15em; letter-spacing:-.02em; }
  h2 { font-size:18px; margin:0 0 2px; letter-spacing:-.01em; }
  p { margin:.5em 0; }
  a { color: var(--brand); }
  .meta { color: var(--muted); font-size:13.5px; }
  .meta a { color: var(--muted); text-decoration: underline; }
  .card { border:1px solid var(--border); border-radius:18px; background:#fff; padding:26px; }
  .section { margin-top:26px; }
  .section-head { display:flex; align-items:baseline; gap:10px; margin-bottom:10px; flex-wrap:wrap; }
  .section-sub { color:var(--subtle); font-size:13px; }

  /* Cover + score */
  .cover { background:linear-gradient(160deg,#fff,var(--soft)); }
  .coverTop { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
  .logo { height:34px; width:auto; }
  .printbtn { border:1px solid var(--border); background:#fff; color:var(--ink); font:inherit; font-size:13px; font-weight:600; padding:7px 15px; border-radius:999px; cursor:pointer; display:inline-flex; align-items:center; gap:7px; }
  .printbtn:hover { border-color:var(--brand); color:var(--brand); }
  .scoreWrap { display:flex; align-items:center; gap:26px; margin-top:22px; flex-wrap:wrap; }
  .score { font-size:56px; font-weight:800; line-height:1; }
  .badge { display:inline-block; padding:4px 12px; border-radius:999px; font-size:12px; font-weight:700; color:#fff; }
  .scoreside { flex:1; min-width:220px; }
  .scoreExplain { color:var(--muted); font-size:13px; margin:2px 0 10px; }
  .bar { height:9px; border-radius:999px; background:#eaecf3; overflow:hidden; }
  .bar > i { display:block; height:100%; border-radius:999px; background:linear-gradient(90deg,var(--brand),var(--accent)); }
  .bands { display:flex; gap:6px; margin-top:12px; flex-wrap:wrap; }
  .band-seg { font-size:11px; font-weight:700; padding:3px 10px; border-radius:999px; background:#eef1f5; color:var(--subtle); }

  /* Bullet lists with coded markers */
  .ilist { list-style:none; margin:6px 0 0; padding:0; }
  .ilist li { display:flex; gap:11px; margin:9px 0; align-items:flex-start; font-size:14.5px; }
  .mk { flex:0 0 auto; width:21px; height:21px; border-radius:999px; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:800; line-height:1; margin-top:1px; }
  .mk-good{ background:#dcfce7; color:#15803d; }
  .mk-opp{ background:#ffedd5; color:#c2410c; }
  .mk-gap{ background:var(--soft); color:var(--brand); }
  .mk-num{ background:var(--soft); color:var(--brand); font-size:11px; }
  .ilist li .t { flex:1; }
  .ilist li .t small { color:var(--muted); display:block; font-size:13px; margin-top:1px; }

  .twocol { display:grid; grid-template-columns:1fr 1fr; gap:18px; }
  .subcard { border:1px solid var(--border); border-radius:14px; padding:16px 18px; background:#fff; }
  .subcard .h { font-size:13px; font-weight:800; text-transform:uppercase; letter-spacing:.06em; }
  .quote { border-left:3px solid var(--soft); padding:2px 0 2px 14px; margin:10px 0; color:var(--ink); font-size:14.5px; }

  /* Highlighted (payoff) card */
  .card.highlight { border-color:var(--brand); background:linear-gradient(180deg,#fff,var(--soft)); }

  /* What AI says — multi-LLM comparison table + ideal answer */
  .llmwrap { overflow-x:auto; }
  table.llm { width:100%; border-collapse:collapse; font-size:14px; }
  table.llm th { text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:var(--subtle); font-weight:800; padding:0 10px 8px; border-bottom:2px solid var(--border); }
  table.llm td { padding:12px 10px; border-bottom:1px solid var(--border); vertical-align:top; }
  table.llm tr:last-child td { border-bottom:0; }
  table.llm .eng { font-weight:700; white-space:nowrap; }
  table.llm .ans { color:var(--muted); line-height:1.5; }
  table.llm .fnd { white-space:nowrap; text-align:right; }
  .pill { display:inline-block; padding:2px 10px; border-radius:999px; font-size:11px; font-weight:800; }
  .pill.yes { background:#dcfce7; color:#15803d; }
  .pill.no { background:#fee2e2; color:#b91c1c; }
  .ideal { margin-top:20px; border:1px solid #bbf7d0; background:#f0fdf7; border-radius:16px; padding:20px; }
  .ideal .h { text-transform:uppercase; letter-spacing:.08em; font-size:12px; font-weight:800; color:#16a34a; }
  .ideal blockquote { margin:12px 0 0; padding:2px 0 2px 14px; border-left:3px solid #86efac; font-style:italic; font-size:14.5px; color:var(--ink); }
  .ideal .tags { margin-top:14px; font-size:13px; font-weight:700; color:#16a34a; }
  .ideal .idealnote { margin:12px 0 0; color:var(--muted); font-size:13px; }
  @media (max-width:620px){ table.llm .eng { white-space:normal; } }

  /* Score breakdown */
  .rowscore { display:grid; grid-template-columns: 1fr 120px 56px; gap:14px; align-items:center; padding:11px 0; border-bottom:1px solid var(--border); }
  .rowscore:last-child{ border-bottom:0; }
  .rowscore .lbl { font-weight:600; }
  .rowscore .lbl small { display:block; color:var(--muted); font-weight:400; font-size:12.5px; }
  .rowscore .num { text-align:right; font-weight:700; white-space:nowrap; }
  .rowtotal { display:flex; justify-content:space-between; align-items:center; margin-top:6px; padding-top:12px; border-top:2px solid var(--ink); font-weight:800; font-size:16px; }

  /* Technical check */
  .notice { border:1px solid #fcd34d; background:#fffbeb; color:#78350f; border-radius:14px; padding:14px 18px; font-size:14px; line-height:1.55; }
  .notice strong { display:block; margin-bottom:4px; color:#92400e; }
  .notice p { margin:4px 0 0; }
  .callout { background:#fef2f2; border:1px solid #fecaca; color:#991b1b; border-radius:12px; padding:12px 14px; font-size:13.5px; margin-bottom:14px; }
  .tcheck { display:flex; gap:12px; align-items:flex-start; padding:11px 0; border-bottom:1px solid var(--border); }
  .tcheck:last-child{ border-bottom:0; }
  .tcheck.blk { background:#fef2f2; border-bottom-color:#fecaca; border-radius:10px; padding:11px 12px; margin:2px 0; }
  .tcheck .lbl { flex:0 0 38%; font-weight:600; font-size:14px; }
  .tcheck .det { flex:1; color:var(--muted); font-size:13.5px; }
  .tbadge { display:inline-block; padding:2px 9px; border-radius:999px; font-size:11px; font-weight:800; color:#fff; }

  .cta { margin-top:30px; border-radius:18px; padding:26px; background:var(--ink); color:#fff; }
  .cta a { color:#5fd6dd; }
  .cta-url { display:none; margin-top:12px; font-size:13px; color:#fff; }
  .foot { margin-top:34px; color:var(--subtle); font-size:12px; border-top:1px solid var(--border); padding-top:16px; }
  .muted { color:var(--muted); }
  /* Adviezen: één kaart per advies, met Nu en Voorstel naast elkaar. */
  .acts { display:grid; gap:16px; margin-top:6px; }
  .act { border:1px solid var(--border); border-radius:16px; padding:20px 22px; background:#fff; }
  .act-head { display:flex; align-items:flex-start; gap:12px; }
  .act-num { flex:none; width:30px; height:30px; border-radius:50%; background:var(--brand); color:#fff; font-weight:800; font-size:14px; display:flex; align-items:center; justify-content:center; margin-top:1px; }
  .act-title { margin:0; font-size:17px; line-height:1.35; font-weight:700; letter-spacing:-0.01em; color:var(--ink); }
  .act-chips { display:flex; flex-wrap:wrap; gap:6px; margin:12px 0 0 42px; }
  .chip { font-size:12px; font-weight:600; padding:3px 10px; border-radius:999px; background:#f1f4f8; color:var(--muted); white-space:nowrap; }
  .chip-pts { background:var(--soft); color:var(--brand); }
  .chip-where { white-space:normal; background:#fff; border:1px solid var(--border); font-weight:500; }
  .act-why { margin:14px 0 0 42px; color:var(--ink); font-size:15px; line-height:1.6; }
  .act-compare { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:16px 0 0 42px; }
  .act-compare.single { grid-template-columns:1fr; }
  .act-box { border-radius:12px; padding:14px 16px; font-size:14.5px; line-height:1.6; }
  .act-now { background:#f6f7f9; border:1px solid var(--border); color:var(--muted); }
  .act-new { background:var(--soft); border:1px solid transparent; border-left:3px solid var(--brand); color:var(--ink); }
  .act-label { font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:.08em; margin-bottom:6px; color:var(--subtle); }
  .act-new .act-label { color:var(--brand); }
  .act-text { white-space:pre-wrap; overflow-wrap:anywhere; }
  .act-empty { color:#8a94a6; font-style:italic; }
  /* De twee stappen: eerst gevonden worden, dan als bron gekozen worden. */
  .step-head { margin:18px 0 6px; font-weight:800; color:var(--ink); font-size:15px; display:flex; flex-wrap:wrap; align-items:baseline; gap:8px; }
  .step-head:first-child { margin-top:0; }
  .step-head small { flex-basis:100%; font-weight:400; color:var(--muted); font-size:13px; line-height:1.5; }
  .step-num { background:var(--soft); color:var(--brand); font-size:11px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; padding:3px 9px; border-radius:999px; }
  .step-head-acts { margin:26px 0 12px; }
  .fill { background:#fff4d6; border-radius:4px; padding:0 4px; color:#7a4b00; font-weight:600; }
  .act-done { display:flex; gap:10px; align-items:flex-start; margin:16px 0 0 42px; font-size:14px; color:var(--muted); }
  .act-check { flex:none; width:20px; height:20px; border-radius:50%; background:#e7f6ec; color:var(--good); font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:center; margin-top:1px; }
  @media (max-width:620px){ .act { padding:16px; } .act-chips, .act-why, .act-compare, .act-done { margin-left:0; } .act-compare { grid-template-columns:1fr; } }
  @media (max-width:620px){ .twocol{grid-template-columns:1fr;} .rowscore{grid-template-columns:1fr 80px 48px;} }

  /* Print / save-as-PDF: keep colours, avoid splitting cards, hide the button. */
  @page {
    margin: 14mm 14mm 16mm;
    @bottom-right { content: counter(page) " / " counter(pages); font: 600 9px/1 system-ui, sans-serif; color: #94a3b8; }
  }
  @media print {
    body { background:#fff; }
    .page { max-width:none; padding:0; }
    .printbtn { display:none !important; }
    /* Small blocks stay whole. A card taller than a page may split between its rows,
       so the next card can follow it instead of leaving most of a page blank. */
    .subcard, .rowscore, .tcheck, .cta, .act, .ideal, .callout, .notice, .cover { break-inside: avoid; }
    .card { break-inside: auto; }
    /* A heading never ends a page on its own. */
    h2, h3, .section-head, .step-head, .eyebrow, .h, .act-label { break-after: avoid; }
    .rowtotal { break-before: avoid; }
    tr { break-inside: avoid; }
    /* Niet elke PDF-weergave bewaart klikbare links. Het adres staat er daarom ook als tekst. */
    .cta-url { display:block; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
<div class="page">

  <section class="card cover">
    <div class="coverTop">
      <img class="logo" src="${esc(brand.logo.src)}" alt="${esc(brand.logo.alt)}" />
      <button class="printbtn" type="button" onclick="window.print()">⬇ ${L("Download als PDF", "Download as PDF")}</button>
    </div>
    <div class="eyebrow">${esc(brand.id === "mat" ? L("Marketing AI Team · GEO-scan", "Marketing AI Team · GEO scan") : brand.product)}</div>
    <h1>${L("AI-vindbaarheidsrapport", "AI findability report")}</h1>
    <div class="meta">${L("Voor", "For")} <strong>${esc(a.subject_name || lead.company_name)}</strong> · <a href="${esc(lead.homepage_url)}" target="_blank" rel="noopener">${esc(lead.homepage_url)}</a> · ${esc(date)}</div>
    <div class="scoreWrap">
      <div>
        <div class="score" style="color:${bandColor}">${a.unscored_reason ? "–" : score}<span style="font-size:20px;color:var(--subtle)">/100</span></div>
        <span class="badge" style="background:${bandColor}">${a.unscored_reason ? L("Geen score", "No score") : a.blocked ? L("Geblokkeerd", "Blocked") : band}</span>
      </div>
      <div class="scoreside">
        <div class="muted" style="font-size:13px;font-weight:700">${L("Paginascore", "Page score")}</div>
        <div class="scoreExplain">${esc(
          a.unscored_reason ??
            (a.blocked
              ? L(
                  "Een AI-tool kan of mag deze pagina niet gebruiken. Daarom is de score afgetopt. Los eerst de blokkade op.",
                  "An AI tool cannot or may not use this page, so the score is capped. Resolve the block first.",
                )
              : L(
                  "Hoe geschikt deze pagina is om door AI-tools gelezen, begrepen en aangehaald te worden. De score meet de pagina, niet hoe vaak AI je noemt.",
                  "How well this page can be read, understood and cited by AI tools. The score measures the page, not how often AI names you.",
                )),
        )}</div>
        <div class="bar"><i style="width:${score}%"></i></div>
        ${bandScale(score, bandColor, lang)}
      </div>
    </div>
  </section>

  ${
    a.subject_warnings?.length
      ? `<section class="section"><div class="notice" role="note">
          <strong>${L("Let op: de pagina past niet bij wat je invulde", "Note: the page does not match what you entered")}</strong>
          ${a.subject_warnings.map((w) => `<p>${esc(w)}</p>`).join("")}
        </div></section>`
      : ""
  }

  <!-- KEY INSIGHTS — top of the report -->
  <section class="section">
    <div class="card">
      <div class="eyebrow">${L("Belangrijkste inzichten", "Key insights")}</div>
      <p class="lead" style="font-size:16px;margin-top:8px">${esc(a.short_summary)}</p>
      ${a.strengths.length || a.weaknesses.length ? `      <div class="twocol" style="margin-top:16px">
        <div class="subcard">
          <div class="h" style="color:#15803d">${L("Sterk", "Strong")}</div>
          ${ilist(a.strengths, "good", L("Geen sterke punten gevonden.", "No strong points found."))}
        </div>
        <div class="subcard">
          <div class="h" style="color:#c2410c">${L("Grootste kansen", "Biggest opportunities")}</div>
          ${ilist(a.weaknesses, "opp", L("Geen kansen gevonden.", "No opportunities found."))}
        </div>
      </div>` : ""}
    </div>
  </section>

  ${
    a.llm_visibility?.length || a.ai_answer_comparison?.improved?.answer
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Wat AI over je zegt", "What AI says about you")}</h2><span class="section-sub">${esc(a.subject_name || lead.company_name)}${L(", steekproef bij meerdere AI-systemen", ", sample across several AI systems")}</span></div>
          <p class="muted" style="font-size:12.5px;margin:0 0 12px">${L(
            "Eén vraag per systeem, één keer gesteld, zonder je webadres. AI-antwoorden wisselen per keer. Lees dit als steekproef, niet als meting.",
            "One question per system, asked once, without your web address. AI answers vary each time. Read this as a sample, not a measurement.",
          )}</p>
          ${
            a.llm_visibility?.length
              ? `<div class="llmwrap"><table class="llm">
                  <thead><tr><th>${L("AI-systeem", "AI system")}</th><th>${L("Wat het teruggeeft", "What it returns")}</th><th>${L("Kent je?", "Knows you?")}</th></tr></thead>
                  <tbody>${a.llm_visibility
                    .map(
                      (r) => `<tr>
                        <td class="eng">${esc(r.engine)}</td>
                        <td class="ans">${esc(clip(r.answer, 400))}</td>
                        <td class="fnd">${r.found ? `<span class="pill yes">${L("Ja", "Yes")}</span>` : `<span class="pill no">${L("Nee", "No")}</span>`}</td>
                      </tr>`,
                    )
                    .join("")}</tbody>
                </table></div>`
              : `<p class="muted">${L("Er zijn voor deze scan geen live AI-antwoorden opgehaald.", "No live AI answers were fetched for this scan.")}</p>`
          }
          ${
            a.ai_answer_comparison?.improved?.answer
              ? `<div class="ideal">
                  <div class="h">${L("Zo zou het idealiter moeten klinken", "How it should ideally sound")}</div>
                  <blockquote>${esc(clip(a.ai_answer_comparison.improved.answer, 600))}</blockquote>
                  ${tagLine(a.ai_answer_comparison.improved.tags, "✓")}
                  <p class="idealnote">${L(
                    "Zo kan een AI-tool je aanbod samenvatten als de adviezen hieronder zijn uitgevoerd. Tekst tussen [invullen: ...] vraagt om een feit van jou.",
                    "This is how an AI tool could summarise your offer once the advice below is carried out. Text between [fill in: ...] needs a fact from you.",
                  )}</p>
                </div>`
              : ""
          }
        </div></section>`
      : ""
  }

  <!-- QUICK WINS — also near the top -->
  ${a.quick_wins.length ? `<section class="section">
    <div class="card">
      <div class="section-head"><h2>${L("Snelle winst, nu te doen", "Quick wins to do now")}</h2><span class="section-sub">${L("kleine acties, grote impact", "small actions, big impact")}</span></div>
      ${numlist(a.quick_wins, "")}
    </div>
  </section>` : ""}

  ${
    a.actions?.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Adviezen om uit te voeren", "Advice to carry out")}</h2><span class="section-sub">${L("in twee stappen, binnen elke stap op volgorde van belang", "in two steps, ordered by importance within each step")}</span></div>
          <div class="acts">
          ${actionsBySteps(a.actions, lang)
            .map(({ x, heading }, i) => {
              const stepHeading = heading
                ? `<div class="step-head step-head-acts"><span class="step-num">${L("Stap", "Step")} ${heading.step}</span>${esc(heading.title)}<small>${esc(heading.intro)}</small></div>`
                : "";
              const points = x.points
                ? en
                  ? `${x.points} ${x.points === 1 ? "point" : "points"}`
                  : `${String(x.points).replace(".", ",")} ${x.points === 1 ? "punt" : "punten"}`
                : L("blokkade", "block");
              // Elk inhoudelijk advies toont Nu en Voorstel. Een blokkade (techniek) heeft geen tekst om te vergelijken.
              const content = x.points > 0;
              const before = x.before ? clip(x.before, 400) : "";
              const after = x.after ? clip(x.after, 700) : "";
              const nowBox = before
                ? `<div class="act-text">${esc(before)}</div>`
                : `<div class="act-text act-empty">${L("Dit staat nu niet op de pagina.", "This is not on the page yet.")}</div>`;
              const newBox = after
                ? `<div class="act-text">${fillIns(esc(after))}</div>`
                : `<div class="act-text act-empty">${L('Schrijf deze tekst zelf. Gebruik de toets bij "Klaar als" hieronder.', 'Write this text yourself. Use the test under "Done when" below.')}</div>`;
              return `${stepHeading}<article class="act">
                <header class="act-head">
                  <span class="act-num">${i + 1}</span>
                  <h3 class="act-title">${esc(x.title)}</h3>
                </header>
                <div class="act-chips">
                  <span class="chip chip-pts">${esc(points)}</span>
                  <span class="chip">${esc(x.owner)}</span>
                  <span class="chip">${L("Inspanning", "Effort")}: ${esc(effortLabel(x.effort))}</span>
                  ${x.where ? `<span class="chip chip-where">${esc(clip(x.where, 90))}</span>` : ""}
                </div>
                <p class="act-why">${esc(x.why)}</p>
                ${
                  content || before || after
                    ? `<div class="act-compare">
                        <div class="act-box act-now"><div class="act-label">${L("Nu op de pagina", "On the page now")}</div>${nowBox}</div>
                        <div class="act-box act-new"><div class="act-label">${L("Voorstel", "Proposal")}</div>${newBox}</div>
                      </div>`
                    : ""
                }
                <div class="act-done"><span class="act-check">✓</span><span><strong>${L("Klaar als", "Done when")}:</strong> ${esc(x.done_when)}</span></div>
              </article>`;
            })
            .join("")}
          </div>
        </div></section>`
      : ""
  }

  <!-- SCORE BREAKDOWN -->
  ${a.category_scores.length ? `  <section class="section">
    <div class="card">
      <div class="section-head"><h2>${L("Hoe de score is opgebouwd", "How the score is built up")}</h2><span class="section-sub">${L("per onderdeel, kleur toont de prestatie", "per part, colour shows the performance")}</span></div>
      ${
        a.category_scores.length
          ? scoreGroups(a.category_scores, lang)
              .map(
                (g) =>
                  (g.title ? `<div class="step-head"><span class="step-num">${L("Stap", "Step")} ${g.step}</span>${esc(g.title)}</div>` : "") +
                  g.rows
                    .map(
                      (c) => `<div class="rowscore">
                  <div class="lbl">${esc(c.label)}<small>${esc(c.summary)}</small></div>
                  <div class="bar"><i style="width:${pct(c.score, c.max)}%;background:${barColor(c.score, c.max)}"></i></div>
                  <div class="num">${c.score}<span class="muted">/${c.max}</span></div>
                </div>`,
                    )
                    .join(""),
              )
              .join("") +
            `<div class="rowtotal"><span>${L("Totaalscore", "Total score")}</span><span style="color:${bandColor}">${score}/100</span></div>`
          : `<p class="muted">${L("Geen onderverdeling beschikbaar.", "No breakdown available.")}</p>`
      }
    </div>
  </section>` : ""}

  <!-- TECHNICAL CHECK -->
  <section class="section">
    <div class="card">
      <div class="section-head"><h2>${L("Technische check", "Technical check")}</h2><span class="section-sub">${L("kan AI je pagina lezen & vertrouwen?", "can AI read & trust your page?")}</span></div>
      ${
        a.technical_checks.length
          ? (hasBlocker
              ? `<div class="callout">${L(
                  "<strong>Let op — er is een harde blokker.</strong> Zolang die niet is opgelost, kunnen AI-tools je pagina niet of nauwelijks gebruiken. Dit weegt zwaarder dan de inhoudelijke score.",
                  "<strong>Note — there is a hard blocker.</strong> Until it is resolved, AI tools can barely use your page, if at all. This weighs more than the content score.",
                )}</div>`
              : "") +
            techSorted
              .map(
                (t) => `<div class="tcheck${t.status === "blokker" ? " blk" : ""}">
                  <div class="lbl">${esc(t.label)}</div>
                  <div class="det">${techBadge(t.status, lang)} ${esc(t.detail)}</div>
                </div>`,
              )
              .join("") +
            (a.hygiene?.length
              ? `<p class="muted" style="font-size:12.5px;margin:14px 0 4px;font-weight:700">${L("Gemeld, telt niet mee in de score", "Reported, does not count towards the score")}</p>` +
                a.hygiene.map((t) => `<div class="tcheck"><div class="lbl">${esc(t.label)}</div><div class="det">${esc(t.detail)}</div></div>`).join("")
              : "") +
            `<p class="muted" style="font-size:12.5px;margin-top:12px">${L(
              "Deze checks zijn door code gemeten, niet door een taalmodel ingeschat. Snelheid (Core Web Vitals) is niet gemeten.",
              "These checks were measured by code, not estimated by a language model. Speed (Core Web Vitals) was not measured.",
            )}</p>`
          : `<p class="muted">${L("Geen technische check beschikbaar.", "No technical check available.")}</p>`
      }
    </div>
  </section>

  <!-- DETAIL -->
  ${a.what_ai_understands ? `  <section class="section">
    <div class="card">
      <div class="section-head"><h2>${L("Wat AI van je site begrijpt", "What AI understands about your site")}</h2></div>
      <p>${esc(a.what_ai_understands)}</p>
      ${a.likely_ai_positioning ? `<p class="quote">${esc(a.likely_ai_positioning)}</p>` : ""}
    </div>
  </section>` : ""}

  ${
    a.missing_signals.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Ontbrekende signalen", "Missing signals")}</h2><span class="section-sub">${L("vertrouwen & bewijs", "trust & evidence")}</span></div>
          ${ilist(a.missing_signals, "opp", "")}
        </div></section>`
      : ""
  }

  ${
    a.content_gaps.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>Content gaps</h2><span class="section-sub">${L("wat nog mist", "what is still missing")}</span></div>
          ${ilist(a.content_gaps, "gap", "")}
        </div></section>`
      : ""
  }

  ${
    a.recommended_pages.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Aanbevolen pagina's om te maken", "Recommended pages to create")}</h2><span class="section-sub">${L("vergroot je AI-vindbaarheid", "increase your AI findability")}</span></div>
          ${ilist(a.recommended_pages, "gap", "")}
        </div></section>`
      : ""
  }

  ${
    a.suggested_homepage_copy_improvements.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Verbetervoorstellen voor je homepage-copy", "Suggested improvements to your homepage copy")}</h2></div>
          ${a.suggested_homepage_copy_improvements.map((s) => `<p class="quote">${esc(s)}</p>`).join("")}
        </div></section>`
      : ""
  }

  ${
    a.recommended_faq_questions.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Klantvragen die je pagina nog niet beantwoordt", "Customer questions your page does not answer yet")}</h2><span class="section-sub">${L("beantwoord ze op de pagina", "answer them on the page")}</span></div>
          ${ilist(
            a.recommended_faq_questions.map((q) => ({ title: q.question, sub: q.why })),
            "gap",
            "",
          )}
        </div></section>`
      : ""
  }

  ${
    a.thirty_day_action_plan.length
      ? `<section class="section"><div class="card highlight">
          <div class="section-head"><h2>${L("30-dagen actieplan", "30-day action plan")}</h2><span class="section-sub">${L("jouw stappenplan voor de komende maand", "your step-by-step plan for the coming month")}</span></div>
          <ul class="ilist">
            ${a.thirty_day_action_plan
              .map(
                (act, i) => `<li>
                  <span class="mk mk-num">${i + 1}</span>
                  <span class="t"><strong>${esc(act.title)}</strong>
                    <small>${esc(act.why)} · <em>${L("inspanning", "effort")}: ${esc(effortLabel(act.effort))}</em></small></span>
                </li>`,
              )
              .join("")}
          </ul>
        </div></section>`
      : ""
  }

  <div class="cta">
    <strong>${esc(copy.ctaTitle)}</strong>
    <p style="margin:.5em 0 14px">${esc(copy.ctaBody)}</p>
    <a href="${esc(strategyUrl)}" style="display:inline-block;background:var(--brand);color:#fff;font-weight:700;padding:11px 20px;border-radius:999px;text-decoration:none">${esc(copy.ctaButton)}</a>
    <div class="cta-url">${L("Of ga naar", "Or go to")} <a href="${esc(strategyUrl)}">${esc(strategyUrl.replace(/^https?:\/\//, ""))}</a></div>
  </div>

  ${
    a.scope_notes?.length
      ? `<section class="section"><div class="card">
          <div class="section-head"><h2>${L("Wat deze scan wel en niet meet", "What this scan does and does not measure")}</h2></div>
          ${ilist(a.scope_notes, "gap", "")}
        </div></section>`
      : ""
  }

  <div class="foot">
    ${esc(copy.foot)}
  </div>
</div>
</body>
</html>`;
}

type Item = string | { title: string; sub?: string };

/** Marker-coded bullet list. kind: good (✓) | opp (→) | gap (+). */
function ilist(items: Item[], kind: "good" | "opp" | "gap", empty: string): string {
  if (!items.length) return empty ? `<p class="muted">${esc(empty)}</p>` : "";
  const mark = kind === "good" ? "✓" : kind === "opp" ? "→" : "+";
  const cls = kind === "good" ? "mk-good" : kind === "opp" ? "mk-opp" : "mk-gap";
  return `<ul class="ilist">${items
    .map((it) => {
      const title = typeof it === "string" ? it : it.title;
      const sub = typeof it === "string" ? "" : it.sub;
      return `<li><span class="mk ${cls}">${mark}</span><span class="t">${esc(title)}${
        sub ? `<small>${esc(sub)}</small>` : ""
      }</span></li>`;
    })
    .join("")}</ul>`;
}

/** Numbered priority list (for quick wins / actions). */
function numlist(items: string[], empty: string): string {
  if (!items.length) return `<p class="muted">${esc(empty)}</p>`;
  return `<ul class="ilist">${items
    .map(
      (it, i) =>
        `<li><span class="mk mk-num">${i + 1}</span><span class="t">${esc(it)}</span></li>`,
    )
    .join("")}</ul>`;
}

function pct(score: number, max: number): number {
  if (!max) return 0;
  return Math.max(0, Math.min(100, Math.round((score / max) * 100)));
}

/** A "✗ label · label · label" / "✓ …" line for the before/after cards. */
function tagLine(tags: string[] | undefined, mark: string): string {
  if (!tags || !tags.length) return "";
  return `<div class="tags">${mark} ${tags.map(esc).join(" · ")}</div>`;
}

/**
 * Keeps a (possibly long, web-grounded) answer tidy in its card.
 * Shortens text to at most n characters without cutting a word in half.
 * Prefers the last sentence end in the last 40% of the limit, else the last
 * word boundary; only a single word longer than n is cut mid-word.
 */
export function clip(s: string, n: number): string {
  const t = String(s ?? "").trim();
  if (t.length <= n) return t;
  const head = t.slice(0, n);
  const sentenceEnd = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (sentenceEnd >= n * 0.6) return `${head.slice(0, sentenceEnd + 1)} …`;
  const space = /\s/.test(t[n]) ? n : head.lastIndexOf(" ");
  const cut = space > 0 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:.!?–—-]+$/u, "")}…`;
}

/** Colour a category bar by how well it scored (green ≥70%, amber ≥45%, red). */
function barColor(score: number, max: number): string {
  const ratio = max ? score / max : 0;
  return ratio >= 0.7 ? "var(--good)" : ratio >= 0.45 ? "var(--warn)" : "var(--bad)";
}

/** The 0–44 / 45–69 / 70–100 band scale, with the active band highlighted. */
function bandScale(score: number, activeColor: string, lang: ReportLanguage): string {
  const en = lang === "en";
  const segs = [
    { label: en ? "0–44 Needs work" : "0–44 Te verbeteren", active: score < 45 },
    { label: en ? "45–69 Average" : "45–69 Gemiddeld", active: score >= 45 && score < 70 },
    { label: en ? "70–100 Strong" : "70–100 Sterk", active: score >= 70 },
  ];
  return `<div class="bands">${segs
    .map(
      (s) =>
        `<span class="band-seg"${s.active ? ` style="background:${activeColor};color:#fff"` : ""}>${s.label}</span>`,
    )
    .join("")}</div>`;
}

function techBadge(status: string, lang: ReportLanguage): string {
  const en = lang === "en";
  const map: Record<string, { bg: string; label: string }> = {
    goed: { bg: "#16a34a", label: en ? "Good" : "Goed" },
    aandacht: { bg: "#d97706", label: en ? "Attention" : "Aandacht" },
    blokker: { bg: "#dc2626", label: en ? "Blocker" : "Blokker" },
    onbekend: { bg: "#94a3b8", label: en ? "Unknown" : "Onbekend" },
  };
  const s = map[status] ?? map.onbekend;
  return `<span class="tbadge" style="background:${s.bg}">${s.label}</span>`;
}

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const STEP_INTRO: Record<1 | 2, string> = {
  1: "Een AI-tool gebruikt alleen pagina's die hij vindt en kan lezen. Begin daarom hier. Vermeldingen op andere sites tellen ook mee, maar die ziet deze scan niet.",
  2: "Is je pagina gevonden, dan kiest de AI-tool welke pagina's hij als bron gebruikt. Deze adviezen maken je pagina daar geschikter voor.",
};
const STEP_INTRO_EN: Record<1 | 2, string> = {
  1: "An AI tool only uses pages it finds and can read, so start here. Mentions on other sites count too, but this scan cannot see them.",
  2: "Once your page is found, the AI tool chooses which pages it uses as a source. This advice makes your page a better fit for that.",
};

/**
 * Deelt de onderdelen van de score in over de twee stappen. Een rapport van een
 * oudere scorecard kent die indeling niet en blijft één lijst.
 */
function scoreGroups(rows: CategoryScore[], lang: ReportLanguage): Array<{ step: number; title: string; rows: CategoryScore[] }> {
  const steps = rows.map((r) => stepOfDimension(r.key));
  if (steps.some((s) => s === null)) return [{ step: 0, title: "", rows }];
  return scoreSteps(lang)
    .map((s) => ({ step: s.step, title: s.title, rows: rows.filter((_, i) => steps[i] === s.step) }))
    .filter((g) => g.rows.length > 0);
}

/** Zet de adviezen in de volgorde van de twee stappen en markeert waar een stap begint. */
function actionsBySteps(
  actions: GeoAction[],
  lang: ReportLanguage,
): Array<{ x: GeoAction; heading: { step: number; title: string; intro: string } | null }> {
  const out: Array<{ x: GeoAction; heading: { step: number; title: string; intro: string } | null }> = [];
  const intro = lang === "en" ? STEP_INTRO_EN : STEP_INTRO;
  for (const s of scoreSteps(lang)) {
    // Een blokkade (0 punten) hoort altijd bij stap 1: zonder toegang wordt de pagina niet gevonden.
    const inStep = actions.filter((a) => (a.points > 0 ? stepOfCriterion(a.criterion) : 1) === s.step);
    inStep.forEach((x, i) => out.push({ x, heading: i === 0 ? { step: s.step, title: s.title, intro: intro[s.step] } : null }));
  }
  return out;
}
