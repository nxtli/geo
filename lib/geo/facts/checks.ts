import type { CriterionResult, GeoAction, GeoAnalysisInput, ReportLanguage, TechnicalCheck } from "../types";
import { gateDoneWhen, getEvidence, ownerLabel, SCORECARD } from "../knowledge";
import { robotsFixSnippet } from "./robots";
import { parsePageDate } from "../checks/recency";

/** Vanaf dit aandeel tekst binnen data-nosnippet telt de pagina als afgeschermd voor snippets. */
export const NOSNIPPET_BLOCK_SHARE = 0.8;
/** Vanaf dit aandeel meldt de scan data-nosnippet als aandachtspunt. */
export const NOSNIPPET_ATTENTION_SHARE = 0.1;
/** Een max-snippet onder dit aantal tekens is te kort voor een bruikbaar fragment. */
export const MAX_SNIPPET_ATTENTION = 50;
/** Verschil in dagen tussen de zichtbare datum en de datum in de code waarboven de datum als onbetrouwbaar telt. */
export const DATE_MISMATCH_DAYS = 30;

/**
 * De feitenlaag: alles wat de scan zonder taalmodel vaststelt. Levert de
 * technische checks, de poortwachters, de hygiëne en de adviezen die daar
 * direct uit volgen.
 */
export interface FactLayer {
  technical_checks: TechnicalCheck[];
  hygiene: TechnicalCheck[];
  blocked: boolean;
  gateActions: GeoAction[];
  /** Oordelen die een feit beslist; gaan vóór het oordeel van het taalmodel. */
  forced: CriterionResult[];
}

function gateAction(
  id: string,
  a: Pick<GeoAction, "title" | "why" | "where" | "before" | "after" | "effort">,
  language: ReportLanguage = "nl",
): GeoAction {
  const gate = SCORECARD.gates.find((g) => g.id === id)!;
  const ev = getEvidence(gate.evidence[0]);
  return {
    ...a,
    criterion: id,
    owner: ownerLabel(gate.owner, language),
    done_when: gateDoneWhen(gate, language),
    points: 0,
    evidence_grade: ev?.grade ?? "feit",
    source: ev?.sources[0]?.title ?? "",
  };
}

