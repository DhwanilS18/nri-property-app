/**
 * Normalises a phone number to E.164 (+<country><number>) for OTP sign-in.
 * A 10-digit number with no country code is treated as Indian (+91), since
 * tenants and field staff are in Ahmedabad; owners abroad type their code.
 */
export function toE164(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return null;
}
