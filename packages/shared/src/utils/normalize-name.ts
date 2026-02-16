import { ENTITY_SUFFIXES, GENERATIONAL_SUFFIXES } from "../constants/index.js";

/**
 * Normalize a business/individual name for matching.
 *
 * Steps (from spec):
 * 1. Uppercase
 * 2. Convert & to AND
 * 3. Strip punctuation
 * 4. Remove trailing entity suffixes (LLC, INC, CORP, etc.)
 * 5. Remove trailing generational suffixes (JR, SR, III, etc.)
 * 6. Collapse whitespace
 */
export function normalizePrincipalName(name: string): string {
  let n = name.toUpperCase();

  // & → AND
  n = n.replace(/&/g, " AND ");

  // Strip punctuation (keep alphanumeric, spaces, hyphens)
  n = n.replace(/[^A-Z0-9\s-]/g, "");

  // Collapse whitespace
  n = n.replace(/\s+/g, " ").trim();

  // Remove trailing entity suffixes (strip repeatedly in case of "LLC CO")
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of ENTITY_SUFFIXES) {
      const pattern = new RegExp(`\\s+${suffix.replace(/\s+/g, "\\s+")}$`);
      if (pattern.test(n)) {
        n = n.replace(pattern, "").trim();
        changed = true;
      }
    }
  }

  // Remove trailing generational suffixes (JR, SR, III, etc.)
  changed = true;
  while (changed) {
    changed = false;
    for (const suffix of GENERATIONAL_SUFFIXES) {
      const pattern = new RegExp(`\\s+${suffix}$`);
      if (pattern.test(n)) {
        n = n.replace(pattern, "").trim();
        changed = true;
      }
    }
  }

  return n;
}

/**
 * Normalize a license number for deterministic matching.
 * Uppercase, strip spaces. Keep hyphens.
 */
export function normalizeLicenseNumber(license: string): string {
  return license.toUpperCase().replace(/\s+/g, "");
}

/**
 * Normalize a phone number for matching.
 * Strip everything except digits.
 */
export function normalizePhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  // Strip leading "1" country code if 11 digits
  if (digits.length === 11 && digits.startsWith("1")) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Normalize a FEIN (Federal EIN) for matching.
 * Strip hyphens and spaces, should be 9 digits.
 */
export function normalizeFein(fein: string): string {
  return fein.replace(/[\s-]/g, "");
}
