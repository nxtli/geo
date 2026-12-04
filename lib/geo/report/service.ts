import type {
  GeoAnalysisResult,
  GeoLeadInput,
  GeoScanResponse,
  ReportLanguage,
} from "../types";
import { renderReportHtml } from "./template";
import type { Brand } from "../brand";
import { cleanForReader } from "./reader-text";

/**
 * Report service — turns a raw AI analysis into the stored report record, the
 * branded HTML, and the short chat preview.
 */

export function buildReportHtml(params: {
  lead: Pick<GeoLeadInput, "company_name" | "homepage_url" | "name">;
  analysis: GeoAnalysisResult;
  now?: Date;
  brand?: Brand;
}): string {
  // A stored report keeps its language, so a re-render reads it from the analysis.
  const language = params.analysis.language ?? "nl";
  const date = formatDate(params.now ?? new Date(), language);
  return renderReportHtml({ lead: params.lead, analysis: cleanForReader(params.analysis), date, brand: params.brand, language });
}

/** Maps an analysis onto the `geo_scan_reports` columns. */
export function buildReportRecord(params: {
  scanRequestId: string | null;
  leadId: string | null;
  analysis: GeoAnalysisResult;
  reportHtml: string;
  pdfUrl: string | null;
}): Record<string, unknown> {
  const a = params.analysis;
  return {
    scan_request_id: params.scanRequestId,
    lead_id: params.leadId,
    visibility_score: a.visibility_score,
    summary: a.short_summary,
    strengths: a.strengths,
    weaknesses: a.weaknesses,
    recommendations: a.quick_wins,
    content_gaps: a.content_gaps,
    priority_actions: a.thirty_day_action_plan,
    report_html: params.reportHtml,
    pdf_url: params.pdfUrl,
  };
}

/** The compact summary Charlie shows in the chat. */
export function buildPreview(
  raw: GeoAnalysisResult,
): NonNullable<GeoScanResponse["preview"]> {
  const analysis = cleanForReader(raw);
  return {
    visibility_score: analysis.visibility_score,
    category_scores: analysis.category_scores,
    short_summary: analysis.short_summary,
    strengths: analysis.strengths.slice(0, 3),
    quick_wins: analysis.quick_wins.slice(0, 3),
    unscored_reason: analysis.unscored_reason,
    ...(analysis.subject_warnings?.length ? { subject_warnings: analysis.subject_warnings } : {}),
  };
}

function formatDate(d: Date, language: ReportLanguage): string {
  return d.toLocaleDateString(language === "en" ? "en-GB" : "nl-NL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
