const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function exampleIdentifier(bytes: number, tag: number, index: number): string {
  let value = 0x53796e00n + BigInt(tag);
  for (let i = 4; i < bytes - 2; i++) value = value * 256n + BigInt((i * 37 + index * 73 + tag * 19) % 251 + 1);
  value = value * 65_536n + BigInt(index);
  let encoded = '';
  while (value) {
    encoded = alphabet[Number(value % 58n)] + encoded;
    value /= 58n;
  }
  return encoded;
}

// The two namespaces are reserved for the shipped demonstrations.
const examples = new Set([
  ...[...'ABCDEFGHJKLMNPQR'].map(suffix => '1'.repeat(31) + suffix),
  ...[...'ABCDEFGHJKLM'].map(suffix => '1'.repeat(63) + suffix),
  exampleIdentifier(32, 1, 900), exampleIdentifier(32, 2, 901), exampleIdentifier(32, 3, 902),
  ...Array.from({ length: 60 }, (_, i) => exampleIdentifier(32, 10, i + 1)),
  ...Array.from({ length: 14 }, (_, i) => exampleIdentifier(64, 20, i + 1)),
]);

export const isExampleIdentifier = (value: string) => examples.has(value);
