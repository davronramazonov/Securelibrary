export type ByteRange = { start: number; end: number };

export function parseSingleByteRange(header: string, size: number): ByteRange | null {
  if (!Number.isSafeInteger(size) || size <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const suffixLength = match[2] && !match[1] ? Number(match[2]) : 0;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - suffixLength);
  const requestedEnd = match[2] && match[1] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start < 0 || requestedEnd < start || start >= size || suffixLength === 0 && !match[1]) return null;
  return { start, end: Math.min(requestedEnd, size - 1) };
}

export function isValidTelegramId(value: string): boolean {
  return /^\d{5,20}$/.test(value);
}
