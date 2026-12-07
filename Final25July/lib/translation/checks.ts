/**
 * Deterministic checks run on top of the AI translation. These don't depend on
 * the model's judgement, and work the same way for every supported language.
 */

/** Code point of "0" in every non-ASCII digit set the supported languages use. */
const DIGIT_ZEROS = [
  0x0966, // Devanagari (Marathi, Hindi)
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0xff10, // Full-width (Japanese, Chinese)
];

const NATIVE_DIGIT = new RegExp(
  `[${DIGIT_ZEROS.map((z) => `${String.fromCharCode(z)}-${String.fromCharCode(z + 9)}`).join("")}]`,
  "g"
);

export function toAsciiDigits(text: string): string {
  return text.replace(NATIVE_DIGIT, (ch) => {
    const code = ch.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9)!;
    return String(code - zero);
  });
}

const LATIN_SCRIPT_TARGETS = new Set(["en", "de", "fr", "es"]);

/**
 * Keeps digits in one script throughout. The model sometimes switches to native
 * digits partway through a document; if the source never used them (or the
 * target is written in Latin script), they're converted back.
 */
export function normalizeDigits(source: string, translated: string, targetLang: string): string {
  const sourceUsesNativeDigits = source.search(NATIVE_DIGIT) !== -1;
  if (sourceUsesNativeDigits && !LATIN_SCRIPT_TARGETS.has(targetLang)) return translated;
  return toAsciiDigits(translated);
}

export interface NumberDifferences {
  /** Digit groups in the source that the translation lacks. */
  missing: string[];
  /** Digit groups in the translation that the source doesn't have. */
  added: string[];
}

/**
 * Removes two legitimate differences before numbers are counted: an original
 * term repeated in parentheses next to its translation, and Japanese/Chinese
 * dates, which drop the leading zeros.
 */
function comparable(source: string, translated: string): string {
  const flat = (text: string) => text.toLowerCase().replace(/\s+/g, " ");
  const original = flat(source);
  return toAsciiDigits(translated)
    .replace(/\(([^()]*)\)/g, (match, inner: string) => {
      const quoted = flat(inner).trim();
      const repeated =
        /\p{Script=Latin}{3}/u.test(quoted) &&
        original.includes(quoted) &&
        !original.includes(`(${quoted})`);
      return repeated ? "" : match;
    })
    .replace(
      /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g,
      (_match, year: string, month: string, day: string) =>
        `${day.padStart(2, "0")}.${month.padStart(2, "0")}.${year}`
    );
}

/**
 * Compares every run of digits in the two texts, counting repeats and ignoring
 * order (grammar legitimately reorders sentences).
 */
export function compareNumbers(source: string, translated: string): NumberDifferences {
  const digitGroups = (text: string) => toAsciiDigits(text).match(/\d+/g) ?? [];

  const balance = new Map<string, number>();
  for (const n of digitGroups(source)) balance.set(n, (balance.get(n) ?? 0) + 1);
  for (const n of digitGroups(comparable(source, translated))) balance.set(n, (balance.get(n) ?? 0) - 1);

  const missing: string[] = [];
  const added: string[] = [];
  for (const [n, count] of balance) {
    for (let i = 0; i < count; i++) missing.push(n);
    for (let i = 0; i < -count; i++) added.push(n);
  }
  return { missing, added };
}

export interface TextPiece {
  text: string;
  /** Whitespace that followed this piece in the original, used to re-join. */
  separator: string;
}

/**
 * Splits text into pieces no longer than `maxChars`, cutting where a sentence
 * ends on a line break if possible, then at any sentence end, line break or
 * space. A blank line alone isn't trusted: page breaks leave one mid-sentence.
 */
