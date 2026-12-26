export function maskPhone(phone: string | null | undefined): string {
  const raw = (phone ?? '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  const normalized = raw.startsWith('+84') && digits.startsWith('84')
    ? '0' + digits.slice(2)
    : digits;
  if (!normalized) return 'xxx';
  if (normalized.length < 7) {
    return normalized.length <= 3
      ? 'xxx'
      : normalized.slice(0, 2) + 'xxx';
  }
  return normalized.slice(0, 3) + 'xxx' + normalized.slice(-4);
}
