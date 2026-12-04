import { describe, expect, it } from "vitest";
import { finalizeAnalysis } from "../analysis";
import { analysisInputFor } from "../analysis-input";
import { GEO_SYSTEM_PROMPT, buildAnalysisPrompt } from "../analysis/prompt";
import { BRANDS } from "../brand";
import { extractPageFacts } from "../facts/page";
import { analyzeRobots } from "../facts/robots";
import { SCORECARD } from "../knowledge";
import { buildReportHtml } from "../report/service";
import type { ScrapeResult } from "../scrape";
import type { CriterionResult, CriterionVerdict, GeoAnalysisResult } from "../types";

const NOW = new Date("2026-11-27T12:00:00Z");
const URL_ = "https://www.example.nl/diensten";
const PAGE_HTML = `<html><head><title>Diensten van Voorbeeld</title><meta name="description" content="Websites voor het mkb."></head>
<body><h1>Onze diensten</h1><h3>Prijzen</h3><p>Wij maken websites voor het mkb. Lees meer over ons werk.</p>
<a href="/over">klik hier</a><img src="/a.png"><p>Bijgewerkt op 1 maart 2024</p></body></html>`;
const SITE_BRAND = Object.values(BRANDS)[0];
// A neutral booking link, so the snapshot holds no real calendar address.
const BRAND = { ...SITE_BRAND, cta: { ...SITE_BRAND.cta, url: "https://example.nl/afspraak/" } };

const LEAD = {
  name: "Bezoeker",
  company_name: "Voorbeeld BV",
  homepage_url: URL_,
  offer_description: "Websites voor het mkb",
  target_audience: "Mkb-ondernemers",
  desired_queries: "Welk bureau maakt websites voor het mkb?",
  competitors: "concurrent.nl, voorbeeld.com",
};

function page(): ScrapeResult {
  return {
    text: "Onze diensten. Wij maken websites voor het mkb.",
    metadata: { fetched: true, status: 200, title: "Diensten van Voorbeeld" },
    robotsTxt: "User-agent: GPTBot\nDisallow: /",
    llmsTxtPresent: false,
    facts: extractPageFacts(PAGE_HTML, URL_),
    robots: analyzeRobots("User-agent: GPTBot\nDisallow: /", URL_),
  };
}

const VERDICTS: CriterionVerdict[] = ["voldoet", "deels", "niet", "nvt"];

/** A model result that fills every section of the report, so a snapshot covers every label. */
function modelResult(): GeoAnalysisResult {
  const criteria: CriterionResult[] = SCORECARD.dimensions.flatMap((d) =>
    d.criteria.map((c, i) => ({ id: c.id, verdict: VERDICTS[i % 4], finding: `Bevinding bij ${c.id}.`, quote: "" })),
  );
  return {
    rubric_version: "",
    visibility_score: 0,
    category_scores: [],
    criteria,
    actions: criteria
      .filter((c) => c.verdict === "niet" || c.verdict === "deels")
      .slice(0, 3)
      .map((c, i) => ({
        title: `Advies ${c.id}`,
        criterion: c.id,
        why: "Omdat het ontbreekt.",
        where: "Onder de kop",
        before: i === 0 ? "" : "Oude tekst",
        after: i === 2 ? "" : "Nieuwe tekst met [invullen: prijs].",
        owner: "",
        effort: "laag" as const,
        done_when: "",
        points: 0,
        evidence_grade: "",
        source: "",
      })),
    blocked: false,
    unscored_reason: null,
    technical_checks: [],
    hygiene: [],
    scope_notes: [],
    short_summary: "Korte samenvatting.",
    what_ai_understands: "Wat AI begrijpt.",
    likely_ai_positioning: "Waarschijnlijke positionering.",
    ai_answer_comparison: {
      current: { answer: "Nu.", tags: ["vaag"] },
      improved: { answer: "Beter, met [invullen: cijfer].", tags: ["concreet", "bewijs"] },
    },
    llm_visibility: [
      { engine: "ChatGPT", answer: "Kent het niet.", found: false },
      { engine: "Gemini", answer: "Voorbeeld BV maakt websites.", found: true },
    ],
    strengths: ["Duidelijke kop."],
    weaknesses: ["Geen prijs."],
    missing_signals: ["Geen reviews."],
    content_gaps: ["Geen FAQ."],
    recommended_pages: ["Een prijspagina."],
    recommended_faq_questions: [{ question: "Wat kost een website?", why: "Kopers vragen het." }],
    quick_wins: [],
    thirty_day_action_plan: [],
    suggested_homepage_copy_improvements: ["Zet de prijs bovenaan."],
  };
}

function fullReport(): string {
  const input = analysisInputFor(LEAD, page());
  const analysis = finalizeAnalysis(modelResult(), input);
  return buildReportHtml({ lead: LEAD, analysis, brand: BRAND, now: NOW });
}

describe("report language — the default stays the site's Dutch report", () => {
  it("should render the full Dutch report byte for byte as before", () => {
    expect(fullReport()).toMatchSnapshot();
  });

  it("should keep the Dutch analysis prompt byte for byte as before", () => {
    expect({ system: GEO_SYSTEM_PROMPT, user: buildAnalysisPrompt(analysisInputFor(LEAD, page())) }).toMatchSnapshot();
  });
});
