import { describe, expect, it } from "vitest";
import { finalizeAnalysis, subjectWarnings } from "../analysis";
import { analysisInputFor } from "../analysis-input";
import { GEO_SYSTEM_PROMPT, buildAnalysisPrompt, geoSystemPrompt } from "../analysis/prompt";
import { BRANDS } from "../brand";
import { extractPageFacts } from "../facts/page";
import { analyzeRobots } from "../facts/robots";
import { SCORECARD, SCORECARD_EN } from "../knowledge";
import { buildReportHtml } from "../report/service";
import type { ScrapeResult } from "../scrape";
import { scanPageArgsSchema } from "../scan-page";
import type { CriterionResult, CriterionVerdict, GeoAnalysisResult, ReportLanguage } from "../types";
import { geoLeadSchema } from "../validation";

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

function fullReport(language?: ReportLanguage): string {
  const input = language ? analysisInputFor(LEAD, page(), language) : analysisInputFor(LEAD, page());
  const analysis = finalizeAnalysis(modelResult(), input);
  return buildReportHtml({ lead: LEAD, analysis, brand: BRAND, now: NOW });
}

/** Dutch words that only the report's own labels and measured texts use. */
const DUTCH_LABELS = [
  "Belangrijkste inzichten",
  "Adviezen om uit te voeren",
  "Technische check",
  "Klaar als",
  "Paginascore",
  "Totaalscore",
  "Nu op de pagina",
  "Wat deze scan wel en niet meet",
  "Koppenstructuur",
  "Geblokkeerd voor deze pagina",
  "Inspanning",
  "november",
];

describe("report language — the default stays the site's Dutch report", () => {
  it("should render the full Dutch report byte for byte as before", () => {
    expect(fullReport()).toMatchSnapshot();
  });

  it("should keep the Dutch analysis prompt byte for byte as before", () => {
    expect({ system: GEO_SYSTEM_PROMPT, user: buildAnalysisPrompt(analysisInputFor(LEAD, page())) }).toMatchSnapshot();
  });
});

describe("report language — nl passed explicitly", () => {
  it("should render the same report as leaving the language out", () => {
    expect(fullReport("nl")).toBe(fullReport());
  });

  it("should keep the stored analysis free of a language key", () => {
    const analysis = finalizeAnalysis(modelResult(), analysisInputFor(LEAD, page(), "nl"));
    expect("language" in analysis).toBe(false);
  });
});

describe("report language — English", () => {
  it("should set the html lang attribute to en", () => {
    expect(fullReport("en")).toContain('<html lang="en">');
  });

  it("should write the date in English", () => {
    expect(fullReport("en")).toContain("27 November 2026");
  });

  it.each(DUTCH_LABELS)("should not contain the Dutch label %s", (label) => {
    expect(fullReport("en")).not.toContain(label);
  });

  it("should use the English section titles", () => {
    const html = fullReport("en");
    for (const label of ["Key insights", "Advice to carry out", "Technical check", "Done when", "Page score", "Total score"]) {
      expect(html).toContain(label);
    }
  });

  it("should keep the report English when a stored analysis is rendered again", () => {
    const analysis = finalizeAnalysis(modelResult(), analysisInputFor(LEAD, page(), "en"));
    const stored = JSON.parse(JSON.stringify(analysis)) as GeoAnalysisResult;
    expect(buildReportHtml({ lead: LEAD, analysis: stored, brand: BRAND, now: NOW })).toContain('<html lang="en">');
  });

  it("should mark English fill-in placeholders like Dutch ones", () => {
    const result = modelResult();
    // Every action, so the test does not depend on which advice the fact layer keeps.
    for (const action of result.actions) action.after = "Text with [fill in: price].";
    const analysis = finalizeAnalysis(result, analysisInputFor(LEAD, page(), "en"));
    expect(buildReportHtml({ lead: LEAD, analysis, brand: BRAND, now: NOW })).toContain('<span class="fill">[fill in: price]</span>');
  });
});

describe("analysis prompt — English", () => {
  it("should return the Dutch system prompt unchanged for nl", () => {
    expect(geoSystemPrompt("nl")).toBe(GEO_SYSTEM_PROMPT);
  });

  it("should drop the fixed Dutch for proposals in English", () => {
    expect(geoSystemPrompt("en")).not.toContain("B1-Nederlands");
  });

  it("should ask for English reader-facing fields in English", () => {
    expect(geoSystemPrompt("en")).toContain("Report language: English");
  });

  it("should end the English user prompt with the language instruction", () => {
    const prompt = buildAnalysisPrompt(analysisInputFor(LEAD, page(), "en"));
    expect(prompt.split("\n").at(-1)).toMatch(/^Write the report in English/);
  });
});

describe("English knowledge base", () => {
  it("should have a name, fix and done-when for every criterion", () => {
    const ids = SCORECARD.dimensions.flatMap((d) => d.criteria.map((c) => c.id));
    const missing = ids.filter((id) => {
      const c = (SCORECARD_EN.criteria as Record<string, { name?: string; fix?: string; done_when?: string }>)[id];
      return !c?.name || !c.fix || !c.done_when;
    });
    expect(missing).toEqual([]);
  });

  it("should have an English label for every dimension", () => {
    const missing = SCORECARD.dimensions.filter((d) => !(SCORECARD_EN.dimensions as Record<string, string>)[d.key]);
    expect(missing).toEqual([]);
  });
});

describe("report language — input", () => {
  it("should accept en on the scan tool", () => {
    expect(scanPageArgsSchema.parse({ url: URL_, language: "en" }).language).toBe("en");
  });

  it("should reject an unknown language on the scan tool", () => {
    expect(scanPageArgsSchema.safeParse({ url: URL_, language: "de" }).success).toBe(false);
  });

  it("should leave the language out of the site lead when not sent", () => {
    const parsed = geoLeadSchema.safeParse({
      name: "Bezoeker",
      email: "a@example.nl",
      job_title: "Eigenaar",
      company_name: "Voorbeeld BV",
      homepage_url: URL_,
      offer_description: "Websites",
      target_audience: "Mkb",
      desired_queries: "Welk bureau?",
      consent: true,
    });
    expect(parsed.success && parsed.data.language).toBe(undefined);
  });
});

describe("report language — page-match warnings", () => {
  it("should write the warnings in English for an English report", () => {
    const warnings = subjectWarnings(analysisInputFor(LEAD, page(), "en"), "Ander Merk", "The page sells shoes.");
    expect(warnings.map((w) => w.split(" ").slice(0, 3).join(" "))).toEqual(["You entered \"Voorbeeld", "You described the"]);
  });

  it("should keep the Dutch warnings without a language", () => {
    const warnings = subjectWarnings(analysisInputFor(LEAD, page()), "Ander Merk", "De pagina verkoopt schoenen.");
    expect(warnings.map((w) => w.split(" ").slice(0, 3).join(" "))).toEqual(["Je vulde \"Voorbeeld", "Je beschreef het"]);
  });
});
