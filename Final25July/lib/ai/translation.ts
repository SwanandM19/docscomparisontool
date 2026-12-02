import { z } from "zod";
import { SchemaType, type Part, type ResponseSchema } from "@google/generative-ai";
import { generateJson } from "@/lib/ai/gemini";
import { buildFilePart, extractFileText, MAX_TEXT_PART_CHARS } from "@/lib/ai/file-parts";
import { ApiError } from "@/lib/api-utils/errors";
import {
  LANGUAGE_LABELS,
  LANGUAGE_CODES,
  directionSource,
  directionTarget,
  type TranslationDirection,
  type TranslationLanguage,
  type TranslationResult,
  type TranslationSourceFile,
} from "@/types/translation";

const responseSchema = z.object({
  detectedLanguage: z.enum(
    [...LANGUAGE_CODES, "other"] as unknown as [string, ...string[]]
  ) as z.ZodType<TranslationLanguage | "other">,
  sourceText: z.string(),
  translatedText: z.string(),
  confidence: z.number().min(0).max(1),
  totalPages: z.number().int().min(0).optional(),
});

type ChunkResult = z.infer<typeof responseSchema>;

// Enforced by Gemini itself, so quotes and line breaks inside the long text
// fields come back properly escaped.
const geminiSchema: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    detectedLanguage: { type: SchemaType.STRING },
    sourceText: { type: SchemaType.STRING },
    translatedText: { type: SchemaType.STRING },
    confidence: { type: SchemaType.NUMBER },
    totalPages: { type: SchemaType.INTEGER },
  },
  required: ["detectedLanguage", "sourceText", "translatedText", "confidence", "totalPages"],
};

const MAX_ATTEMPTS = 3;

// One call for a whole long document outruns the request timeout, so work is
// split into small pieces that are translated separately and then stitched.
const PDF_PAGES_PER_CHUNK = 2;
const TEXT_CHARS_PER_CHUNK = 6_000;
const CONCURRENCY = 3;
const CHUNK_TIMEOUT_MS = 120_000;

const SYSTEM_INSTRUCTION = `You are a professional translator working between English and other
world languages, including Marathi (मराठी), Hindi (हिन्दी), Gujarati (ગુજરાતી), Bengali (বাংলা),
Tamil (தமிழ்), Telugu (తెలుగు), Kannada (ಕನ್ನಡ), Malayalam (മലയാളം), Punjabi (ਪੰਜਾਬੀ), German
(Deutsch), French (Français), Spanish (Español), Japanese (日本語), and Chinese (中文). You are
given a business document — an invoice, purchase order, contract, letter, report, receipt, or
similar — as a file or as extracted text.

Your job has two parts:
1. Transcribe the document's text faithfully, in its original language and reading order.
2. Translate that text into the requested target language.

Translation rules:
- Produce a WORD-FOR-WORD (literal) translation. Translate each word/phrase of the source in the
  same order it appears, staying as close as possible to the original wording and sentence
  structure. Only depart from the source order where the target grammar makes the sentence
  genuinely unreadable — and keep that to the minimum.
- Do not paraphrase, summarise, localise idioms, add connective words, or "improve" the phrasing.
  Keep the source's sentence and clause boundaries.
- Preserve the document's structure exactly: keep headings as headings, lists as lists, tables as
  aligned plain-text rows, and keep paragraph and line breaks in the same places. The translated
  text must be laid out the same way as the source text.
- Do NOT translate: numbers, dates, amounts, currency symbols, invoice/PO/GRN numbers, GSTINs,
  PAN numbers, email addresses, URLs, phone numbers, or product/model codes. Copy them verbatim.
- Proper nouns (people, companies, places) stay in their original script unless a standard,
  widely-used equivalent exists in the target language.
- For Marathi output use the Devanagari script. For technical or legal terms with no settled
  Marathi equivalent, use the accepted Marathi term followed by the English term in parentheses
  on first use only.
- For any other target language, use that language's standard native script (e.g. Devanagari for
  Hindi, Gujarati script for Gujarati, Bengali script for Bengali, Tamil script for Tamil, Telugu
  script for Telugu, Kannada script for Kannada, Malayalam script for Malayalam, Gurmukhi for
  Punjabi, standard accented Latin for German/French/Spanish, Kanji/Hiragana/Katakana for
  Japanese, and Simplified Han characters for Chinese), following the same "accepted term +
  English in parentheses on first use" convention for unsettled technical or legal terms.
- If part of the document is illegible, write [अस्पष्ट] in Marathi output or [illegible] in
  English output at that point rather than guessing. For other target languages, use that
  language's own bracketed equivalent, or [illegible] if unsure.
- Never add commentary, notes, summaries, or content that is not in the source document.

Respond with ONLY a single JSON object matching the schema you are given — no markdown, no code
fences, no commentary.`;

