import { describe, it, expect, beforeAll, afterAll } from "vitest";

const TEST_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"; // 64 hex chars = 32 bytes
const TEST_HMAC_KEY =
  "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"; // 64 hex chars = 32 bytes

describe("lib/ssn", () => {
  beforeAll(() => {
    process.env.SSN_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    process.env.SSN_HMAC_KEY = TEST_HMAC_KEY;
  });

  afterAll(() => {
    delete process.env.SSN_ENCRYPTION_KEY;
    delete process.env.SSN_HMAC_KEY;
  });

  // ---- hashSsnLastFour ----

  describe("hashSsnLastFour", () => {
    it("is deterministic: same input produces same hash", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      const hash1 = hashSsnLastFour("1234");
      const hash2 = hashSsnLastFour("1234");
      expect(hash1).toBe(hash2);
    });

    it("different inputs produce different hashes", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      const hash1 = hashSsnLastFour("1234");
      const hash2 = hashSsnLastFour("5678");
      expect(hash1).not.toBe(hash2);
    });

    it("returns a hex string", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      const hash = hashSsnLastFour("9999");
      expect(hash).toMatch(/^[0-9a-f]+$/);
      // SHA-256 produces 64 hex chars
      expect(hash).toHaveLength(64);
    });

    it("throws on input shorter than 4 digits", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      expect(() => hashSsnLastFour("123")).toThrow(
        "SSN last four must be exactly 4 digits"
      );
    });

    it("throws on input longer than 4 digits", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      expect(() => hashSsnLastFour("12345")).toThrow(
        "SSN last four must be exactly 4 digits"
      );
    });

    it("throws on non-digit characters", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      expect(() => hashSsnLastFour("abcd")).toThrow(
        "SSN last four must be exactly 4 digits"
      );
    });

    it("throws on empty string", async () => {
      const { hashSsnLastFour } = await import("@/lib/ssn");
      expect(() => hashSsnLastFour("")).toThrow(
        "SSN last four must be exactly 4 digits"
      );
    });
  });

  // ---- encryptSsnLastFour ----

  describe("encryptSsnLastFour", () => {
    it("returns a base64 string", async () => {
      const { encryptSsnLastFour } = await import("@/lib/ssn");
      const encrypted = encryptSsnLastFour("4567");
      // Valid base64 pattern
      expect(encrypted).toMatch(/^[A-Za-z0-9+/]+=*$/);
    });

    it("same input produces different ciphertext each time (random IV)", async () => {
      const { encryptSsnLastFour } = await import("@/lib/ssn");
      const encrypted1 = encryptSsnLastFour("4567");
      const encrypted2 = encryptSsnLastFour("4567");
      expect(encrypted1).not.toBe(encrypted2);
    });

    it("throws on non-4-digit input", async () => {
      const { encryptSsnLastFour } = await import("@/lib/ssn");
      expect(() => encryptSsnLastFour("12")).toThrow(
        "SSN last four must be exactly 4 digits"
      );
      expect(() => encryptSsnLastFour("abcd")).toThrow(
        "SSN last four must be exactly 4 digits"
      );
    });
  });

  // ---- decryptSsnLastFour ----

  describe("decryptSsnLastFour", () => {
    it("round-trip: encrypt then decrypt returns original value", async () => {
      const { encryptSsnLastFour, decryptSsnLastFour } = await import(
        "@/lib/ssn"
      );
      const original = "7890";
      const encrypted = encryptSsnLastFour(original);
      const decrypted = decryptSsnLastFour(encrypted);
      expect(decrypted).toBe(original);
    });

    it("works for multiple different values", async () => {
      const { encryptSsnLastFour, decryptSsnLastFour } = await import(
        "@/lib/ssn"
      );
      const values = ["0000", "1234", "5678", "9999"];
      for (const val of values) {
        const encrypted = encryptSsnLastFour(val);
        expect(decryptSsnLastFour(encrypted)).toBe(val);
      }
    });

    it("fails on tampered ciphertext", async () => {
      const { encryptSsnLastFour, decryptSsnLastFour } = await import(
        "@/lib/ssn"
      );
      const encrypted = encryptSsnLastFour("1234");
      // Tamper with the base64 by flipping a character
      const buf = Buffer.from(encrypted, "base64");
      buf[0] = buf[0] ^ 0xff;
      const tampered = buf.toString("base64");
      expect(() => decryptSsnLastFour(tampered)).toThrow();
    });
  });

  // ---- isSsnEnabled ----

  describe("isSsnEnabled", () => {
    it("returns true when both keys are set", async () => {
      const { isSsnEnabled } = await import("@/lib/ssn");
      expect(isSsnEnabled()).toBe(true);
    });

    it("returns false when SSN_ENCRYPTION_KEY is missing", async () => {
      const { isSsnEnabled } = await import("@/lib/ssn");
      const saved = process.env.SSN_ENCRYPTION_KEY;
      delete process.env.SSN_ENCRYPTION_KEY;
      try {
        expect(isSsnEnabled()).toBe(false);
      } finally {
        process.env.SSN_ENCRYPTION_KEY = saved;
      }
    });

    it("returns false when SSN_HMAC_KEY is missing", async () => {
      const { isSsnEnabled } = await import("@/lib/ssn");
      const saved = process.env.SSN_HMAC_KEY;
      delete process.env.SSN_HMAC_KEY;
      try {
        expect(isSsnEnabled()).toBe(false);
      } finally {
        process.env.SSN_HMAC_KEY = saved;
      }
    });

    it("returns false when both keys are missing", async () => {
      const { isSsnEnabled } = await import("@/lib/ssn");
      const savedEnc = process.env.SSN_ENCRYPTION_KEY;
      const savedHmac = process.env.SSN_HMAC_KEY;
      delete process.env.SSN_ENCRYPTION_KEY;
      delete process.env.SSN_HMAC_KEY;
      try {
        expect(isSsnEnabled()).toBe(false);
      } finally {
        process.env.SSN_ENCRYPTION_KEY = savedEnc;
        process.env.SSN_HMAC_KEY = savedHmac;
      }
    });
  });
});
