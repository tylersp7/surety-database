import { prisma } from "./db";
import { createLogger } from "./logger";
import { normalizeFein } from "@surety/shared";

// ─── Types ──────────────────────────────────────────────

export interface FeinValidationResult {
  isValid: boolean;
  provider: string;
  businessName?: string | null;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    zip?: string;
  } | null;
  officers?: { name: string; title?: string }[] | null;
}

interface FeinProvider {
  name: string;
  validate(fein: string): Promise<FeinValidationResult>;
}

// ─── Provider Implementations ───────────────────────────

class EINSearchProvider implements FeinProvider {
  name = "einsearch";
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async validate(fein: string): Promise<FeinValidationResult> {
    const normalized = normalizeFein(fein);
    const res = await fetch(
      `https://api.einsearch.com/v1/ein/${normalized}`,
      {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      }
    );

    if (!res.ok) {
      if (res.status === 404) {
        return { isValid: false, provider: this.name };
      }
      throw new Error(`EINSearch API error: ${res.status}`);
    }

    const data = await res.json();
    return {
      isValid: true,
      provider: this.name,
      businessName: data.business_name ?? null,
      address: data.address
        ? {
            street: data.address.street,
            city: data.address.city,
            state: data.address.state,
            zip: data.address.zip,
          }
        : null,
      officers: data.officers?.map((o: { name: string; title?: string }) => ({
        name: o.name,
        title: o.title,
      })) ?? null,
    };
  }
}

class TaxIdProProvider implements FeinProvider {
  name = "taxidpro";
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async validate(fein: string): Promise<FeinValidationResult> {
    const normalized = normalizeFein(fein);
    const res = await fetch(
      `https://api.taxid.pro/v1/validate/${normalized}`,
      {
        headers: { "X-API-Key": this.apiKey },
      }
    );

    if (!res.ok) {
      if (res.status === 404) {
        return { isValid: false, provider: this.name };
      }
      throw new Error(`TaxIdPro API error: ${res.status}`);
    }

    const data = await res.json();
    return {
      isValid: data.valid === true,
      provider: this.name,
      businessName: data.name ?? null,
      address: data.address
        ? {
            street: data.address.line1,
            city: data.address.city,
            state: data.address.state,
            zip: data.address.postal_code,
          }
        : null,
      officers: data.officers?.map((o: { name: string; title?: string }) => ({
        name: o.name,
        title: o.title,
      })) ?? null,
    };
  }
}

// ─── Factory ────────────────────────────────────────────

let cachedProvider: FeinProvider | null | undefined;

/**
 * Get the configured FEIN provider, or null if not configured.
 * Reads FEIN_PROVIDER env var to select implementation.
 */
export function getFeinProvider(): FeinProvider | null {
  if (cachedProvider !== undefined) return cachedProvider;

  const providerName = process.env.FEIN_PROVIDER;
  if (!providerName) {
    cachedProvider = null;
    return null;
  }

  switch (providerName) {
    case "einsearch": {
      const key = process.env.EINSEARCH_API_KEY;
      if (!key) {
        console.warn("[fein] FEIN_PROVIDER=einsearch but EINSEARCH_API_KEY not set");
        cachedProvider = null;
        return null;
      }
      cachedProvider = new EINSearchProvider(key);
      return cachedProvider;
    }
    case "taxidpro": {
      const key = process.env.TAXIDPRO_API_KEY;
      if (!key) {
        console.warn("[fein] FEIN_PROVIDER=taxidpro but TAXIDPRO_API_KEY not set");
        cachedProvider = null;
        return null;
      }
      cachedProvider = new TaxIdProProvider(key);
      return cachedProvider;
    }
    default:
      console.warn(`[fein] Unknown FEIN_PROVIDER: ${providerName}`);
      cachedProvider = null;
      return null;
  }
}

/** Reset cached provider (for testing) */
export function _resetProvider() {
  cachedProvider = undefined;
}

// ─── Cache Layer ────────────────────────────────────────

const DEFAULT_CACHE_DAYS = 90;

function getCacheDays(): number {
  const envVal = process.env.FEIN_CACHE_DAYS;
  if (envVal) {
    const parsed = parseInt(envVal, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_CACHE_DAYS;
}

/**
 * Validate a FEIN using the configured provider with caching.
 * Returns cached result if available and not expired.
 * Returns null if no provider is configured.
 */
export async function validateFein(
  fein: string
): Promise<FeinValidationResult | null> {
  const provider = getFeinProvider();
  if (!provider) return null;

  const log = createLogger("fein-provider");
  const normalized = normalizeFein(fein);

  // Check cache
  const cached = await prisma.feinValidationCache.findUnique({
    where: { fein: normalized },
  });

  if (cached && cached.expiresAt > new Date()) {
    return {
      isValid: cached.isValid,
      provider: cached.provider,
      businessName: cached.businessName,
      address: cached.address as FeinValidationResult["address"],
      officers: cached.officers as FeinValidationResult["officers"],
    };
  }

  // Call provider
  try {
    const result = await provider.validate(normalized);

    const cacheDays = getCacheDays();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + cacheDays);

    // Upsert cache entry
    await prisma.feinValidationCache.upsert({
      where: { fein: normalized },
      update: {
        isValid: result.isValid,
        provider: result.provider,
        businessName: result.businessName ?? null,
        address: result.address ? JSON.parse(JSON.stringify(result.address)) : null,
        officers: result.officers ? JSON.parse(JSON.stringify(result.officers)) : null,
        validatedAt: new Date(),
        expiresAt,
      },
      create: {
        fein: normalized,
        isValid: result.isValid,
        provider: result.provider,
        businessName: result.businessName ?? null,
        address: result.address ? JSON.parse(JSON.stringify(result.address)) : null,
        officers: result.officers ? JSON.parse(JSON.stringify(result.officers)) : null,
        expiresAt,
      },
    });

    return result;
  } catch (err) {
    log.error("FEIN validation failed", err instanceof Error ? err : undefined);
    return null;
  }
}
