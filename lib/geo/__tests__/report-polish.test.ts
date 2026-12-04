import { describe, expect, it, vi } from "vitest";
import { finalizeAnalysis, keepBeforeOnPage, subjectWarnings } from "../analysis";
import { buildAnalysisPrompt, GEO_SYSTEM_PROMPT } from "../analysis/prompt";
import { parseAnalysisResult } from "../analysis/provider";
import { BRANDS } from "../brand";
import { extractPageFacts } from "../facts/page";
import { analyzeRobots } from "../facts/robots";
import { SCORECARD } from "../knowledge";
import { buildPreview, buildReportHtml } from "../report/service";
import { clip } from "../report/template";
import { scanPage } from "../scan-page";
import type { CriterionVerdict, GeoAnalysisInput } from "../types";

// A shop page scanned for a magazine: the brand on the page differs in offer, not in name.
const URL_ = "https://www.loopwinkel.example/";
const HTML = `<html><head><title>Loopwinkel | Hardloopschoenen en kleding</title>
<meta name="description" content="Voor iedere hardloper, van beginner tot marathonloper.">
<meta property="og:site_name" content="Loopwinkel"></head>
<body><h1>Loopwinkel</h1><h2>Ontdek onze merken</h2><p>Hardloopschoenen en kleding van alle grote merken. Kom langs voor een loopanalyse in de winkel.</p></body></html>`;
const PAGE_TEXT = "# Loopwinkel\n## Ontdek onze merken\nHardloopschoenen en kleding van alle grote merken. Kom langs voor een loopanalyse in de winkel.";

const all = SCORECARD.dimensions.flatMap((d) => d.criteria);
const verdicts = (over: Record<string, CriterionVerdict>) =>
  all.map((c) => ({ id: c.id, verdict: over[c.id] ?? ("voldoet" as CriterionVerdict), finding: `bevinding ${c.id}`, quote: "" }));

function inputFor(over: Partial<GeoAnalysisInput> = {}): GeoAnalysisInput {
  return {
    homepage_url: URL_,
    company_name: "Loopwinkel",
    offer_description: "Een tijdschrift over hardlopen",
    target_audience: "hardlopers",
    desired_queries: "Welk schema past bij een marathon?",
    page_content: PAGE_TEXT,
    facts: extractPageFacts(HTML, URL_),
    robots: analyzeRobots("", URL_),
    ...over,
  };
}

describe("clip", () => {
  it("should leave text within the limit untouched", () => {
    expect(clip("Kort antwoord.", 50)).toBe("Kort antwoord.");
  });
  it("should never cut a word in half", () => {
    const out = clip("Het merk staat bekend om inspirerende verhalen om lopers te helpen hun doelen te bereiken", 80);
    expect(out).toMatch(/…$/);
    expect(out).not.toContain("bere…");
    expect("Het merk staat bekend om inspirerende verhalen om lopers te helpen hun doelen te bereiken").toContain(out.slice(0, -1));
  });
  it("should stop at a sentence end late in the limit", () => {
    const text = "Eerste zin over het merk en wat het doet voor lopers. Tweede zin die te lang is om nog te passen in de ruimte.";
    expect(clip(text, 70)).toBe("Eerste zin over het merk en wat het doet voor lopers. …");
  });
  it("should keep the full word when the limit falls on a space", () => {
    expect(clip("een twee drie", 8)).toBe("een twee…");
  });
});

