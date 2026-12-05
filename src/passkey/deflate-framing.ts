/** RFC 1951 framing check: validates exact input/output sizes without allocating plaintext.
 * DecompressionStream implementations can silently accept trailing bytes. */
export function exactDeflateFrame(bytes: Uint8Array, expectedSize: number): boolean {
  let position = 0; let output = 0;
  const invalid = () => { throw new Error('Invalid DEFLATE frame'); };
  const bits = (count: number) => {
    if (position + count > bytes.length * 8) return invalid();
    let value = 0;
    for (let i = 0; i < count; i++, position++) value |= ((bytes[position >> 3] >> (position & 7)) & 1) << i;
    return value;
  };
  const tree = (lengths: number[]) => {
    const counts = new Array<number>(16).fill(0); const next = new Array<number>(16).fill(0);
    const tables = Array.from({ length: 16 }, () => new Map<number, number>());
    for (const length of lengths) { if (length < 0 || length > 15) invalid(); if (length) counts[length]++; }
    let code = 0;
    for (let length = 1; length <= 15; length++) {
      code = (code + counts[length - 1]) << 1;
      if (code + counts[length] > 1 << length) invalid();
      next[length] = code;
    }
    lengths.forEach((length, symbol) => { if (length) tables[length].set(next[length]++, symbol); });
    return () => {
      let code = 0;
      for (let length = 1; length <= 15; length++) { code = (code << 1) | bits(1); const symbol = tables[length].get(code); if (symbol !== undefined) return symbol; }
      return invalid();
    };
  };
  const lengthBase = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const lengthExtra = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const distanceBase = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  try {
    let final = false;
    while (!final) {
      final = bits(1) === 1; const type = bits(2);
      if (type === 0) {
        position = (position + 7) & ~7; const length = bits(16);
        if ((length ^ bits(16)) !== 65535 || position + length * 8 > bytes.length * 8) return false;
        position += length * 8; output += length;
      } else {
        let literalLengths: number[]; let distanceLengths: number[];
        if (type === 1) {
          literalLengths = Array.from({ length: 288 }, (_, n) => n < 144 ? 8 : n < 256 ? 9 : n < 280 ? 7 : 8);
          distanceLengths = new Array<number>(32).fill(5);
        } else if (type === 2) {
          const literals = bits(5) + 257; const distances = bits(5) + 1; const codes = bits(4) + 4;
          if (literals > 286) return false;
          const order = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
          const codeLengths = new Array<number>(19).fill(0);
          for (let n = 0; n < codes; n++) codeLengths[order[n]] = bits(3);
          const code = tree(codeLengths); const lengths: number[] = [];
          while (lengths.length < literals + distances) {
            const symbol = code();
            if (symbol < 16) lengths.push(symbol);
            else {
              if (symbol === 16 && !lengths.length) return false;
              const count = symbol === 16 ? bits(2) + 3 : symbol === 17 ? bits(3) + 3 : bits(7) + 11;
              const repeated = symbol === 16 ? lengths[lengths.length - 1] : 0;
              if (lengths.length + count > literals + distances) return false;
              lengths.push(...new Array<number>(count).fill(repeated));
            }
          }
          literalLengths = lengths.slice(0, literals); distanceLengths = lengths.slice(literals);
        } else return false;
        if (!literalLengths[256]) return false;
        const literal = tree(literalLengths); const distance = tree(distanceLengths);
        while (true) {
          const symbol = literal();
          if (symbol === 256) break;
          if (symbol < 256) output++;
          else {
            if (symbol > 285) return false;
            const length = lengthBase[symbol - 257] + bits(lengthExtra[symbol - 257]);
            const d = distance(); if (d > 29) return false;
            const offset = distanceBase[d] + bits(d < 4 ? 0 : (d >> 1) - 1);
            if (offset > output) return false;
            output += length;
          }
          if (output > expectedSize) return false;
        }
      }
      if (output > expectedSize) return false;
    }
    return output === expectedSize && Math.ceil(position / 8) === bytes.length;
  } catch { return false; }
}
