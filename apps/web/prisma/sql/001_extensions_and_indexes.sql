-- Extensions (must be enabled by a superuser or via Supabase dashboard)
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;  -- Soundex, Metaphone, Levenshtein

-- GIN trigram indexes for fuzzy name matching
CREATE INDEX IF NOT EXISTS principals_name_trgm_idx
  ON principals USING gin (name_normalized gin_trgm_ops);

CREATE INDEX IF NOT EXISTS principal_aliases_trgm_idx
  ON principal_aliases USING gin (alias_normalized gin_trgm_ops);

-- GIN trigram index for spouse name fuzzy matching
CREATE INDEX IF NOT EXISTS principals_spouse_name_trgm_idx
  ON principals USING gin (spouse_name_normalized gin_trgm_ops);

-- GIN trigram index for associate name fuzzy matching
CREATE INDEX IF NOT EXISTS principal_associates_name_trgm_idx
  ON principal_associates USING gin (name_normalized gin_trgm_ops);
