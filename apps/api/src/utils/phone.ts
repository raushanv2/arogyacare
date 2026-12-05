/**
 * Normalizes phone numbers to a consistent E.164-like representation
 * so shared family lookups and OTP checks match reliably regardless of spaces/dashes.
 */
export function normalizePhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-().]/g, '').trim();
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length === 10) {
    return `+91${digitsOnly}`;
  }
  if (digitsOnly.length > 10 && !cleaned.startsWith('+')) {
    return `+${digitsOnly}`;
  }
  return cleaned;
}
