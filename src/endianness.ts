// Procedures for changing the byte sex
// SQLite is always Big-Endian, JS follows the platform, which is Little-Endian on x86

import { debug } from "./vfs-http-types.js";

const swapNeeded = (() => {
  const ab = new ArrayBuffer(2);
  const u8 = new Uint8Array(ab);
  const u16 = new Uint16Array(ab);
  u8[0] = 0xf0;
  u8[1] = 0x0d;
  // Big
  if (u16[0] === 0xf00d) {
    debug["threads"]("System is Big-Endian");
    return false;
  }
  // Little
  if (u16[0] === 0x0df0) {
    debug["threads"]("System is Little-Endian");
    return true;
  }
  throw new Error(`Failed determining endianness: ${u16}`);
})();

export function ntoh16(data: Uint16Array) {
  if (swapNeeded) {
    for (let i = 0; i < data.length; i++) {
      data[i] = ((data[i] & 0xff00) >> 8) | ((data[i] & 0x00ff) << 8);
    }
  }
}