describe("advice never contradicts the technical check", () => {
  it("should give no title advice when the title check is good", () => {
    const r = parseAnalysisResult({
      short_summary: "x",
      criteria: verdicts({ G2: "deels", C1: "niet" }),
      actions: [{ criterion: "G2", title: "Herschrijf de title", why: "w", where: "title", before: "Loopwinkel | Hardloopschoenen en kleding", after: "Nieuwe title", effort: "laag" }],
    });
    finalizeAnalysis(r, inputFor());
    expect(r.technical_checks.find((c) => c.label === "Titel en beschrijving")?.status).toBe("goed");
    expect(r.criteria.find((c) => c.id === "G2")?.verdict).toBe("voldoet");
    expect(r.actions.map((a) => a.criterion)).not.toContain("G2");
  });
  it("should leave title advice in place when the description is missing", () => {
    const html = HTML.replace(/<meta name="description"[^>]*>/, "");
    const r = parseAnalysisResult({ short_summary: "x", criteria: verdicts({ G2: "niet" }) });
    finalizeAnalysis(r, inputFor({ facts: extractPageFacts(html, URL_) }));
    expect(r.actions.map((a) => a.criterion)).toContain("G2");
  });
  it("should show 'not on the page' instead of quoting text the page does not have", () => {
    const r = parseAnalysisResult({
      short_summary: "x",
      criteria: verdicts({ C1: "niet", B1: "niet" }),
      actions: [
        { criterion: "C1", title: "t", why: "w", where: "", before: "Daarom kiezen lopers al jaren voor ons team.", after: "a", effort: "midden" },
        { criterion: "B1", title: "t", why: "w", where: "", before: "Ontdek onze merken", after: "a", effort: "laag" },
      ],
    });
    finalizeAnalysis(r, inputFor());
    expect(r.actions.find((a) => a.criterion === "C1")?.before).toBe("");
    expect(r.actions.find((a) => a.criterion === "B1")?.before).toBe("Ontdek onze merken");
  });
  it("should accept a real quote the model shortened or re-punctuated", () => {
    const a = keepBeforeOnPage({ before: "…kleding van alle grote merken!" }, inputFor());
    expect(a.before).not.toBe("");
  });
  it("should keep a blocker's robots.txt quote", () => {
    const r = parseAnalysisResult({ short_summary: "x", criteria: verdicts({}) });
    finalizeAnalysis(r, inputFor({ robots: analyzeRobots("User-agent: *\nDisallow: /", URL_) }));
    expect(r.actions[0].before).toContain("Disallow");
  });
  it("should tell the model the check results and the two rules", () => {
    const prompt = buildAnalysisPrompt(inputFor());
    expect(prompt).toContain("Titel en beschrijving: goed");
    expect(prompt).toContain("Een tijdschrift over hardlopen");
    expect(GEO_SYSTEM_PROMPT).toContain("Spreek de technische check niet tegen");
    expect(GEO_SYSTEM_PROMPT).toContain("Verwijs alleen naar tekst die op de pagina staat");
    expect(GEO_SYSTEM_PROMPT).toContain("offer_mismatch");
  });
});

