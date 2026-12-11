import { alteredCodes } from "@/lib/translation/checks";
import { parseBlocks } from "@/lib/translation/tables";

/** Land, property and legal wording, where a small mistake matters most. */
const SENSITIVE_WORDS =
  /\b(survey|gat\s+n|hissa|7\/12|mutation|plot|land|property|lease|deed|agreement|contract|affidavit|court|sanction|certificate)|सर्व्हे|गट\s*(क्र|नं)|भूखंड|फेरफार|करारनामा|जमीन|मिळकत|न्यायालय|प्रमाणपत्र/i;

/** Above this many characters a document is translated in more than one part. */
const LONG_DOCUMENT_CHARS = 6_000;
const MANY_REFERENCE_NUMBERS = 3;

/**
 * Whether a document's text calls for the stronger model: it has a table, land
 * or legal wording, several survey or reference numbers, or is long. Anything
 * else is a short, plain document that the cheaper model can try first.
 */
export function needsStrongModel(text: string): boolean {
  return (
    text.length > LONG_DOCUMENT_CHARS ||
    SENSITIVE_WORDS.test(text) ||
    parseBlocks(text).some((block) => block.type === "table") ||
    alteredCodes(text, "").length >= MANY_REFERENCE_NUMBERS
  );
}
