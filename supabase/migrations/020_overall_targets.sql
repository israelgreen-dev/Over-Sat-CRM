-- ─────────────────────────────────────────────────────────────────────────────
-- Over-Sat CRM — Supabase Migration 020
-- Manual company-level yearly target ({"2026": 3500000, ...}).
-- When set (> 0) for a year it becomes the company "Plan" in plan-vs-actual
-- views; when 0/absent the plan falls back to the sum of manager targets.
-- Additive only — safe to run on production at any time.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.crm_settings
  ADD COLUMN IF NOT EXISTS overall_targets_by_year jsonb DEFAULT '{}'::jsonb;
