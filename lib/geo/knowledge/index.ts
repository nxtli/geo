import evidenceJson from "./evidence.json";
import scorecardJson from "./scorecard.json";
import scorecardEnJson from "./scorecard.en.json";
import type { ReportLanguage } from "../types";

/**
 * Kennisbank van de GEO-scan. Twee databestanden, één bron voor de app, de
 * prompt en de skill:
 *  - evidence.json   de aannames, elk met bewijskracht, bron en voorbehoud
 *  - scorecard.json  de criteria, punten, eigenaar en "klaar als"
 *
 * Aanscherpen = deze twee bestanden wijzigen, `reviewed` bijwerken en
 * `npm run build:skill` draaien. De tests bewaken de samenhang.
 */
export type EvidenceGrade = "feit" | "sterk" | "middel" | "zwak" | "richtlijn" | "ontkracht";
export type OwnerRole = "schrijver" | "developer" | "mens";

export interface EvidenceItem {
  id: string;
  grade: EvidenceGrade;
  claim: string;
  caveat: string;
  /** Bij welke uitkomst de bewijskracht wordt herzien. */
  revise_if: string;
  sources: Array<{ title: string; url: string; year: number }>;
}
export interface Criterion {
  id: string;
  name: string;
  max: number;
  evidence: string[];
  owner: OwnerRole;
  fix: string;
  done_when: string;
  /** Wat de scan extra nodig heeft om dit te beoordelen (anders: niet te beoordelen). */
  needs?: string;
}
export interface Dimension {
  key: string;
  label: string;
  /** 1 = gevonden worden, 2 = als bron gekozen en gebruikt worden. */
  step: 1 | 2;
  criteria: Criterion[];
}
export interface ScoreStep {
  step: 1 | 2;
  title: string;
  short: string;
}
export interface Gate {
  id: string;
  name: string;
  evidence: string[];
  owner: OwnerRole;
  done_when: string;
}

export const EVIDENCE = evidenceJson as unknown as {
  version: string;
  reviewed: string;
  review_before: string;
  grades: Record<EvidenceGrade, string>;
  items: EvidenceItem[];
};
export const SCORECARD = scorecardJson as unknown as {
  version: string;
  blocked_cap: number;
  verdict_values: Record<"voldoet" | "deels" | "niet", number>;
  gates: Gate[];
  dimensions: Dimension[];
  steps: ScoreStep[];
  hygiene: Array<{ id: string; name: string; evidence: string[] }>;
};

/** Gewicht van de bewijskracht bij het prioriteren van adviezen. */
export const GRADE_WEIGHT: Record<EvidenceGrade, number> = {
  feit: 1,
  sterk: 1,
  middel: 0.7,
  richtlijn: 0.5,
  zwak: 0.4,
  ontkracht: 0,
};

/** Wie een advies oppakt in het Marketing AI Team. */
export const OWNER_LABEL: Record<OwnerRole, string> = {
  schrijver: "Tekstschrijver",
  developer: "Webbouwer",
  mens: "Marketeer",
};

const evidenceById = new Map(EVIDENCE.items.map((e) => [e.id, e]));
export function getEvidence(id: string): EvidenceItem | undefined {
  return evidenceById.get(id);
}

const criterionById = new Map(
  SCORECARD.dimensions.flatMap((d) => d.criteria.map((c) => [c.id, { ...c, dimension: d.key }] as const)),
);
export function getCriterion(id: string) {
  return criterionById.get(id.trim().toUpperCase());
}

/** Sterkste bewijskracht onder de aannames van een criterium. */
export function criterionWeight(c: Criterion): number {
  return Math.max(0, ...c.evidence.map((id) => GRADE_WEIGHT[getEvidence(id)?.grade ?? "zwak"]));
}

/** True als de kennisbank over de herzieningsdatum heen is. */
export function evidenceIsStale(today = new Date()): boolean {
  return today.toISOString().slice(0, 10) > EVIDENCE.review_before;
}

/** In welke stap valt een criterium? Poortwachters en onbekende ids horen bij stap 1. */
export function stepOfCriterion(id: string): 1 | 2 {
  const d = SCORECARD.dimensions.find((x) => x.criteria.some((c) => c.id === id));
  return d?.step ?? 1;
}

/** In welke stap valt een onderdeel van de score? Null bij een onderdeel uit een oudere scorecard. */
export function stepOfDimension(key: string): 1 | 2 | null {
  return SCORECARD.dimensions.find((x) => x.key === key)?.step ?? null;
}

/**
 * The English wording of the scorecard: step titles, owners, dimension labels,
 * gate and hygiene names, and each criterion's name, fix and "done when".
 * scorecard.json stays the source of points, evidence and owners; this file
 * only translates what a reader sees. The tests check that every id has text.
 */
const SCORECARD_EN = scorecardEnJson as {
  steps: Record<string, { title: string; short: string }>;
  owners: Record<OwnerRole, string>;
  dimensions: Record<string, string>;
  gates: Record<string, { name: string; done_when: string }>;
  hygiene: Record<string, string>;
  criteria: Record<string, { name: string; fix: string; done_when: string }>;
};
export { SCORECARD_EN };

/** Who picks up an action, in the report language. */
export function ownerLabel(role: OwnerRole, language: ReportLanguage = "nl"): string {
  return language === "en" ? SCORECARD_EN.owners[role] : OWNER_LABEL[role];
}

/** A dimension's label in the report language. */
export function dimensionLabel(d: Pick<Dimension, "key" | "label">, language: ReportLanguage = "nl"): string {
  return language === "en" ? (SCORECARD_EN.dimensions[d.key] ?? d.label) : d.label;
}

/** A criterion's reader-facing text (name, fix, "done when") in the report language. */
export function criterionText(
  c: Pick<Criterion, "id" | "name" | "fix" | "done_when">,
  language: ReportLanguage = "nl",
): { name: string; fix: string; done_when: string } {
  const en = language === "en" ? SCORECARD_EN.criteria[c.id] : undefined;
  return en ?? { name: c.name, fix: c.fix, done_when: c.done_when };
}

/** A gate's "done when" in the report language. */
export function gateDoneWhen(g: Pick<Gate, "id" | "done_when">, language: ReportLanguage = "nl"): string {
  return language === "en" ? (SCORECARD_EN.gates[g.id]?.done_when ?? g.done_when) : g.done_when;
}

/** The scorecard steps (title and short name) in the report language. */
export function scoreSteps(language: ReportLanguage = "nl"): ScoreStep[] {
  if (language !== "en") return SCORECARD.steps;
  return SCORECARD.steps.map((s) => ({ ...s, ...(SCORECARD_EN.steps[String(s.step)] ?? {}) }));
}
