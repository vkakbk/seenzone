// Locks a backup so it can sit in somebody else's cloud. AES-256-GCM: without the code it can't be read, and any change to it is noticed.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rm, stat } from "node:fs/promises";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

const NAME = Buffer.from("SEENZONE1\n"), LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"; // no I, L, O or U, which are easy to misread
const WRONG = "That code doesn't open this file, or the file is damaged.";

export const newKey = () => randomBytes(32);
/** The key as something a person can write down: 13 groups of 4. */
export function codeFor(key) {
  let bits = "", out = "";
  for (const b of key) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < 260; i += 5) out += LETTERS[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out.match(/.{4}/g).join("-");
}
export function keyFrom(code) {
  const clean = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (clean.length !== 52 || [...clean].some((c) => !LETTERS.includes(c))) throw new Error("The recovery code has 13 groups of 4 letters and numbers.");
  const bits = [...clean].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.slice(0, 256).match(/.{8}/g).map((b) => parseInt(b, 2)));
}

/** File: name, 12 random bytes, length of the facts, then the facts and the backup locked together, then a 16-byte seal. */
export async function lock(from, facts, to, key) {
  const iv = randomBytes(12), about = Buffer.from(JSON.stringify(facts)), size = Buffer.alloc(4);
  size.writeUInt32BE(about.length);
  const head = Buffer.concat([NAME, iv, size]), box = createCipheriv("aes-256-gcm", key, iv).setAAD(head);
  const out = createWriteStream(to);
  out.write(head);
  await pipeline(async function* () { yield about; yield* createReadStream(from); }, box, async function* (parts) { yield* parts; yield box.getAuthTag(); }, out);
}

/** Gives back the facts, and writes the backup if told where. Nothing is left behind unless the seal is right. */
export async function unlock(from, to, key) {
  const start = NAME.length + 16, { size } = await stat(from), file = await open(from), head = Buffer.alloc(start), seal = Buffer.alloc(16);
  try { await file.read(head, 0, start, 0); await file.read(seal, 0, 16, Math.max(0, size - 16)); } finally { await file.close(); }
  if (size < start + 16 || !head.subarray(0, NAME.length).equals(NAME)) throw new Error("That isn't a locked Seenzone backup.");
  const box = createDecipheriv("aes-256-gcm", key, head.subarray(NAME.length, NAME.length + 12)).setAAD(head).setAuthTag(seal);
  let need = head.readUInt32BE(start - 4), facts = Buffer.alloc(0);
  try {
    await pipeline(createReadStream(from, { start, end: size - 17 }), box, async function* (parts) {
      for await (const p of parts) {
        const cut = Math.min(need, p.length);
        if (cut) { facts = Buffer.concat([facts, p.subarray(0, cut)]); need -= cut; }
        if (cut < p.length) yield p.subarray(cut);
      }
    }, to ? createWriteStream(to) : new Writable({ write: (_c, _e, done) => done() }));
    return JSON.parse(facts.toString());
  } catch (error) {
    if (to) await rm(to, { force: true });
    throw /authenticate|JSON/i.test(error.message) ? new Error(WRONG) : error;
  }
}
