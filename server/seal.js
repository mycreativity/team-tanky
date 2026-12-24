// Text that may stand in a log although it holds a player (#464): sealed with a key made of the admin token, so only the owner can open it.
import crypto from 'node:crypto';

const keyOf = (token) => crypto.scryptSync(token, 'team-tanky results', 32);

/** One word of base64url. */
export function seal(text, token) {
  const iv = crypto.randomBytes(12), box = crypto.createCipheriv('aes-256-gcm', keyOf(token), iv);
  const body = Buffer.concat([box.update(text, 'utf8'), box.final()]);
  return Buffer.concat([iv, box.getAuthTag(), body]).toString('base64url');
}

/** What was sealed; throws with another token. */
export function open(word, token) {
  const all = Buffer.from(word, 'base64url'), box = crypto.createDecipheriv('aes-256-gcm', keyOf(token), all.subarray(0, 12));
  box.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([box.update(all.subarray(28)), box.final()]).toString('utf8');
}