describe("site and company mismatch warning", () => {
  it("should warn when the page offers something else than entered", () => {
    const r = parseAnalysisResult({ short_summary: "x", criteria: verdicts({}), offer_mismatch: "De pagina is een winkel in hardloopschoenen en kleding." });
    finalizeAnalysis(r, inputFor());
    expect(r.subject_warnings).toHaveLength(1);
    expect(r.subject_warnings?.[0]).toContain("Een tijdschrift over hardlopen");
    expect(r.subject_warnings?.[0]).toContain("winkel in hardloopschoenen");
    expect(r).not.toHaveProperty("offer_mismatch");
  });
  it("should warn when the page names another brand", () => {
    const w = subjectWarnings(inputFor({ company_name: "Loopblad" }), "Loopwinkel");
    expect(w[0]).toContain('De pagina hoort bij "Loopwinkel"');
  });
  it("should warn when the page never names the company", () => {
    const facts = extractPageFacts(HTML.replace(/<meta property="og:site_name"[^>]*>/, ""), URL_);
    const w = subjectWarnings(inputFor({ company_name: "Hardloopblad", facts }), "Hardloopblad");
    expect(w[0]).toContain('noemt "Hardloopblad" nergens');
  });
  it("should not warn when the company field holds the host (the scan tool's default)", () => {
    const facts = extractPageFacts(HTML.replace(/<meta property="og:site_name"[^>]*>/, ""), URL_);
    expect(subjectWarnings(inputFor({ company_name: "loopwinkel.example", facts, offer_description: "" }), "loopwinkel.example")).toEqual([]);
  });
  it("should not warn when everything matches", () => {
    const r = parseAnalysisResult({ short_summary: "x", criteria: verdicts({}), offer_mismatch: "" });
    finalizeAnalysis(r, inputFor({ offer_description: "Hardloopschoenen en kleding" }));
    expect(r.subject_warnings).toEqual([]);
  });
  it("should not warn when the page could not be fetched", () => {
    expect(subjectWarnings(inputFor({ facts: null, company_name: "Iets anders" }), "Iets anders")).toEqual([]);
  });
  it("should show the warning near the top of the report and in the chat preview", () => {
    const r = parseAnalysisResult({ short_summary: "x", criteria: verdicts({}), offer_mismatch: "De pagina is een winkel." });
    finalizeAnalysis(r, inputFor());
    const html = buildReportHtml({ lead: { name: "", company_name: "Loopwinkel", homepage_url: URL_ }, analysis: r, brand: BRANDS.mat });
    const at = html.indexOf('class="notice"');
    expect(at).toBeGreaterThan(html.indexOf('class="card cover"'));
    expect(at).toBeLessThan(html.indexOf("Belangrijkste inzichten"));
    expect(buildPreview(r).subject_warnings?.[0]).toContain("De pagina is een winkel.");
  });
});

describe("report print layout", () => {
  const r = parseAnalysisResult({ short_summary: "x", criteria: verdicts({}) });
  finalizeAnalysis(r, inputFor());
  const html = buildReportHtml({ lead: { name: "", company_name: "Loopwinkel", homepage_url: URL_ }, analysis: r, brand: BRANDS.mat });
  it("should not name NXTLI anywhere in the Marketing AI Team report", () => {
    expect(html).not.toMatch(/NXTLI/i);
  });
  it("should print page numbers", () => {
    expect(html).toContain('@bottom-right { content: counter(page) " / " counter(pages)');
  });
  it("should keep headings with their content and let tall cards flow", () => {
    expect(html).toMatch(/\.section-head[^{]*\{ break-after: avoid; \}/);
    expect(html).toContain(".card { break-inside: auto; }");
    expect(html).toMatch(/\.ideal[^{]*\{ break-inside: avoid; \}/);
  });
});

describe("site and company mismatch on the scan tool (MCP) path", () => {
  it("should put the warning in the tool's report and preview", async () => {
    const result = await scanPage(
      { url: URL_, company: "Hardloopblad", offer: "Een tijdschrift over hardlopen" },
      {
        fetchPage: vi.fn(async () => ({ text: PAGE_TEXT, metadata: { fetched: true, status: 200 }, robotsTxt: "", llmsTxtPresent: false, facts: extractPageFacts(HTML.replace(/<meta property="og:site_name"[^>]*>/, ""), URL_), robots: analyzeRobots("", URL_) })),
        guard: vi.fn(async () => true),
        // What the MCP route's runGeoAnalysis does after the model: finalizeAnalysis.
        analyze: async (input) => ({ result: finalizeAnalysis(parseAnalysisResult({ short_summary: "x", criteria: verdicts({}), offer_mismatch: "De pagina is een winkel." }), input), providerId: "mock", degraded: false }),
        makePdf: vi.fn(async () => ({ pdfUrl: null })),
        brand: BRANDS.mat,
        now: () => new Date("2026-12-04T10:00:00Z"),
      },
    );
    expect(result.preview.subject_warnings).toHaveLength(2);
    expect(result.preview.subject_warnings?.[0]).toContain('noemt "Hardloopblad" nergens');
    expect(result.report_html).toContain('class="notice"');
  });
});
