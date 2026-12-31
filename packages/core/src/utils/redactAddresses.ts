// eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- Package exports use declarations.
export function redactAddresses(text: string) {
  // Calldata cannot be split into words without its ABI, so retain only the
  // first four bytes of longer hex data. A match ends at any non-hex character
  // or at the next 0x, so suffixes and adjacent values cannot hide an address.
  return text.replace(
    /0x((?:(?!0x)[0-9a-f])+)(?=0x|[^0-9a-f]|$)/gi,
    function (match, hex: string) {
      if (hex.length === 40) {
        return "[address]";
      }
      if (hex.length === 64) {
        // Addresses are left-padded in ABI words and right-padded as bytes20.
        return /^0{24}|0{24}$/.test(hex) ? "[address]" : match;
      }
      if (hex.length < 40) {
        return match;
      }
      return `0x${hex.slice(0, 8)}[data]`;
    },
  );
}
