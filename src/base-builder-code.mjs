import { concatHex, stringToHex, toHex } from 'viem';

export const DINN_BUILDER_CODE = 'bc_fqtga3iu';
// ERC-8021 schema 0: ASCII codes, byte count, schema byte, 16-byte marker.
const marker = '8021'.repeat(8);
const suffix = concatHex([stringToHex(DINN_BUILDER_CODE), toHex(DINN_BUILDER_CODE.length, {size: 1}), '0x00', '0x' + marker]);

export function attributedBaseData(data) {
  // Preserve existing attribution supplied by a routing partner.
  if (data.toLowerCase().endsWith(marker)) return data;
  return concatHex([data, suffix]);
}
