import argon2 from 'argon2';

/** argon2id with library defaults (memory-hard); parameters are stored inside the hash string. */
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/** A fixed hash used to spend the same time when the user does not exist (prevents user enumeration by timing). */
let dummyHash: Promise<string> | undefined;
export function dummyVerify(password: string): Promise<boolean> {
  dummyHash ??= hashPassword('timing-equaliser-not-a-real-password');
  return dummyHash.then((h) => verifyPassword(h, password));
}
