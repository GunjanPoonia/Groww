const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AADHAAR = /\b\d{4}\s?-?\s?\d{4}\s?-?\s?\d{4}\b/g;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const OTP = /\b(?:otp|one[- ]?time password)\s*(?:is|code)?\s*[:#=-]?\s*\d{4,8}\b/gi;
const ACCOUNT = /\b(?:a\/c|account|acct)\s*(?:no\.?|number)?\s*[:#=-]?\s*\d{6,18}\b/gi;
const PHONE = /\b(?:\+?\d{1,2}[\s-]?)?\d{5}[\s-]?\d{5}\b/g;

export function redactPii(value: string): string {
  return value
    .replace(PAN, "[REDACTED]")
    .replace(AADHAAR, "[REDACTED]")
    .replace(EMAIL, "[REDACTED]")
    .replace(OTP, "[REDACTED]")
    .replace(ACCOUNT, "[REDACTED]")
    .replace(PHONE, "[REDACTED]");
}

export function containsPii(value: string): boolean {
  return redactPii(value) !== value;
}

export function redactUnknown(value: unknown): unknown {
  if (typeof value === "string") return redactPii(value);
  if (Array.isArray(value)) return value.map(redactUnknown);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, redactUnknown(item)]),
    );
  }
  return value;
}
