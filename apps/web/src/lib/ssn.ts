import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "crypto";

/**
 * SSN Last-Four Encryption & Hashing
 *
 * Two-pronged approach:
 * 1. HMAC-SHA256 hash for deterministic search (same input → same hash)
 * 2. AES-256-GCM encryption for authorized display (decrypt when needed)
 *
 * Keys come from environment variables (also stored in Supabase Vault as backup).
 */

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // GCM standard
const AUTH_TAG_LENGTH = 16;

function getEncryptionKey(): Buffer {
  const key = process.env.SSN_ENCRYPTION_KEY;
  if (!key) throw new Error("SSN_ENCRYPTION_KEY not configured");
  return Buffer.from(key, "hex");
}

function getHmacKey(): Buffer {
  const key = process.env.SSN_HMAC_KEY;
  if (!key) throw new Error("SSN_HMAC_KEY not configured");
  return Buffer.from(key, "hex");
}

/**
 * Compute a deterministic HMAC-SHA256 hash of SSN last four digits.
 * Used for search lookups — same input always produces same hash.
 */
export function hashSsnLastFour(lastFour: string): string {
  if (!/^\d{4}$/.test(lastFour)) {
    throw new Error("SSN last four must be exactly 4 digits");
  }
  return createHmac("sha256", getHmacKey()).update(lastFour).digest("hex");
}

/**
 * Encrypt SSN last four digits with AES-256-GCM.
 * Returns a base64 string containing IV + ciphertext + auth tag.
 */
export function encryptSsnLastFour(lastFour: string): string {
  if (!/^\d{4}$/.test(lastFour)) {
    throw new Error("SSN last four must be exactly 4 digits");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, getEncryptionKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const encrypted = Buffer.concat([
    cipher.update(lastFour, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  // Pack: IV (12) + encrypted (4) + authTag (16) = 32 bytes
  return Buffer.concat([iv, encrypted, authTag]).toString("base64");
}

/**
 * Decrypt SSN last four digits from AES-256-GCM encrypted base64 string.
 */
export function decryptSsnLastFour(encrypted: string): string {
  const buf = Buffer.from(encrypted, "base64");
  const iv = buf.subarray(0, IV_LENGTH);
  const authTag = buf.subarray(buf.length - AUTH_TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH, buf.length - AUTH_TAG_LENGTH);

  const decipher = createDecipheriv(ALGORITHM, getEncryptionKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * Check if SSN encryption keys are configured.
 * Returns false if keys are missing (feature gracefully disabled).
 */
export function isSsnEnabled(): boolean {
  return !!(process.env.SSN_ENCRYPTION_KEY && process.env.SSN_HMAC_KEY);
}
