import { ENTITY_SUFFIXES } from "../constants/index.js";

/**
 * Normalize a business/individual name for matching.
 *
 * Steps (from spec):
 * 1. Uppercase
 * 2. Convert & to AND
 * 3. Strip punctuation
 * 4. Remove trailing entity suffixes (LLC, INC, CORP, etc.)
 * 5. Collapse whitespace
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

  return n;
}

/**
 * Normalize a license number for deterministic matching.
 * Uppercase, strip spaces. Keep hyphens.
 */
export function normalizeLicenseNumber(license: string): string {
  return license.toUpperCase().replace(/\s+/g, "");
}
