/**
 * Optional Devanagari numerals (१२३) for Marathi and Hindi translations.
 * Applied only to what's shown, copied and downloaded; the saved translation
 * keeps the original digits. Done by code, so no value can change.
 *
 * Off by default: documents must match official records, which here means
 * Western digits (0-9). To remove the option, delete this file and its uses in
 * document-translation.tsx.
 */
export const DEVANAGARI_NUMERALS_DEFAULT = false;
/** Whether survey and reference numbers such as 720/A1 are converted too. */
export const DEVANAGARI_IN_CODES_DEFAULT = false;

const TARGETS = new Set(["mr", "hi"]);

export function offersDevanagariNumerals(targetLang: string): boolean {
  return TARGETS.has(targetLang);
}

const convert = (text: string) =>
  text.replace(/[0-9]/g, (d) => String.fromCharCode(0x0966 + Number(d)));

// Emails and web addresses must keep working, so they're never touched.
const ADDRESS = /@|:\/\/|www\.|\.[a-z]{2,}\//i;

/**
 * Converts one word. Words with English letters are codes: they stay as they
 * are unless `includeCodes` is on and they're slash-separated survey or
 * reference numbers. Then each part's digits are converted and its letters
 * kept; parts with more than two letters (such as a GSTIN) are left alone.
 */
function convertWord(word: string, includeCodes: boolean): string {
  if (!/[A-Za-z]/.test(word)) return convert(word);
  if (!includeCodes || !word.includes("/") || ADDRESS.test(word)) return word;
  return word
    .split("/")
    .map((part) => ((part.match(/[A-Za-z]/g)?.length ?? 0) <= 2 ? convert(part) : part))
    .join("/");
}

/** Originals quoted in parentheses in English are always left as written. */
export function toDevanagariNumerals(text: string, includeCodes = false): string {
  return text.replace(/\([^()]*\)|[^\s|()]+/g, (token) => {
    if (!token.startsWith("(")) return convertWord(token, includeCodes);
    if (/[A-Za-z]/.test(token) && !/\p{Script=Devanagari}/u.test(token)) return token;
    return token.replace(/[^\s|()]+/g, (word) => convertWord(word, includeCodes));
  });
}
