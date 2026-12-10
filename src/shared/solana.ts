const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function hasBase58Length(value: string, bytes: number): boolean {
  if (value.length < bytes || value.length > Math.ceil(bytes * 1.366)) return false;
  let magnitude = 0n;
  let zeroes = 0;
  while (value[zeroes] === '1') zeroes++;
  for (const char of value) {
    const index = alphabet.indexOf(char);
    if (index < 0) return false;
    magnitude = magnitude * 58n + BigInt(index);
  }
  const bits = magnitude === 0n ? 0 : magnitude.toString(2).length;
  return zeroes + Math.ceil(bits / 8) === bytes;
}

export function encodeBase58(bytes: Uint8Array): string {
  let magnitude = 0n;
  for (const byte of bytes) magnitude = magnitude * 256n + BigInt(byte);
  let text = '';
  while (magnitude > 0n) { text = alphabet[Number(magnitude % 58n)] + text; magnitude /= 58n; }
  let zeroes = 0;
  while (zeroes < bytes.length && bytes[zeroes] === 0) zeroes++;
  return '1'.repeat(zeroes) + text;
}

export const isSolanaAddress = (value: string) => hasBase58Length(value, 32);
export const isSolanaSignature = (value: string) => hasBase58Length(value, 64);
export const systemProgram = '11111111111111111111111111111111';
