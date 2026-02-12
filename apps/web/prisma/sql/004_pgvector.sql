-- pgvector extension for semantic name matching
-- Phase 2: Complements pg_trgm with embedding-based similarity
--
-- Prerequisites:
--   1. Enable pgvector extension in Supabase dashboard (Extensions → vector)
--   2. Set up embedding generation (OpenAI text-embedding-3-small or local model)
--   3. Add EMBEDDING_API_KEY to environment

-- Enable the extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Add embedding column to principals
-- 384 dimensions = all-MiniLM-L6-v2 or text-embedding-3-small (with dimension param)
ALTER TABLE principals
  ADD COLUMN IF NOT EXISTS name_embedding vector(384);

-- HNSW index for fast cosine similarity search
-- ef_construction=64 and m=16 are good defaults for <100K records
CREATE INDEX IF NOT EXISTS principals_name_embedding_idx
  ON principals USING hnsw (name_embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Example search query (for reference, not executed):
-- SELECT id, canonical_name, 1 - (name_embedding <=> $1::vector) AS cosine_sim
-- FROM principals
-- WHERE name_embedding IS NOT NULL
-- ORDER BY name_embedding <=> $1::vector
-- LIMIT 20;