export function splitIntoPieces(text: string, maxChars: number): TextPiece[] {
  const boundaries = [/[.!?:।。！？]["'”’)\]]*[ \t]*\n\s*/g, /[.!?।。！？]["'”’)\]]*\s+|[。！？]/g, /\n\s*/g, /\s+/g];

  const pieces: TextPiece[] = [];
  let rest = text.trim();
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    let cut = maxChars;
    for (const boundary of boundaries) {
      const last = [...window.matchAll(boundary)].pop();
      const end = last ? last.index + last[0].length : 0;
      // Ignore a boundary so early that it would leave a tiny piece.
      if (end > maxChars / 2) {
        cut = end;
        break;
      }
    }
    const head = rest.slice(0, cut);
    const body = head.trimEnd();
    pieces.push({ text: body, separator: head.slice(body.length) });
    rest = rest.slice(cut);
  }
  if (rest.trim()) pieces.push({ text: rest, separator: "" });
  return pieces;
}

const TARGET_SCRIPT: Record<string, RegExp> = {
  mr: /\p{Script=Devanagari}/u,
  hi: /\p{Script=Devanagari}/u,
  gu: /\p{Script=Gujarati}/u,
  bn: /\p{Script=Bengali}/u,
  ta: /\p{Script=Tamil}/u,
  te: /\p{Script=Telugu}/u,
  kn: /\p{Script=Kannada}/u,
  ml: /\p{Script=Malayalam}/u,
  pa: /\p{Script=Gurmukhi}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  zh: /\p{Script=Han}/u,
  en: /\p{Script=Latin}/u,
  de: /\p{Script=Latin}/u,
  fr: /\p{Script=Latin}/u,
  es: /\p{Script=Latin}/u,
};

const nonEmptyLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** True when much of the text was handed back without being translated. */
export function looksUntranslated(source: string, translated: string, targetLang: string): boolean {
  // Sentences copied across unchanged. This also covers pairs sharing a script.
  const sentences = nonEmptyLines(source).filter(
    (line) => (line.match(/\p{L}{2,}/gu) ?? []).length >= 4
  );
  const copied = sentences.filter((line) => translated.includes(line)).length;
  if (sentences.length && copied / sentences.length > 0.3) return true;

  // Too little of the target language's script. Originals quoted in
  // parentheses don't count against it.
  const script = TARGET_SCRIPT[targetLang];
  if (!script) return false;
  const share = (text: string) => {
    const letters = text.replace(/\([^()]*\)/g, "").match(/\p{L}/gu) ?? [];
    return { total: letters.length, ratio: letters.filter((c) => script.test(c)).length / letters.length };
  };
  // Even one line, such as a title, copied over in the wrong script counts.
  const copiedAsIs = nonEmptyLines(source).some(
    (line) =>
      (line.match(/[\p{L}\p{M}]{2,}/gu) ?? []).length >= 3 &&
      share(line).ratio < 0.5 &&
      nonEmptyLines(translated).includes(line)
  );
  if (copiedAsIs) return true;

  const whole = share(translated);
  if (whole.total >= 30 && whole.ratio < 0.5) return true;
  return nonEmptyLines(translated).some((line) => {
    const l = share(line);
    return l.total >= 40 && l.ratio < 0.2;
  });
}

/** More cell separators on one line than a real table row is likely to have. */
const MERGED_ROW_SEPARATORS = 12;

/** True when several table rows have been run together onto one line. */
export function hasMergedRows(text: string): boolean {
  return text.split("\n").some((line) => line.split("|").length > MERGED_ROW_SEPARATORS);
}

/** True when lines were run together, throughout or in just one part. */
export function layoutCollapsed(source: string, translated: string): boolean {
  if (hasMergedRows(translated) && !hasMergedRows(source)) return true;
  const before = nonEmptyLines(source).length;
  return before >= 10 && nonEmptyLines(translated).length < before * 0.35;
}

/**
 * Survey, reference and registration numbers: slash-separated items with a
 * digit (720/A1, HRD/EST/17/2026), or capitals mixed with digits (A9, a GSTIN).
 * Rates and ordinals (50/hour, 3rd/4th) and sizes (12MM) are translatable, and
 * codes partly in another script can't be compared, so none of those count.
 */
function codesIn(text: string): string[] {
  return (toAsciiDigits(text).match(/[\p{L}\p{M}0-9/.-]+/gu) ?? [])
    .filter((token) => /^[A-Za-z0-9/.-]+$/.test(token))
    .map((token) => token.replace(/^[./-]+|[./-]+$/g, ""))
    .filter((token) => {
      if (!/\d/.test(token) || /\d(st|nd|rd|th)(?![a-z])/i.test(token)) return false;
      if (token.includes("/")) return !/[a-z]{2}/.test(token);
      return /[A-Z]/.test(token) && !/[a-z]/.test(token) && !/^[\d.]+-?(MM|CM|KM|KG|MT|M|AM|PM)$/.test(token);
    });
}

function occurrences(text: string, code: string): number {
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.match(new RegExp(`(?<![A-Za-z0-9/])${escaped}(?![A-Za-z0-9/])`, "g"))?.length ?? 0;
}

/** Codes from the source that the translation doesn't repeat character for character. */
export function alteredCodes(source: string, translated: string): string[] {
  const original = toAsciiDigits(source);
  const result = toAsciiDigits(translated);
  return [...new Set(codesIn(source))].filter((code) => occurrences(result, code) < occurrences(original, code));
}

/** Ordinary words often written in capitals; translating them is correct. */
const CAPITAL_WORDS = new Set(
  "ALL AMOUNT AND ANY AREA COPY DATE DRAFT FINAL FOR FORM FROM GRAND ITEM LIST MUST NAME NET NEW NO NOT NOTE OF ONLY OR ORDER PAGE PART PLOT RATE SUB TAX THE TO TOTAL URGENT".split(
    " "
  )
);

/**
 * English abbreviations (such as GST or LLP) that an Indian-language
 * translation doesn't keep in English letters. Words in capital headings, and
 * words the source also writes normally, aren't counted. This is a guess, so
 * it only ever warns; it never forces the translation to change.
 */
export function missingAbbreviations(source: string, translated: string, targetLang: string): string[] {
  if (!INDIC_SCRIPTS.some(([, languages]) => languages.includes(targetLang))) return [];
  const words = source.match(/[A-Za-z]+|\|/g) ?? [];
  const ordinary = new Set(words.filter((w) => /[a-z]/.test(w)).map((w) => w.toLowerCase()));
  const capitals = (w: string | undefined) => !!w && /^[A-Z]{2,}$/.test(w);
  const found = words.filter(
    (word, i) =>
      /^[A-Z]{2,6}$/.test(word) &&
      !capitals(words[i - 1]) &&
      !capitals(words[i + 1]) &&
      !CAPITAL_WORDS.has(word) &&
      !ordinary.has(word.toLowerCase())
  );
  return [...new Set(found)].filter((word) => !new RegExp(`(?<![A-Za-z])${word}(?![A-Za-z])`).test(translated));
}

const INDIC_SCRIPTS: [script: string, languages: string[]][] = [
  ["Devanagari", ["mr", "hi"]],
  ["Gujarati", ["gu"]],
  ["Bengali", ["bn"]],
  ["Tamil", ["ta"]],
  ["Telugu", ["te"]],
  ["Kannada", ["kn"]],
  ["Malayalam", ["ml"]],
  ["Gurmukhi", ["pa"]],
];

/**
 * Words containing letters of an Indian script that isn't the target's, such as
 * a Gujarati letter inside a Marathi word, or half-transliterated words with
 * small English letters left in them. Text quoted from the source is fine, as
 * are endings attached to an acronym or a word taken from the source.
 */
export function foreignScriptWords(source: string, translated: string, targetLang: string): string[] {
  const wrong = INDIC_SCRIPTS.filter(([, languages]) => !languages.includes(targetLang)).map(
    ([script]) => `\\p{Script=${script}}`
  );
  // The danda punctuation marks are shared between scripts.
  const stray = new RegExp(`(?![।॥])[${wrong.join("")}]`, "u");
  const words = translated.match(/[\p{L}\p{M}]+/gu) ?? [];

  const indicTarget = INDIC_SCRIPTS.some(([, languages]) => languages.includes(targetLang));
  const latinRuns = (text: string) => text.match(/\p{Script=Latin}+/gu) ?? [];
  const sourceLatin = new Set(latinRuns(source));
  const halfLatin = (word: string) =>
    indicTarget &&
    TARGET_SCRIPT[targetLang].test(word) &&
    latinRuns(word).some((run) => /\p{Ll}/u.test(run) && !sourceLatin.has(run));

  return [
    ...new Set(words.filter((word) => (stray.test(word) || halfLatin(word)) && !source.includes(word))),
  ];
}
