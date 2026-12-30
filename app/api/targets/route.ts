/**
 * /api/targets — per-manager target updates.
 *
 * crm_settings is writable only by admin / head_of_sales under RLS, so
 * managers maintain their own targets through this route instead: it merges
 * ONLY the caller's slice (their product target rows + quarterly split, per
 * year) into the stored settings via the service role. A manager can never
 * touch another manager's rows; admin / head_of_sales may pass `manager` to
 * edit anyone (they normally use the regular settings save instead).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { rateLimit, callerIp } from '@/lib/rate-limit'
import { serviceClient } from '@/lib/recipients'
import type { ProductTargetRow, QuarterlyData } from '@/app/components/TargetsTab'
import type { ActivityRow } from '@/app/components/ActivitiesTab'

const MAX_ROWS_PER_YEAR = 200

function sanitizeRows(raw: unknown): ProductTargetRow[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ROWS_PER_YEAR) return null
  const QS = ['', 'Q1', 'Q2', 'Q3', 'Q4']
  const unitNum = (v: unknown) => Math.min(100000, Math.max(0, Math.round(Number(v) || 0)))
  return raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>
    // Units per quarter (sales-plan layout); when present, quantity = their sum.
    const u = o.units && typeof o.units === 'object' ? (o.units as Record<string, unknown>) : null
    const units = u
      ? { q1: unitNum(u.q1), q2: unitNum(u.q2), q3: unitNum(u.q3), q4: unitNum(u.q4) }
      : undefined
    return {
      id: String(o.id ?? Math.random().toString(36).slice(2)).slice(0, 40),
      product: String(o.product ?? '').slice(0, 200),
      price: Math.max(0, Number(o.price) || 0),
      quantity: units
        ? units.q1 + units.q2 + units.q3 + units.q4
        : Math.max(0, Number(o.quantity) || 0),
      ...(units ? { units } : {}),
      probability: Math.min(100, Math.max(0, Number(o.probability) || 0)),
      description: String(o.description ?? '').slice(0, 500),
      customer: String(o.customer ?? '').slice(0, 200),
      country: String(o.country ?? '').slice(0, 100),
      quarter: (QS.includes(String(o.quarter ?? '')) ? String(o.quarter ?? '') : '') as
        | ''
        | 'Q1'
        | 'Q2'
        | 'Q3'
        | 'Q4',
    }
  })
}

function sanitizeActivities(raw: unknown): ActivityRow[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ROWS_PER_YEAR) return null
  const num = (v: unknown) => Math.max(0, Number(v) || 0)
  return raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>
    return {
      id: String(o.id ?? Math.random().toString(36).slice(2)).slice(0, 40),
      category: o.category === 'tour' ? ('tour' as const) : ('exhibition' as const),
      name: String(o.name ?? '').slice(0, 200),
      location: String(o.location ?? '').slice(0, 200),
      q1: num(o.q1),
      q2: num(o.q2),
      q3: num(o.q3),
      q4: num(o.q4),
    }
  })
}

function sanitizeQuarters(raw: unknown): QuarterlyData | null {
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))
  const manual = Array.isArray(o.manual)
    ? (o.manual.filter((k) => ['q1', 'q2', 'q3', 'q4'].includes(String(k))) as QuarterlyData['manual'])
    : []
  return { q1: num(o.q1), q2: num(o.q2), q3: num(o.q3), q4: num(o.q4), manual }
}

export async function PATCH(req: NextRequest) {
  if (!rateLimit(callerIp(req), 30))
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { user, error: authError } = await requireUser(req)
  if (authError || !user)
    return NextResponse.json({ error: authError ?? 'Unauthorized' }, { status: 401 })
  if (!['manager', 'admin', 'head_of_sales'].includes(user.role))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // The caller's display name is the ownership key for targets.
  const sb = serviceClient()
  const { data: me } = await sb.auth.admin.getUserById(user.id)
  const ownName = ((me?.user?.app_metadata?.name as string) ?? '').trim()

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object')
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })

  // Managers may only write their own slice; admin/HoS may name anyone.
  const requested = String((body as Record<string, unknown>).manager ?? '').trim()
  const managerName =
    user.role === 'manager' ? ownName : requested || ownName
  if (!managerName)
    return NextResponse.json({ error: 'No manager name on account' }, { status: 400 })
  if (user.role === 'manager' && requested && requested !== ownName)
    return NextResponse.json({ error: 'Managers can only update their own targets' }, { status: 403 })

  const years = (body as Record<string, unknown>).years
  if (typeof years !== 'object' || years === null)
    return NextResponse.json({ error: 'Missing years' }, { status: 400 })
  const yearEntries = Object.entries(years as Record<string, unknown>).filter(([y]) =>
    /^\d{4}$/.test(y),
  )
  if (yearEntries.length === 0 || yearEntries.length > 20)
    return NextResponse.json({ error: 'Invalid years' }, { status: 400 })

  const { data: settings, error: readErr } = await sb
    .from('crm_settings')
    .select(
      'product_target_rows_by_year, quarterly_targets_by_year, targets_by_year, activities_by_year',
    )
    .eq('id', 1)
    .single()
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })

  const rowsByYear = (settings?.product_target_rows_by_year ?? {}) as Record<
    string,
    Record<string, ProductTargetRow[]>
  >
  const quartersByYear = (settings?.quarterly_targets_by_year ?? {}) as Record<
    string,
    Record<string, QuarterlyData>
  >
  const targetsByYear = (settings?.targets_by_year ?? {}) as Record<
    string,
    Record<string, number>
  >
  const activitiesByYear = (settings?.activities_by_year ?? {}) as Record<
    string,
    Record<string, ActivityRow[]>
  >

  for (const [year, slice] of yearEntries) {
    const s = (slice ?? {}) as Record<string, unknown>
    if ('rows' in s) {
      const rows = sanitizeRows(s.rows)
      if (rows === null)
        return NextResponse.json({ error: `Invalid rows for ${year}` }, { status: 400 })
      rowsByYear[year] = { ...(rowsByYear[year] ?? {}), [managerName]: rows }
      // Keep the derived annual target in sync (weighted sum of the rows).
      const weighted = Math.round(
        rows.reduce((t, r) => t + r.price * r.quantity * (r.probability / 100), 0),
      )
      targetsByYear[year] = { ...(targetsByYear[year] ?? {}), [managerName]: weighted }
    }
    if ('quarters' in s) {
      const q = sanitizeQuarters(s.quarters)
      if (q === null)
        return NextResponse.json({ error: `Invalid quarters for ${year}` }, { status: 400 })
      quartersByYear[year] = { ...(quartersByYear[year] ?? {}), [managerName]: q }
    }
    if ('activities' in s) {
      const acts = sanitizeActivities(s.activities)
      if (acts === null)
        return NextResponse.json({ error: `Invalid activities for ${year}` }, { status: 400 })
      activitiesByYear[year] = { ...(activitiesByYear[year] ?? {}), [managerName]: acts }
    }
  }

  const { error: writeErr } = await sb
    .from('crm_settings')
    .update({
      product_target_rows_by_year: rowsByYear,
      quarterly_targets_by_year: quartersByYear,
      targets_by_year: targetsByYear,
      activities_by_year: activitiesByYear,
    })
    .eq('id', 1)
  if (writeErr) return NextResponse.json({ error: writeErr.message }, { status: 500 })

  return NextResponse.json({ success: true, manager: managerName })
}