export function buildFactLayer(input: GeoAnalysisInput): FactLayer {
  const f = input.facts ?? null;
  const r = input.robots ?? null;
  const checks: TechnicalCheck[] = [];
  const hygiene: TechnicalCheck[] = [];
  const gateActions: GeoAction[] = [];
  const forced: CriterionResult[] = [];
  const lang: ReportLanguage = input.language ?? "nl";
  // Dutch text for the site's report, English when the caller asked for it.
  const L = (nl: string, en: string) => (lang === "en" ? en : nl);

  // P1 — AI-zoekbots
  if (!r || !r.known) {
    checks.push({ label: L("AI-zoekbots (robots.txt)", "AI search bots (robots.txt)"), status: "onbekend", detail: L("robots.txt was niet bereikbaar. Toegang is niet vastgesteld.", "robots.txt could not be reached. Access has not been established.") });
  } else if (r.blockedSearch.length) {
    const names = r.blockedSearch.map((b) => `${b.token} (${b.engine})`).join(", ");
    checks.push({ label: L("AI-zoekbots (robots.txt)", "AI search bots (robots.txt)"), status: "blokker", detail: L(`Geblokkeerd voor deze pagina: ${names}. Deze AI-tools mogen de pagina niet ophalen.`, `Blocked for this page: ${names}. These AI tools may not fetch the page.`) });
    gateActions.push(
      gateAction("P1", {
        title: L(`Laat ${r.blockedSearch.map((b) => b.token).join(", ")} toe in robots.txt`, `Allow ${r.blockedSearch.map((b) => b.token).join(", ")} in robots.txt`),
        why: L(
          `robots.txt weert ${names}. Zolang dat zo is, gebruikt die AI-tool de pagina niet in antwoorden.`,
          `robots.txt blocks ${names}. As long as it does, that AI tool will not use the page in its answers.`,
        ),
        where: "/robots.txt",
        before: r.blockedSearch.map((b) => `User-agent: ${b.matchedGroup === "*" ? "*" : b.token}\n${b.rule ?? ""}`).join("\n\n"),
        after: robotsFixSnippet(r.blockedSearch),
        effort: "laag",
      }, lang),
    );
  } else {
    const training = r.blockedTraining.map((b) => b.token);
    checks.push({
      label: L("AI-zoekbots (robots.txt)", "AI search bots (robots.txt)"),
      status: "goed",
      detail: L(
        "OAI-SearchBot, Claude-SearchBot, PerplexityBot, Googlebot en Bingbot mogen de pagina ophalen." +
          (training.length ? ` Trainingsbots geweerd: ${training.join(", ")}. Dat is een keuze en geen fout.` : "") +
          " Een firewall of CDN kan bots alsnog weren. Dat ziet deze scan niet.",
        "OAI-SearchBot, Claude-SearchBot, PerplexityBot, Googlebot and Bingbot may fetch the page." +
          (training.length ? ` Training bots blocked: ${training.join(", ")}. That is a choice, not a mistake.` : "") +
          " A firewall or CDN can still block bots. This scan cannot see that.",
      ),
    });
  }

  if (!f) {
    const unfetched = lang === "en"
      ? ["Indexable and snippets allowed", "Text in the HTML (without JavaScript)", "Heading structure", "Title and description"]
      : ["Indexeerbaar en snippets toegestaan", "Tekst in de HTML (zonder JavaScript)", "Koppenstructuur", "Titel en beschrijving"];
    for (const label of unfetched) {
      checks.push({ label, status: "onbekend", detail: L("De pagina kon niet worden opgehaald.", "The page could not be fetched.") });
    }
  } else {
    // P2 — indexeerbaar
    if (f.noindex || f.nosnippet) {
      const what = [f.noindex ? "noindex" : "", f.nosnippet ? "nosnippet" : ""].filter(Boolean).join(L(" en ", " and "));
      const src = f.xRobotsTag && /noindex|nosnippet|none|max-snippet/i.test(f.xRobotsTag) ? `X-Robots-Tag: ${f.xRobotsTag}` : `<meta name="robots" content="${f.metaRobots ?? ""}">`;
      checks.push({ label: L("Indexeerbaar en snippets toegestaan", "Indexable and snippets allowed"), status: "blokker", detail: L(`De pagina bevat ${what} (${src}).`, `The page contains ${what} (${src}).`) });
      gateActions.push(
        gateAction("P2", {
          title: L(`Verwijder ${what} van deze pagina`, `Remove ${what} from this page`),
          why: L(
            "Een pagina die niet geïndexeerd mag worden of niet in snippets mag, verschijnt niet in de AI-functies van Google.",
            "A page that may not be indexed or shown in snippets does not appear in Google's AI features.",
          ),
          where: f.xRobotsTag ? L("HTTP-header X-Robots-Tag", "HTTP header X-Robots-Tag") : L("<head> van de pagina", "The page's <head>"),
          before: src,
          after: f.xRobotsTag
            ? L("X-Robots-Tag: index, follow (of de header verwijderen)", "X-Robots-Tag: index, follow (or remove the header)")
            : '<meta name="robots" content="index, follow">',
          effort: "laag",
        }, lang),
      );
    } else if (f.dataNosnippet.share >= NOSNIPPET_BLOCK_SHARE) {
      // Vrijwel alle tekst is afgeschermd: voor Google staat dit gelijk aan nosnippet.
      const pct = Math.round(f.dataNosnippet.share * 100);
      checks.push({
        label: L("Indexeerbaar en snippets toegestaan", "Indexable and snippets allowed"),
        status: "blokker",
        detail: L(
          `${pct}% van de tekst staat binnen data-nosnippet (${f.dataNosnippet.words} woorden). Google mag die tekst niet in een snippet tonen.`,
          `${pct}% of the text is inside data-nosnippet (${f.dataNosnippet.words} words). Google may not show that text in a snippet.`,
        ),
      });
      gateActions.push(
        gateAction("P2", {
          title: L("Haal data-nosnippet weg rond de kerntekst", "Remove data-nosnippet around the core text"),
          why: L(
            "Google geeft snippets van je pagina aan het AI-model als basis voor het antwoord. Tekst binnen data-nosnippet hoort daar niet bij.",
            "Google gives snippets of your page to the AI model as the basis for its answer. Text inside data-nosnippet is not part of that.",
          ),
          where: L("De elementen met het attribuut data-nosnippet in de HTML", "The elements with the data-nosnippet attribute in the HTML"),
          before: L(`${f.dataNosnippet.words} woorden binnen data-nosnippet`, `${f.dataNosnippet.words} words inside data-nosnippet`),
          after: L("Alleen tekst die je bewust wilt afschermen staat binnen data-nosnippet.", "Only text you deliberately want to shield is inside data-nosnippet."),
          effort: "laag",
        }, lang),
      );
    } else {
      const limited: string[] = [];
      if (f.maxSnippet !== null && f.maxSnippet > 0 && f.maxSnippet < MAX_SNIPPET_ATTENTION) {
        limited.push(
          L(
            `max-snippet staat op ${f.maxSnippet} tekens. Google toont dan hooguit een heel kort fragment.`,
            `max-snippet is set to ${f.maxSnippet} characters. Google then shows at most a very short fragment.`,
          ),
        );
      }
      if (f.dataNosnippet.share >= NOSNIPPET_ATTENTION_SHARE) {
        limited.push(
          L(
            `${Math.round(f.dataNosnippet.share * 100)}% van de tekst staat binnen data-nosnippet (${f.dataNosnippet.words} woorden). Controleer of daar geen kerntekst tussen zit.`,
            `${Math.round(f.dataNosnippet.share * 100)}% of the text is inside data-nosnippet (${f.dataNosnippet.words} words). Check that no core text is among it.`,
          ),
        );
      }
      checks.push({
        label: L("Indexeerbaar en snippets toegestaan", "Indexable and snippets allowed"),
        status: limited.length ? "aandacht" : "goed",
        detail: limited.length
          ? `${L("Geen noindex of nosnippet.", "No noindex or nosnippet.")} ${limited.join(" ")}`
          : L("Geen noindex, nosnippet, lage max-snippet of data-nosnippet rond de tekst.", "No noindex, nosnippet, low max-snippet or data-nosnippet around the text."),
      });
    }
    // P3 — rendering
    if (f.jsShell) {
      checks.push({ label: L("Tekst in de HTML (zonder JavaScript)", "Text in the HTML (without JavaScript)"), status: "blokker", detail: L(`De server geeft ${f.wordCount} woorden terug. De inhoud verschijnt pas na JavaScript.`, `The server returns ${f.wordCount} words. The content only appears after JavaScript.`) });
      gateActions.push(
        gateAction("P3", {
          title: L("Lever de kerntekst mee in de HTML van de server", "Deliver the core text in the server's HTML"),
          why: L("Veel AI-crawlers voeren geen JavaScript uit. Zij zien nu een lege pagina.", "Many AI crawlers do not run JavaScript. They now see an empty page."),
          where: L("Rendering van de site (server-side rendering of statische generatie)", "How the site renders (server-side rendering or static generation)"),
          before: L(`${f.wordCount} woorden in de HTML van de server`, `${f.wordCount} words in the server's HTML`),
          after: L("Koppen en kerntekst staan in de eerste HTML-respons.", "Headings and core text are in the first HTML response."),
          effort: "hoog",
        }, lang),
      );
    } else {
      checks.push({
        label: L("Tekst in de HTML (zonder JavaScript)", "Text in the HTML (without JavaScript)"),
        status: f.wordCount < 150 ? "aandacht" : "goed",
        detail: L(
          `${f.wordCount} woorden in de HTML van de server.${f.wordCount < 150 ? " Dat is weinig. Controleer of een deel pas na JavaScript verschijnt." : ""}`,
          `${f.wordCount} words in the server's HTML.${f.wordCount < 150 ? " That is little. Check whether part of it only appears after JavaScript." : ""}`,
        ),
      });
    }
    // Koppen (ook criterium G1)
    const headingOk = f.h1Count === 1 && !f.skippedHeadingLevel;
    const headingDetail = L(
      `${f.h1Count}× h1, ${f.headings.length} koppen in totaal.${f.skippedHeadingLevel ? " Er is een kopniveau overgeslagen." : ""}`,
      `${f.h1Count}× h1, ${f.headings.length} headings in total.${f.skippedHeadingLevel ? " A heading level is skipped." : ""}`,
    );
    checks.push({ label: L("Koppenstructuur", "Heading structure"), status: headingOk ? "goed" : "aandacht", detail: headingDetail });
    forced.push({ id: "G1", verdict: headingOk ? "voldoet" : f.h1Count === 1 ? "deels" : "niet", finding: headingDetail, quote: f.headings.find((h) => h.level === 1)?.text ?? "" });
    // Titel en beschrijving (also criterion G2 once both are present, so the
    // advice never asks to rewrite a title the check calls good)
    const titleDetail = `${f.title ? `Title: "${f.title.slice(0, 90)}".` : L("Geen title.", "No title.")} ${f.description ? L("Meta description aanwezig.", "Meta description present.") : L("Geen meta description.", "No meta description.")}`;
    const titleOk = Boolean(f.title && f.description);
    checks.push({ label: L("Titel en beschrijving", "Title and description"), status: titleOk ? "goed" : "aandacht", detail: titleDetail });
    if (titleOk) forced.push({ id: "G2", verdict: "voldoet", finding: titleDetail, quote: f.title ?? "" });
    if (f.images.total) {
      checks.push({
        label: L("Afbeeldingen met alt-tekst", "Images with alt text"),
        status: f.images.missingAlt ? "aandacht" : "goed",
        detail: L(`${f.images.missingAlt} van ${f.images.total} afbeeldingen zonder alt-attribuut.`, `${f.images.missingAlt} of ${f.images.total} images without an alt attribute.`),
      });
    }
    // G3 — ankerteksten
    if (f.links.internal > 0) {
      const n = f.links.vagueAnchors.length;
      forced.push({
        id: "G3",
        verdict: n === 0 ? "voldoet" : n <= 2 ? "deels" : "niet",
        finding:
          n === 0
            ? L(`${f.links.internal} interne links, geen vage ankerteksten.`, `${f.links.internal} internal links, no vague anchor texts.`)
            : L(`Vage ankerteksten gevonden: ${f.links.vagueAnchors.join(", ")}.`, `Vague anchor texts found: ${f.links.vagueAnchors.join(", ")}.`),
        quote: f.links.vagueAnchors[0] ?? "",
      });
    }
    // E1 — zichtbare datum (alleen een gevonden datum is een feit)
    if (f.visibleDate) {
      // Google raadt af een datum te verversen zonder inhoudelijke wijziging.
      // Spreken de zichtbare datum en de datum in de code elkaar tegen, dan
      // is de datum niet betrouwbaar en telt hij maar half.
      const visible = parsePageDate(f.visibleDate);
      const codeRaw = f.jsonLd.dateModified ?? f.metaModified;
      const code = parsePageDate(codeRaw);
      const gap = visible && code ? Math.abs(visible.getTime() - code.getTime()) / 86_400_000 : 0;
      if (gap > DATE_MISMATCH_DAYS) {
        forced.push({
          id: "E1",
          verdict: "deels",
          finding: L(
            `De zichtbare datum (${f.visibleDate}) wijkt ${Math.round(gap)} dagen af van de datum in de code (${codeRaw}). Laat beide de laatste inhoudelijke wijziging tonen.`,
            `The visible date (${f.visibleDate}) differs ${Math.round(gap)} days from the date in the code (${codeRaw}). Make both show the last content change.`,
          ),
          quote: f.visibleDate,
        });
      } else {
        forced.push({ id: "E1", verdict: "voldoet", finding: L(`Zichtbare datum gevonden: ${f.visibleDate}.`, `Visible date found: ${f.visibleDate}.`), quote: f.visibleDate });
      }
    }
    // Hygiëne — gemeld, geen punten
    hygiene.push({
      label: "Structured data (JSON-LD)",
      status: f.jsonLd.invalid ? "aandacht" : f.jsonLd.blocks ? "goed" : "onbekend",
      detail: f.jsonLd.blocks
        ? L(
            `${f.jsonLd.blocks} blok(ken), typen: ${f.jsonLd.types.join(", ") || "geen @type"}.${f.jsonLd.invalid ? ` ${f.jsonLd.invalid} blok(ken) met ongeldige JSON: die worden genegeerd.` : ""} Telt niet mee: geen aangetoond effect op AI-citaties.`,
            `${f.jsonLd.blocks} block(s), types: ${f.jsonLd.types.join(", ") || "no @type"}.${f.jsonLd.invalid ? ` ${f.jsonLd.invalid} block(s) with invalid JSON: these are ignored.` : ""} Does not count: no proven effect on AI citations.`,
          )
        : L(
            "Niet aanwezig. Telt niet mee: geen aangetoond effect op AI-citaties. Wel nuttig voor gewone zoekresultaten.",
            "Not present. Does not count: no proven effect on AI citations. Still useful for regular search results.",
          ),
    });
    hygiene.push({
      label: L("Sitenaam en favicon", "Site name and favicon"),
      status: f.siteName && f.faviconLink ? "goed" : "aandacht",
      detail: L(
        `${f.siteName ? `Sitenaam: "${f.siteName}".` : "Geen sitenaam gevonden (og:site_name of schema)."} ` +
          `${f.faviconLink ? "Favicon-link aanwezig." : "Geen favicon-link in de HTML. Controleer of /favicon.ico bestaat."} ` +
          "Google toont beide bij een bronlink in een AI-antwoord. Telt niet mee in de score.",
        `${f.siteName ? `Site name: "${f.siteName}".` : "No site name found (og:site_name or schema)."} ` +
          `${f.faviconLink ? "Favicon link present." : "No favicon link in the HTML. Check whether /favicon.ico exists."} ` +
          "Google shows both next to a source link in an AI answer. Does not count towards the score.",
      ),
    });
    hygiene.push({ label: "Canonical", status: f.canonical ? "goed" : "aandacht", detail: f.canonical ? f.canonical : L("Geen canonical-link gevonden.", "No canonical link found.") });
  }
  hygiene.push({
    label: "llms.txt",
    status: "onbekend",
    detail: L(
      `${input.llms_txt_present === true ? "Aanwezig." : input.llms_txt_present === false ? "Niet aanwezig." : "Niet gecontroleerd."} Telt niet mee en vraagt geen actie: geen aangetoond effect op AI-citaties.`,
      `${input.llms_txt_present === true ? "Present." : input.llms_txt_present === false ? "Not present." : "Not checked."} Does not count and needs no action: no proven effect on AI citations.`,
    ),
  });

  // Criteria die deze scan niet kan meten.
  forced.push({ id: "G4", verdict: "nvt", finding: L("Laadsnelheid is in deze scan niet gemeten.", "Loading speed is not measured in this scan."), quote: "" });
  forced.push({ id: "F3", verdict: "nvt", finding: L("Vermeldingen buiten de eigen site zijn in deze scan niet onderzocht.", "Mentions outside the site itself are not researched in this scan."), quote: "" });

  return { technical_checks: checks, hygiene, blocked: gateActions.length > 0, gateActions, forced };
}
