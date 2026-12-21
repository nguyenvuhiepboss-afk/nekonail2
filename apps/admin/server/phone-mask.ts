const FALLBACK_MASK = 'xxx';
const SAFE_PHONE_CHARS = /^(?:\(\+84\)|\+?)[0-9 \t\u00a0().-]+$/;
const CANONICAL_MASKED_PHONE = /^0[0-9]{2}xxx[0-9]{4}$/;
const EMBEDDED_PHONE_PATTERN =
  /(?<![0-9])(?:\(\+84\)|\([ \t\u00a0]*0[0-9]{1,3}[ \t\u00a0]*\)|\+84|0)(?:[ \t\u00a0.-]*[0-9]){6,}(?![0-9])/g;

/**
 * Mask a customer phone number for staff-facing responses using the canonical
 * `093xxx8907` pattern. Abnormal, multi-number, formula-prefixed, or
 * non-ASCII inputs fail closed to `'xxx'` so hidden digits are never leaked.
 */
export function maskCustomerPhone(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return FALLBACK_MASK;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (CANONICAL_MASKED_PHONE.test(trimmed)) return trimmed;
  if (!SAFE_PHONE_CHARS.test(trimmed)) return FALLBACK_MASK;

  const digits = trimmed
    .replace(/[ \t\u00a0().-]+/g, '')
    .replace(/^\+84/, '0')
    .replace(/^\+/, '');
  if (!/^[0-9]+$/.test(digits)) return FALLBACK_MASK;

  if (digits.length >= 10 && digits.length <= 15) {
    return `${digits.slice(0, 3)}xxx${digits.slice(-4)}`;
  }
  if (digits.length >= 7 && digits.length <= 9) {
    return `${digits.slice(0, 2)}xxx${digits.slice(-2)}`;
  }
  return FALLBACK_MASK;
}

/**
 * Mask phone-like digit sequences embedded in free-text fields (such as bill
 * cancel reasons or customer names imported from raw shop notes) for staff.
 */
export function maskPhonesInText(text: string): string {
  if (!text) return text;
  return text.replace(EMBEDDED_PHONE_PATTERN, (match) => {
    const digits = match
      .replace(/[ \t\u00a0().-]+/g, '')
      .replace(/^\+84/, '0');
    if (digits.length < 8) return match;
    return maskCustomerPhone(match);
  });
}
