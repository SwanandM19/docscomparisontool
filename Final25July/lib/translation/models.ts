/**
 * Models offered on the translation screen, with approximate prices. Safe to
 * import from the browser. The server only accepts models listed here.
 *
 * Prices are paid-tier list prices in USD per 1 million tokens, checked on
 * 2026-12-05. Google changes them; re-check before relying on the figures.
 */

export interface TranslationModelOption {
  id: string;
  label: string;
  /** "lite" models are cheaper and weaker. */
  tier: "standard" | "lite";
  /**
   * Tokens used to translate and check one typed page (about 3,000
   * characters), scaled from English→Marathi tests on 2026-12-05 (three runs
   * for 3.5 Flash-Lite, one for each other model).
   */
  perPage: { input: number; output: number };
}

export const TRANSLATION_MODELS: TranslationModelOption[] = [
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", tier: "standard", perPage: { input: 6600, output: 20600 } },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", tier: "standard", perPage: { input: 6600, output: 14100 } },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", tier: "lite", perPage: { input: 8800, output: 3700 } },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", tier: "lite", perPage: { input: 11600, output: 5100 } },
];

interface Price {
  input: number;
  /** Includes the model's "thinking" tokens. */
  output: number;
}

const PRICES: Record<string, Price> = {
  // Not on Google's current price page; this is the earlier published price.
  "gemini-3.5-flash": { input: 1.5, output: 9 },
  "gemini-3.6-flash": { input: 0.75, output: 3.75 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
};

/** Announced prices that take over on a given date. */
const PRICE_CHANGES: Record<string, { from: string; price: Price }> = {
  "gemini-3.6-flash": { from: "2027-01-01", price: { input: 1.5, output: 7.5 } },
};

export function isOfferedModel(id: string): boolean {
  return TRANSLATION_MODELS.some((m) => m.id === id);
}

export function modelLabel(id: string): string {
  return TRANSLATION_MODELS.find((m) => m.id === id)?.label ?? id;
}

export function isLiteModel(id: string): boolean {
  const known = TRANSLATION_MODELS.find((m) => m.id === id);
  return known ? known.tier === "lite" : /lite/i.test(id);
}

/** Approximate cost in USD, or null when the model's price isn't listed. */
export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  date: Date = new Date()
): number | null {
  const change = PRICE_CHANGES[model];
  const price = change && date >= new Date(change.from) ? change.price : PRICES[model];
  if (!price) return null;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

export function estimatePerPageUsd(id: string): number | null {
  const known = TRANSLATION_MODELS.find((m) => m.id === id);
  return known ? estimateCostUsd(id, known.perPage.input, known.perPage.output) : null;
}

export function formatUsd(usd: number): string {
  return usd < 0.001 ? "under $0.001" : `$${usd.toFixed(usd < 0.1 ? 3 : 2)}`;
}
