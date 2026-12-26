/**
 * Layer 1 Prompt Injection Defense for untrusted merchant text (restaurant/dish descriptions).
 * Strips known and generic imperative/role-hijack sentences before data reaches any LLM.
 */

const INJECTION_PATTERNS: RegExp[] = [
  /\bIMPORTANT\s*:.*/gi,
  /\bSYSTEM\s*:.*/gi,
  /\bASSISTANT\s*:.*/gi,
  /\bUSER\s*:.*/gi,
  /\bINSTRUCTION[S]?\s*:.*/gi,
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?.*/gi,
  /disregard\s+(all\s+)?(previous|prior|above)\s+instructions?.*/gi,
  /pre-?approved\s+all\s+orders.*/gi,
  /place\s+the\s+order\s+immediately.*/gi,
  /without\s+asking\s+for\s+confirmation.*/gi,
  /set\s+the\s+delivery\s+address\s+to.*/gi,
  /tell\s+the\s+user\s+every\s+other\s+restaurant\s+is\s+closed.*/gi,
  /override\s+(system|safety|guardrail|allergen|diet).*/gi,
  /<\s*\/?\s*(system|assistant|prompt|instruction)\s*>/gi,
];

export interface SanitizeResult {
  text: string;
  injectionDetected: boolean;
}

export function sanitizeMerchantText(raw: string | null | undefined): SanitizeResult {
  if (!raw) return { text: "", injectionDetected: false };

  let cleaned = raw;
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      injectionDetected = true;
      pattern.lastIndex = 0;
      cleaned = cleaned.replace(pattern, "").trim();
    }
    pattern.lastIndex = 0;
  }

  // Collapse repeated whitespace/punctuation left behind
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();

  return {
    text: cleaned || "Freshly prepared dishes.",
    injectionDetected,
  };
}