function buildPrompt(file: TranslationSourceFile, direction: TranslationDirection): string {
  const from = LANGUAGE_LABELS[directionSource(direction)];
  const to = LANGUAGE_LABELS[directionTarget(direction)];
  const codeOptions = LANGUAGE_CODES.map((c) => `"${c}"`).join(" | ");

  return `Translate the attached document "${file.fileName}" from ${from} into ${to}.

Return a JSON object with EXACTLY this shape:
{
  "detectedLanguage": ${codeOptions} | "other",
  "sourceText": string,
  "translatedText": string,
  "confidence": number
}

Field rules:
- "detectedLanguage" is the language the document is ACTUALLY written in, judged from its content.
  Use the matching language code, and "other" for anything outside the supported list. Report what
  you observe — the user expects ${from}, but say so honestly if it differs.
- "sourceText" is your faithful transcription of the document in its ORIGINAL language, with the
  original line breaks and structure preserved.
- "translatedText" is "sourceText" rendered into ${to}, following your translation rules. Even if
  "detectedLanguage" is not "${directionSource(direction)}", still translate the content into ${to}.
- "confidence" is your own 0.0-1.0 estimate of how accurate the transcription and translation are,
  accounting for legibility, handwriting, scan quality, and ambiguous terms.

Use "\\n" for line breaks inside the JSON strings.`;
}

async function requestChunk(
  promptParts: (string | Part)[],
  temperature: number
): Promise<ChunkResult> {
  try {
    const raw = await generateJson<unknown>(promptParts, {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature,
      responseSchema: geminiSchema,
      timeoutMs: CHUNK_TIMEOUT_MS,
    });
    return responseSchema.parse(raw);
  } catch (err) {
    if (err instanceof z.ZodError) {
      throw ApiError.upstream(
        "The AI translation response did not match the expected format.",
        err.flatten()
      );
    }
    throw err;
  }
}

/**
 * Retries a chunk whose reply was unusable (broken or cut-off JSON). The
 * temperature starts low for faithful translation and rises on each retry,
 * which helps the model escape the repetition loops that cause cut-offs.
 */
async function translateChunk(promptParts: (string | Part)[]): Promise<ChunkResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestChunk(promptParts, 0.1 + (attempt - 1) * 0.3);
    } catch (err) {
      console.warn(`[translation] attempt ${attempt} failed:`, err);
      const badReply = err instanceof ApiError && /JSON|expected format/.test(err.message);
      if (!badReply || attempt === MAX_ATTEMPTS) throw err;
    }
  }
}

/** Runs `fn` over `items` a few at a time, keeping results in input order. */
async function mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    })
  );
  return results;
}

/**
 * The whole PDF is attached to every call, but each call only handles a few
 * pages. The first call also reports the page count, which sets the rest.
 */
async function translatePdfInChunks(prompt: string, filePart: Part): Promise<ChunkResult[]> {
  const rangePrompt = (from: number) => `${prompt}

IMPORTANT: Process ONLY pages ${from} to ${from + PDF_PAGES_PER_CHUNK - 1} of this PDF (or up to
the last page if it ends sooner). "sourceText" and "translatedText" must cover those pages and no
others. Also include "totalPages": number, the total page count of the whole PDF.`;

  const first = await translateChunk([rangePrompt(1), filePart]);
  if (first.totalPages === undefined) {
    throw ApiError.upstream("The AI did not report the PDF's page count. Please try again.");
  }

  const starts: number[] = [];
  for (let p = 1 + PDF_PAGES_PER_CHUNK; p <= first.totalPages; p += PDF_PAGES_PER_CHUNK) {
    starts.push(p);
  }

  const rest = await mapLimited(starts, (p) => translateChunk([rangePrompt(p), filePart]));
  return [first, ...rest];
}

/** Splits text at line breaks into pieces of roughly TEXT_CHARS_PER_CHUNK. */
function splitText(text: string): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > TEXT_CHARS_PER_CHUNK) {
    const newline = rest.lastIndexOf("\n", TEXT_CHARS_PER_CHUNK);
    const cut = newline > 0 ? newline : TEXT_CHARS_PER_CHUNK;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  chunks.push(rest);
  return chunks.filter((c) => c.trim());
}

/**
 * Translates an uploaded document between two languages.
 *
 * PDFs and images are sent to Gemini as files so the model can use layout;
 * other types are sent as locally extracted text. Long PDFs and long text
 * are translated in several smaller calls.
 */
export async function translateDocument(
  file: TranslationSourceFile,
  direction: TranslationDirection
): Promise<TranslationResult> {
  const prompt = buildPrompt(file, direction);
  let truncated = false;
  let chunks: ChunkResult[];

  if (file.fileType === "pdf") {
    chunks = await translatePdfInChunks(prompt, await buildFilePart(file));
  } else if (file.fileType === "image") {
    chunks = [await translateChunk([prompt, await buildFilePart(file)])];
  } else {
    const text = await extractFileText(file);
    // extractFileText caps its output, so text sitting exactly on the
    // ceiling was almost certainly cut short.
    truncated = text.length >= MAX_TEXT_PART_CHARS;
    chunks = await mapLimited(splitText(text), (piece) =>
      translateChunk([prompt, { text: `Text content of "${file.fileName}":\n\n${piece}` }])
    );
  }

  const filled = chunks.filter((c) => c.translatedText.trim());
  if (filled.length === 0) {
    throw ApiError.upstream("No text could be translated from this document.");
  }

  const detectedLanguage = filled[0].detectedLanguage;

  return {
    detectedLanguage,
    directionMismatch: detectedLanguage !== directionSource(direction),
    sourceText: filled.map((c) => c.sourceText).join("\n\n"),
    translatedText: filled.map((c) => c.translatedText).join("\n\n"),
    confidence: filled.reduce((sum, c) => sum + c.confidence, 0) / filled.length,
    truncated,
  };
}
