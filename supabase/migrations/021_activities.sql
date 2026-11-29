-- ─────────────────────────────────────────────────────────────────────────────
-- Over-Sat CRM — Supabase Migration 021
-- Sales team planned activities & expenses (exhibitions, customer tours).
-- Stored per year, per person: {"2027": {"Michel Rieken": [rows...]}}.
-- Additive only — safe to run on production at any time.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.crm_settings
  ADD COLUMN IF NOT EXISTS activities_by_year jsonb DEFAULT '{}'::jsonb;
