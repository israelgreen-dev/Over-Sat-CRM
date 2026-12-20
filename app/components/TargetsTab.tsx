'use client'

import { useEffect, useMemo, useState } from 'react'
import { NumericInput, SearchableSelect } from './OpportunitiesTable'
import { COUNTRIES } from '@/lib/opportunity'
import { downloadXlsx, type XlsxCell } from '@/lib/xlsx'

export type QKey = 'q1' | 'q2' | 'q3' | 'q4'
// `manual` lists the quarters the user pinned by editing them; the rest
// auto-share the remainder of the annual target.
export type QuarterlyData = { q1: number; q2: number; q3: number; q4: number; manual?: QKey[] }

export type ProductTargetRow = {
  id: string
  product: string
  price: number
  quantity: number
  probability: number
  description?: string
  /** Who the target is planned for (free text). */
  customer?: string
  /** Where — enables the by-country management rollup. */
  country?: string
  /** Which quarter the sale is planned for ('' = unassigned). When any line
   *  has a quarter, the manager's quarterly split derives from the lines. */
  quarter?: '' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
}

const fmt = (n: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(n)
const fmtShort = (n: number) => {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}K`
  return `$${n}`
}

const ALL_Q: QKey[] = ['q1', 'q2', 'q3', 'q4']
const QUARTERS: QKey[] = ALL_Q
const Q_LABELS: Record<QKey, string> = { q1: 'Q1', q2: 'Q2', q3: 'Q3', q4: 'Q4' }

const inputCls =
  'w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-center font-medium text-gray-900 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors'
const qInputCls =
  'w-full rounded-lg border border-amber-100 bg-amber-50 px-2 py-1.5 text-sm text-center font-medium text-gray-900 focus:border-amber-400 focus:bg-white focus:outline-none transition-colors'

function newRow(): ProductTargetRow {
  return {
    id: Math.random().toString(36).slice(2),
    product: '',
    price: 0,
    quantity: 1,
    probability: 100,
    description: '',
    customer: '',
    country: '',
    quarter: '',
  }
}

function computeWeighted(rows: ProductTargetRow[]) {
  return rows.reduce((s, r) => s + r.price * r.quantity * (r.probability / 100), 0)
}

export default function TargetsTab({
  managers,
  managerTargets,
  onManagerTargetsChange,
  quarterlyTargets,
  onQuarterlyTargetsChange,
  selectedYear,
  availableYears,
  onCopyTargetsToYear,
  products,
  productTargetRowsByManager,
  onProductTargetRowsByManagerChange,
  readOnly = false,
  managerTerritories = {},
  managerColors = {},
  allowCopy = true,
  overallYearlyTarget = 0,
  onOverallYearlyTargetChange,
  actualWon = 0,
}: {
  managers: string[]
  managerTargets: Record<string, number>
  onManagerTargetsChange: (v: Record<string, number>) => void
  quarterlyTargets: Record<string, QuarterlyData>
  onQuarterlyTargetsChange: (v: Record<string, QuarterlyData>) => void
  selectedYear: string
  availableYears: string[]
  onCopyTargetsToYear: (toYear: string) => void
  products: string[]
  productTargetRowsByManager: Record<string, ProductTargetRow[]>
  onProductTargetRowsByManagerChange: (v: Record<string, ProductTargetRow[]>) => void
  readOnly?: boolean
  /** Territory per manager (Users tab) — powers the by-territory rollup. */
  managerTerritories?: Record<string, string>
  /** Chart color per manager (Users tab). */
  managerColors?: Record<string, string>
  /** Copy-to-year copies ALL managers' targets — admin/HoS only. */
  allowCopy?: boolean
  /** Manual company-wide target for the year (0 = derive from managers). */
  overallYearlyTarget?: number
  /** Present only for admin/HoS — editing rights for the manual target. */
  onOverallYearlyTargetChange?: (v: number) => void
  /** Won value for the selected year (persona-scoped) — the "Actual". */
  actualWon?: number
}) {
  const [copyTo, setCopyTo] = useState('')
  const [showReport, setShowReport] = useState(false)
  // Quick filter for the per-manager cards (summaries stay company-wide).
  const [filterManager, setFilterManager] = useState('')
  const shownManagers =
    filterManager && managers.includes(filterManager) ? [filterManager] : managers

  const otherYears = availableYears.filter((y) => y !== selectedYear)

  // When product rows change for a manager, sync the annual target so other
  // components (banner, analytics, manager cards) see the updated number.
  function handleManagerRows(name: string, newRows: ProductTargetRow[]) {
    const updatedByManager = { ...productTargetRowsByManager, [name]: newRows }
    onProductTargetRowsByManagerChange(updatedByManager)
    const newTarget = Math.round(computeWeighted(newRows))
    onManagerTargetsChange({ ...managerTargets, [name]: newTarget })
  }

  function updateRow(
    name: string,
    id: string,
    field: keyof ProductTargetRow,
    value: string | number,
  ) {
    const rows = productTargetRowsByManager[name] ?? []
    handleManagerRows(
      name,
      rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)),
    )
  }

  function addRow(name: string) {
    handleManagerRows(name, [...(productTargetRowsByManager[name] ?? []), newRow()])
  }

  // One-click copy of a row (fresh id) — the fastest way to fill similar lines.
  function duplicateRow(name: string, id: string) {
    const rows = productTargetRowsByManager[name] ?? []
    const src = rows.find((r) => r.id === id)
    if (!src) return
    const copy = { ...src, id: Math.random().toString(36).slice(2) }
    const idx = rows.findIndex((r) => r.id === id)
    handleManagerRows(name, [...rows.slice(0, idx + 1), copy, ...rows.slice(idx + 1)])
  }

  function deleteRow(name: string, id: string) {
    handleManagerRows(
      name,
      (productTargetRowsByManager[name] ?? []).filter((r) => r.id !== id),
    )
  }

  const annualOf = (name: string) =>
    Math.round(computeWeighted(productTargetRowsByManager[name] ?? []))

  // The quarterly split is "pinned vs auto":
  //  • Quarters the user has edited are pinned (listed in `manual`) and keep
  //    their value.
  //  • Every other quarter auto-shares the remainder (annual − Σ pinned)
  //    evenly. With nothing pinned that's a plain ÷4 even split.
  function deriveQuarters(
    annual: number,
    vals: Record<QKey, number>,
    manual: QKey[],
  ): QuarterlyData {
    // No annual target (no product lines) → nothing to allocate; clear quarters.
    if (annual <= 0) return { q1: 0, q2: 0, q3: 0, q4: 0, manual: [] }
    const pins = ALL_Q.filter((k) => manual.includes(k))
    const unpinned = ALL_Q.filter((k) => !pins.includes(k))
    const out: Record<QKey, number> = { q1: 0, q2: 0, q3: 0, q4: 0 }
    let pinnedSum = 0
    for (const k of pins) {
      out[k] = Math.max(0, vals[k] || 0)
      pinnedSum += out[k]
    }
    if (unpinned.length > 0) {
      const remainder = Math.max(0, annual - pinnedSum)
      const base = Math.floor(remainder / unpinned.length)
      const leftover = remainder - base * unpinned.length // rounding goes on the last auto quarter
      unpinned.forEach((k, i) => {
        out[k] = base + (i === unpinned.length - 1 ? leftover : 0)
      })
    }
    return { ...out, manual: pins }
  }

  // When any of a manager's lines carries a quarter, the split derives from
  // the lines themselves (like the planning sheet): each assigned quarter sums
  // its lines' expected revenue; lines without a quarter spread evenly.
  function rowDrivenQuarters(name: string): QuarterlyData | null {
    const rows = productTargetRowsByManager[name] ?? []
    if (!rows.some((r) => r.quarter)) return null
    const out: Record<QKey, number> = { q1: 0, q2: 0, q3: 0, q4: 0 }
    let unassigned = 0
    for (const r of rows) {
      const w = r.price * r.quantity * (r.probability / 100)
      if (w <= 0) continue
      const k = (r.quarter ?? '').toLowerCase() as QKey | ''
      if (k && ALL_Q.includes(k as QKey)) out[k as QKey] += w
      else unassigned += w
    }
    const spread = unassigned / 4
    const vals = ALL_Q.map((k) => Math.round(out[k] + spread))
    // Rounding drift lands on Q4 so the quarters always sum to the annual.
    const annual = annualOf(name)
    const drift = annual - vals.reduce((s, v) => s + v, 0)
    return { q1: vals[0], q2: vals[1], q3: vals[2], q4: vals[3] + drift, manual: [] }
  }

  function effectiveQuarters(name: string): QuarterlyData {
    const fromRows = rowDrivenQuarters(name)
    if (fromRows) return fromRows
    const stored = quarterlyTargets[name]
    const manual = ((stored?.manual ?? []) as QKey[]).filter((k) => ALL_Q.includes(k))
    const vals: Record<QKey, number> = {
      q1: stored?.q1 ?? 0,
      q2: stored?.q2 ?? 0,
      q3: stored?.q3 ?? 0,
      q4: stored?.q4 ?? 0,
    }
    return deriveQuarters(annualOf(name), vals, manual)
  }

  // Editing a quarter pins it; the remaining auto quarters re-share the rest.
  function handleQuarter(name: string, q: QKey, v: number | null) {
    const prev = (quarterlyTargets[name]?.manual ?? []) as QKey[]
    const manual = prev.includes(q) ? prev : [...prev, q]
    const eff = effectiveQuarters(name)
    const vals: Record<QKey, number> = {
      q1: eff.q1,
      q2: eff.q2,
      q3: eff.q3,
      q4: eff.q4,
      [q]: Math.max(0, v ?? 0),
    }
    onQuarterlyTargetsChange({
      ...quarterlyTargets,
      [name]: deriveQuarters(annualOf(name), vals, manual),
    })
  }

  // Persist the effective split (and re-share auto quarters when the annual
  // target changes) so analytics and saved settings stay consistent even if
  // the user never manually edits a quarter.
  useEffect(() => {
    if (readOnly) return
    let changed = false
    const next: Record<string, QuarterlyData> = { ...quarterlyTargets }
    for (const name of managers) {
      if (annualOf(name) <= 0 && !quarterlyTargets[name]) continue
      const eff = effectiveQuarters(name)
      const cur = quarterlyTargets[name]
      const sameManual = JSON.stringify(cur?.manual ?? []) === JSON.stringify(eff.manual ?? [])
      if (
        !cur ||
        cur.q1 !== eff.q1 ||
        cur.q2 !== eff.q2 ||
        cur.q3 !== eff.q3 ||
        cur.q4 !== eff.q4 ||
        !sameManual
      ) {
        next[name] = eff
        changed = true
      }
    }
    if (changed) onQuarterlyTargetsChange(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [managers, quarterlyTargets, productTargetRowsByManager, readOnly])

  // Totals across all managers
  const overallTarget = managers.reduce((s, name) => {
    return s + Math.round(computeWeighted(productTargetRowsByManager[name] ?? []))
  }, 0)

  const overallQ = managers.reduce(
    (acc, name) => {
      const q = effectiveQuarters(name)
      return { q1: acc.q1 + q.q1, q2: acc.q2 + q.q2, q3: acc.q3 + q.q3, q4: acc.q4 + q.q4 }
    },
    { q1: 0, q2: 0, q3: 0, q4: 0 },
  )

  // Systems (units) across all managers: total planned, and weighted by each
  // line's probability (quantity × probability).
  const overallSystems = managers.reduce(
    (acc, name) => {
      for (const r of productTargetRowsByManager[name] ?? []) {
        const qty = r.quantity || 0
        acc.total += qty
        acc.weighted += qty * ((r.probability || 0) / 100)
      }
      return acc
    },
    { total: 0, weighted: 0 },
  )
  const fmtUnits = (n: number) =>
    new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(n)

  // ── Management rollups: weighted target by country / customer / product ──
  function aggregateBy(key: 'country' | 'customer' | 'product') {
    const map = new Map<string, { value: number; managers: Set<string> }>()
    for (const name of managers) {
      for (const r of productTargetRowsByManager[name] ?? []) {
        const w = r.price * r.quantity * (r.probability / 100)
        if (w <= 0) continue
        const label = String(r[key] ?? '').trim() || 'Unassigned'
        const e = map.get(label) ?? { value: 0, managers: new Set<string>() }
        e.value += w
        e.managers.add(name)
        map.set(label, e)
      }
    }
    return Array.from(map, ([label, e]) => ({
      label,
      value: Math.round(e.value),
      managers: Array.from(e.managers),
    })).sort((a, b) => b.value - a.value)
  }

  // By-territory rollup: a manager's whole weighted target goes to their
  // territory (from the Users tab); managers without one group as Unassigned.
  function aggregateByTerritory() {
    const map = new Map<string, { value: number; managers: Set<string> }>()
    for (const name of managers) {
      const w = computeWeighted(productTargetRowsByManager[name] ?? [])
      if (w <= 0) continue
      const label = (managerTerritories[name] ?? '').trim() || 'Unassigned'
      const e = map.get(label) ?? { value: 0, managers: new Set<string>() }
      e.value += w
      e.managers.add(name)
      map.set(label, e)
    }
    return Array.from(map, ([label, e]) => ({
      label,
      value: Math.round(e.value),
      managers: Array.from(e.managers),
    })).sort((a, b) => b.value - a.value)
  }

  // ── Excel export: company summary + every product line ────────────────────
  function exportExcel() {
    const money = (v: number) => ({ v: Math.round(v), s: 'money' as const })
    const moneyB = (v: number) => ({ v: Math.round(v), s: 'moneyBold' as const })
    const num = (v: number) => ({ v: Math.round(v * 10) / 10, s: 'number' as const })
    const numB = (v: number) => ({ v: Math.round(v * 10) / 10, s: 'numberBold' as const })
    const bold = (v: string) => ({ v, s: 'bold' as const })

    const summary: XlsxCell[][] = [
      [
        'Manager',
        'Territory',
        'Systems',
        'Weighted Systems',
        'Sales Plan ($)',
        'Weighted Target ($)',
        'Q1 ($)',
        'Q2 ($)',
        'Q3 ($)',
        'Q4 ($)',
      ],
    ]
    const tot = { units: 0, wUnits: 0, sales: 0, weighted: 0, q1: 0, q2: 0, q3: 0, q4: 0 }
    for (const name of managers) {
      const rows = productTargetRowsByManager[name] ?? []
      const units = rows.reduce((s, r) => s + (r.quantity || 0), 0)
      const wUnits = rows.reduce((s, r) => s + (r.quantity || 0) * ((r.probability || 0) / 100), 0)
      const sales = rows.reduce((s, r) => s + r.price * r.quantity, 0)
      const weighted = annualOf(name)
      const q = effectiveQuarters(name)
      tot.units += units
      tot.wUnits += wUnits
      tot.sales += sales
      tot.weighted += weighted
      for (const k of QUARTERS) tot[k] += q[k]
      summary.push([
        name,
        managerTerritories[name] ?? '',
        num(units),
        num(wUnits),
        money(sales),
        money(weighted),
        money(q.q1),
        money(q.q2),
        money(q.q3),
        money(q.q4),
      ])
    }
    summary.push([
      bold('TOTAL'),
      '',
      numB(tot.units),
      numB(tot.wUnits),
      moneyB(tot.sales),
      moneyB(tot.weighted),
      moneyB(tot.q1),
      moneyB(tot.q2),
      moneyB(tot.q3),
      moneyB(tot.q4),
    ])
    if (overallYearlyTarget > 0) {
      summary.push([])
      summary.push([bold('Overall Yearly Target (manual)'), '', '', '', '', moneyB(overallYearlyTarget)])
    }
    summary.push([bold('Actual Won'), '', '', '', '', moneyB(actualWon)])

    const lines: XlsxCell[][] = [
      [
        'Manager',
        'Territory',
        'Product',
        'Description',
        'Customer',
        'Country',
        'Quarter',
        'Unit Price ($)',
        'Quantity',
        'Probability',
        'Sales ($)',
        'Weighted ($)',
        'Weighted Systems',
      ],
    ]
    for (const name of managers) {
      for (const r of productTargetRowsByManager[name] ?? []) {
        const p = (r.probability || 0) / 100
        lines.push([
          name,
          managerTerritories[name] ?? '',
          r.product,
          r.description ?? '',
          r.customer ?? '',
          r.country ?? '',
          r.quarter ?? '',
          money(r.price),
          r.quantity,
          { v: p, s: 'percent' },
          money(r.price * r.quantity),
          money(r.price * r.quantity * p),
          num((r.quantity || 0) * p),
        ])
      }
    }

    downloadXlsx(`targets-${selectedYear}.xlsx`, [
      {
        name: `Summary ${selectedYear}`,
        rows: summary,
        widths: [28, 18, 10, 17, 16, 19, 13, 13, 13, 13],
      },
      {
        name: 'Product Lines',
        rows: lines,
        widths: [20, 16, 22, 30, 22, 16, 9, 14, 10, 12, 14, 14, 17],
      },
    ])
  }

  return (
    <div className="space-y-6">
      {/* ── Page header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-gray-900">Targets — {selectedYear}</h2>
          <p className="mt-0.5 text-sm text-gray-400">
            Overall Target:{' '}
            <span className="font-semibold text-gray-700">{fmt(overallTarget)}</span>
            &nbsp;·&nbsp; Each manager&apos;s target is derived from their product forecast.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={exportExcel}
          title="Download the targets summary and all product lines as an Excel file"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100"
        >
          Export to Excel
        </button>
        {otherYears.length > 0 && !readOnly && allowCopy && (
          <div className="flex items-center gap-2">
            <select
              className="rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2 text-sm text-gray-700 focus:outline-none"
              value={copyTo}
              onChange={(e) => setCopyTo(e.target.value)}
            >
              <option value="">Copy to year…</option>
              {otherYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              disabled={!copyTo}
              onClick={() => {
                if (copyTo) {
                  onCopyTargetsToYear(copyTo)
                  setCopyTo('')
                }
              }}
              className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-400 disabled:opacity-40 transition-colors"
            >
              Copy
            </button>
          </div>
        )}
        {readOnly && (
          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-400">
            View only
          </span>
        )}
        </div>
      </div>

      {/* ── Plan vs Actual ────────────────────────────────────────────────────── */}
      {(() => {
        // The company Plan: manual yearly target when set, else the sum of
        // the managers shown (a manager's own view compares against their own
        // plan; admin/HoS compare against the company's).
        const planTarget = overallYearlyTarget > 0 ? overallYearlyTarget : overallTarget
        const pct = planTarget > 0 ? Math.round((actualWon / planTarget) * 100) : 0
        const exceeded = planTarget > 0 && actualWon >= planTarget
        return (
          <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              <h3 className="text-sm font-bold text-gray-900">Plan vs Actual — {selectedYear}</h3>
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Overall Yearly Target
                </p>
                {onOverallYearlyTargetChange ? (
                  <>
                    <NumericInput
                      className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-lg font-bold text-gray-900 focus:border-emerald-400 focus:outline-none"
                      value={overallYearlyTarget}
                      onChange={(v) => onOverallYearlyTargetChange(Math.max(0, v ?? 0))}
                    />
                    <p className="mt-1 text-[11px] text-gray-400">
                      {overallYearlyTarget > 0
                        ? 'Manual company target'
                        : "0 — using managers' plans total"}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-xl font-bold text-gray-900">{fmt(planTarget)}</p>
                )}
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  {onOverallYearlyTargetChange ? "Managers' Plans Total" : 'Your Plan'}
                </p>
                <p className="mt-1 text-xl font-bold text-gray-900">{fmt(overallTarget)}</p>
                {onOverallYearlyTargetChange && overallYearlyTarget > 0 && (
                  <p
                    className={`mt-1 text-[11px] font-semibold ${overallTarget >= overallYearlyTarget ? 'text-emerald-600' : 'text-amber-600'}`}
                  >
                    {overallTarget >= overallYearlyTarget
                      ? `covers the target (+${fmtShort(overallTarget - overallYearlyTarget)})`
                      : `${fmtShort(overallYearlyTarget - overallTarget)} unplanned`}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Actual Won
                </p>
                <p className="mt-1 text-xl font-bold text-emerald-600">{fmt(actualWon)}</p>
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Achievement
                </p>
                <p
                  className={`mt-1 text-xl font-bold ${exceeded ? 'text-emerald-600' : 'text-gray-900'}`}
                >
                  {planTarget > 0 ? `${pct}%` : '—'}
                </p>
              </div>
            </div>
            {planTarget > 0 && (
              <div className="mt-4 space-y-3">
                {/* Planned coverage — managers' plans measured against the
                    manual company target (only meaningful when one is set). */}
                {onOverallYearlyTargetChange && overallYearlyTarget > 0 && (
                  <div>
                    <div className="mb-1 flex items-baseline justify-between">
                      <span className="text-xs font-semibold text-gray-600">
                        Planned — managers&apos; plans vs target
                      </span>
                      <span
                        className={`text-xs font-bold tabular-nums ${overallTarget >= overallYearlyTarget ? 'text-blue-600' : 'text-amber-600'}`}
                      >
                        {Math.round((overallTarget / overallYearlyTarget) * 100)}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${overallTarget >= overallYearlyTarget ? 'bg-blue-500' : 'bg-gradient-to-r from-amber-500 to-amber-400'}`}
                        style={{
                          width: `${Math.min(100, (overallTarget / overallYearlyTarget) * 100)}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-gray-400">
                      {overallTarget >= overallYearlyTarget
                        ? `Plans cover the target (+${fmtShort(overallTarget - overallYearlyTarget)}) ✓`
                        : `${fmtShort(overallYearlyTarget - overallTarget)} of the target has no plan behind it yet`}
                    </p>
                  </div>
                )}
                {/* Actual achievement — won value vs the plan */}
                <div>
                  <div className="mb-1 flex items-baseline justify-between">
                    <span className="text-xs font-semibold text-gray-600">
                      Actual — won vs target
                    </span>
                    <span
                      className={`text-xs font-bold tabular-nums ${exceeded ? 'text-emerald-600' : 'text-gray-700'}`}
                    >
                      {pct}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${exceeded ? 'bg-emerald-500' : 'bg-gradient-to-r from-emerald-600 to-emerald-400'}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-gray-400">
                    {exceeded
                      ? `Target exceeded by ${fmtShort(actualWon - planTarget)} ✓`
                      : `${fmtShort(planTarget - actualWon)} left to close`}
                  </p>
                </div>
              </div>
            )}
          </div>
        )
      })()}

      {/* ── Company totals ────────────────────────────────────────────────────── */}
      {managers.length > 1 && (
        <div className="rounded-2xl border border-gray-200 bg-slate-50 shadow-sm overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[120px]">
                  Company Total — {selectedYear}
                </th>
                <th className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Annual
                </th>
                <th className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Systems
                </th>
                <th
                  className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-gray-500"
                  title="Σ quantity × probability"
                >
                  Weighted Systems
                </th>
                {QUARTERS.map((q) => (
                  <th
                    key={q}
                    className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-amber-500"
                  >
                    {Q_LABELS[q]} Target
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="font-bold">
                <td className="px-5 py-3 text-xs uppercase tracking-wider text-gray-500">
                  All Managers
                </td>
                <td className="px-3 py-3 text-center text-gray-900">
                  {fmtShort(overallTarget)}
                </td>
                <td className="px-3 py-3 text-center text-gray-900 tabular-nums">
                  {fmtUnits(overallSystems.total)}
                </td>
                <td className="px-3 py-3 text-center text-gray-900 tabular-nums">
                  {fmtUnits(overallSystems.weighted)}
                </td>
                {QUARTERS.map((q) => (
                  <td key={q} className="px-3 py-3 text-center text-amber-600">
                    {fmtShort(overallQ[q])}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* ── Management summary — targets by country / customer / product ─────── */}
      {overallTarget > 0 && (
        <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <div className="mb-1 flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            <h3 className="text-sm font-bold text-gray-900">
              Management Summary — {selectedYear}
            </h3>
          </div>
          <p className="mb-5 text-xs text-gray-400">
            Weighted target rollups across all managers. &quot;Unassigned&quot; rows are missing a
            country or customer — fill them in above for a complete picture.
          </p>
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
            {(
              [
              {
                title: 'By Manager',
                // One bar per manager: their weighted annual target, with the
                // territory as the sub-line.
                rows: managers
                  .map((n) => ({
                    label: n,
                    value: annualOf(n),
                    managers: [(managerTerritories[n] ?? '').trim() || '—'],
                    color: managerColors[n] ?? '#94a3b8',
                  }))
                  .filter((r) => r.value > 0)
                  .sort((a, b) => b.value - a.value),
              },
              { title: 'By Customer', rows: aggregateBy('customer') },
              { title: 'By Product', rows: aggregateBy('product') },
              ] as {
                title: string
                rows: { label: string; value: number; managers: string[]; color?: string }[]
              }[]
            ).map(({ title, rows }) => {
              const max = Math.max(...rows.map((r) => r.value), 1)
              return (
                <div key={title}>
                  <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-gray-400">
                    {title}
                  </p>
                  {rows.length === 0 ? (
                    <p className="text-xs text-gray-300">No target lines yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {rows.map((r) => (
                        <div key={r.label}>
                          <div className="mb-0.5 flex items-baseline justify-between gap-2">
                            <span
                              className={`truncate text-xs font-semibold ${r.label === 'Unassigned' ? 'text-amber-600' : 'text-gray-700'}`}
                              title={`${r.label} — ${r.managers.join(', ')}`}
                            >
                              {r.label === 'Unassigned' ? '⚠ Unassigned' : r.label}
                            </span>
                            <span className="shrink-0 text-xs tabular-nums text-gray-500">
                              <span className="font-bold text-gray-900">
                                {fmtShort(r.value)}
                              </span>
                              <span className="ml-1 text-gray-400">
                                {Math.round((r.value / overallTarget) * 100)}%
                              </span>
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                            <div
                              className={`h-full rounded-full transition-all ${r.color ? '' : r.label === 'Unassigned' ? 'bg-amber-300' : 'bg-amber-500'}`}
                              style={{
                                width: `${(r.value / max) * 100}%`,
                                ...(r.color ? { backgroundColor: r.color } : {}),
                              }}
                            />
                          </div>
                          <p className="mt-0.5 truncate text-[10px] text-gray-400">
                            {r.managers.join(' · ')}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Report generator ─────────────────────────────────────────────────── */}
      {overallTarget > 0 && (
        <div className="flex justify-center">
          <button
            onClick={() => setShowReport(true)}
            className="flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-amber-400"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 17v-2a2 2 0 012-2h2a2 2 0 012 2v2m-8 4h10a2 2 0 002-2V7.414a1 1 0 00-.293-.707l-3.414-3.414A1 1 0 0014.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
              />
            </svg>
            Generate Management Report
          </button>
        </div>
      )}

      {showReport && (
        <TargetsReport
          year={selectedYear}
          managers={managers}
          rowsByManager={productTargetRowsByManager}
          territories={managerTerritories}
          managerColors={managerColors}
          quartersByManager={Object.fromEntries(
            managers.map((n) => [n, effectiveQuarters(n)]),
          )}
          onClose={() => setShowReport(false)}
        />
      )}

      {/* ── Manager quick filter (scopes the cards below) ─────────────────────── */}
      {managers.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Quick filter:
          </span>
          <button
            onClick={() => setFilterManager('')}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              filterManager === ''
                ? 'bg-gray-800 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            All
          </button>
          {managers.map((name) => {
            const color = managerColors[name] ?? '#94a3b8'
            const active = filterManager === name
            return (
              <button
                key={name}
                onClick={() => setFilterManager(active ? '' : name)}
                style={{
                  backgroundColor: active ? color : `${color}22`,
                  color: active ? '#fff' : color,
                  borderColor: color,
                }}
                className="rounded-full border px-3 py-1 text-xs font-semibold transition-all hover:opacity-90"
              >
                {name}
              </button>
            )
          })}
        </div>
      )}

      {/* ── Per-manager cards ─────────────────────────────────────────────────── */}
      {managers.length === 0 && (
        <div className="rounded-2xl border border-gray-100 bg-white px-5 py-12 text-center text-sm text-gray-400 shadow-sm">
          Add managers in Settings to set targets.
        </div>
      )}

      {shownManagers.map((name) => {
        const rows = productTargetRowsByManager[name] ?? []
        const annualTarget = Math.round(computeWeighted(rows))
        const totalPrice = rows.reduce((s, r) => s + r.price * r.quantity, 0)
        const qt = effectiveQuarters(name)
        const qSum = QUARTERS.reduce((s, q) => s + qt[q], 0)
        // Lines with quarters drive the split; manual editing is then off.
        const rowDriven = rowDrivenQuarters(name) !== null

        return (
          <div
            key={name}
            className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden"
          >
            {/* Manager header */}
            <div className="flex items-center gap-4 border-b border-gray-100 bg-slate-50 px-5 py-3">
              <span className="flex items-center gap-2 font-bold text-gray-900">
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: managerColors[name] ?? '#94a3b8' }}
                />
                {name}
              </span>
              <span className="text-sm text-gray-400">
                Annual Target:{' '}
                <span className="font-semibold text-gray-700">{fmt(annualTarget)}</span>
              </span>
            </div>

            {/* Product forecast table */}
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-50 bg-white">
                    <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[150px]">
                      Country
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[160px]">
                      Customer
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[150px]">
                      Product
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-amber-500 min-w-[85px]">
                      Quarter
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[140px]">
                      Description
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-gray-500 min-w-[120px]">
                      Unit Price ($)
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-gray-500 min-w-[72px]">
                      Qty
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-blue-500 min-w-[110px]">
                      Total Price ($)
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-purple-500 min-w-[110px]">
                      Probability
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wider text-emerald-600 min-w-[120px]">
                      Weighted Price ($)
                    </th>
                    <th className="w-9" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.map((row, idx) => {
                    const tp = row.price * row.quantity
                    const wp = tp * (row.probability / 100)
                    return (
                      <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}>
                        <td className="px-4 py-2">
                          {readOnly ? (
                            <span className="text-sm text-gray-700">{row.country || '—'}</span>
                          ) : (
                            <SearchableSelect
                              value={row.country ?? ''}
                              onChange={(v) => updateRow(name, row.id, 'country', v)}
                              options={COUNTRIES}
                              placeholder="Country…"
                              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-gray-900 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {readOnly ? (
                            <span className="text-sm text-gray-700">{row.customer || '—'}</span>
                          ) : (
                            <input
                              type="text"
                              value={row.customer ?? ''}
                              onChange={(e) =>
                                updateRow(name, row.id, 'customer', e.target.value)
                              }
                              placeholder="Customer…"
                              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {readOnly ? (
                            <span className="text-sm text-gray-700">{row.product || '—'}</span>
                          ) : (
                            <select
                              value={row.product}
                              onChange={(e) =>
                                updateRow(name, row.id, 'product', e.target.value)
                              }
                              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-gray-900 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors"
                            >
                              <option value="">Select product…</option>
                              {products.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {readOnly ? (
                            <span className="block text-center text-sm font-semibold text-amber-700">
                              {row.quarter || '—'}
                            </span>
                          ) : (
                            <select
                              value={row.quarter ?? ''}
                              onChange={(e) =>
                                updateRow(name, row.id, 'quarter', e.target.value)
                              }
                              className="w-full rounded-lg border border-amber-100 bg-amber-50 px-2 py-1.5 text-center text-sm font-medium text-gray-900 focus:border-amber-400 focus:bg-white focus:outline-none transition-colors"
                            >
                              <option value="">—</option>
                              {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => (
                                <option key={q} value={q}>
                                  {q}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {readOnly ? (
                            <span className="text-sm text-gray-600">
                              {row.description || '—'}
                            </span>
                          ) : (
                            <input
                              type="text"
                              value={row.description ?? ''}
                              onChange={(e) =>
                                updateRow(name, row.id, 'description', e.target.value)
                              }
                              placeholder="Add a note…"
                              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {readOnly ? (
                            <span className="block text-center text-sm font-medium text-gray-700">
                              {fmtShort(row.price)}
                            </span>
                          ) : (
                            <NumericInput
                              className={inputCls}
                              value={row.price}
                              onChange={(v) => updateRow(name, row.id, 'price', v ?? 0)}
                            />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {readOnly ? (
                            <span className="block text-center text-sm font-medium text-gray-700">
                              {row.quantity}
                            </span>
                          ) : (
                            <NumericInput
                              className={inputCls}
                              value={row.quantity}
                              onChange={(v) =>
                                updateRow(name, row.id, 'quantity', Math.max(1, v ?? 1))
                              }
                            />
                          )}
                        </td>
                        <td className="px-3 py-2 text-center font-semibold text-blue-600">
                          {fmtShort(tp)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1">
                            {readOnly ? (
                              <span className="block w-full text-center text-sm font-medium text-gray-700">
                                {row.probability}%
                              </span>
                            ) : (
                              <>
                                <NumericInput
                                  className={inputCls}
                                  value={row.probability}
                                  onChange={(v) =>
                                    updateRow(
                                      name,
                                      row.id,
                                      'probability',
                                      Math.min(100, Math.max(0, v ?? 0)),
                                    )
                                  }
                                />
                                <span className="text-xs text-gray-400 shrink-0">%</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center font-bold text-emerald-600">
                          {fmtShort(wp)}
                        </td>
                        <td className="px-2 py-2 text-center whitespace-nowrap">
                          {!readOnly && (
                            <>
                            <button
                              onClick={() => duplicateRow(name, row.id)}
                              title="Duplicate row — fastest way to add a similar line"
                              className="rounded-lg p-1 text-gray-300 hover:bg-blue-50 hover:text-blue-500 transition-colors"
                            >
                              <svg
                                className="h-3.5 w-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                                />
                              </svg>
                            </button>
                            <button
                              onClick={() => deleteRow(name, row.id)}
                              title="Delete row"
                              className="rounded-lg p-1 text-gray-300 hover:bg-red-50 hover:text-red-500 transition-colors"
                            >
                              <svg
                                className="h-3.5 w-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                />
                              </svg>
                            </button>
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}

                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={11} className="px-4 py-5 text-center text-xs text-gray-400">
                        No lines yet — click &quot;+ Add Line&quot; below.
                      </td>
                    </tr>
                  )}

                  {rows.length > 0 && (
                    <tr className="border-t-2 border-gray-100 bg-slate-50 font-bold">
                      <td
                        className="px-4 py-2.5 text-xs uppercase tracking-wider text-gray-400"
                        colSpan={7}
                      >
                        Total
                      </td>
                      <td className="px-3 py-2.5 text-center text-blue-600">
                        {fmt(totalPrice)}
                      </td>
                      <td />
                      <td className="px-3 py-2.5 text-center text-emerald-700">
                        {fmt(annualTarget)}
                      </td>
                      <td />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Add product row */}
            {!readOnly && (
              <div className="border-t border-gray-50 px-4 py-2">
                <button
                  onClick={() => addRow(name)}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-orange-500 hover:bg-orange-50 transition-colors"
                >
                  + Add Line
                </button>
              </div>
            )}

            {/* Quarterly split */}
            <div className="border-t border-gray-100 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-50 bg-amber-50/40">
                    <th className="px-3 py-2 min-w-[140px]" />
                    {QUARTERS.map((q) => (
                      <th
                        key={q}
                        className="px-3 py-2 text-center text-xs font-semibold uppercase tracking-wider text-amber-500 min-w-[110px]"
                      >
                        {Q_LABELS[q]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-white">
                    {/* Reset-to-even-split button aligned right in its cell */}
                    <td className="px-3 py-2 text-right">
                      {rowDriven && (
                        <span
                          className="text-[10px] font-semibold uppercase tracking-wider text-amber-500"
                          title="Quarters are summed from the product lines' Quarter column"
                        >
                          From lines
                        </span>
                      )}
                      {!readOnly && !rowDriven && (
                        <button
                          onClick={() => {
                            onQuarterlyTargetsChange({
                              ...quarterlyTargets,
                              [name]: deriveQuarters(
                                annualTarget,
                                { q1: 0, q2: 0, q3: 0, q4: 0 },
                                [],
                              ),
                            })
                          }}
                          disabled={annualTarget === 0}
                          title={`Reset all quarters to an even ÷4 split of ${fmt(annualTarget)}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white shadow-sm hover:bg-amber-400 active:bg-amber-600 disabled:opacity-40 transition-colors whitespace-nowrap"
                        >
                          <svg
                            className="h-3 w-3"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2.5}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M3 7h18M3 12h18M3 17h18"
                            />
                          </svg>
                          Reset ÷ 4
                        </button>
                      )}
                    </td>
                    {QUARTERS.map((q) => {
                      const isManual = (qt.manual ?? []).includes(q)
                      return (
                        <td key={q} className="px-3 py-2 w-28 align-top">
                          {readOnly || rowDriven ? (
                            <span
                              className="block text-center text-sm font-semibold text-amber-700"
                              title={rowDriven ? 'Derived from the lines above' : undefined}
                            >
                              {fmtShort(qt[q])}
                            </span>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <NumericInput
                                className={qInputCls}
                                value={qt[q]}
                                onChange={(v) => handleQuarter(name, q, v)}
                              />
                              <span
                                className={`text-center text-[10px] font-medium ${isManual ? 'text-amber-600' : 'text-amber-300'}`}
                                title={
                                  isManual
                                    ? 'Manually set — pinned'
                                    : 'Auto — shares the remainder evenly'
                                }
                              >
                                {isManual ? 'manual' : 'auto'}
                              </span>
                            </div>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                  {annualTarget > 0 &&
                    (() => {
                      const isMatch = qSum === annualTarget
                      const pct = Math.min(
                        100,
                        annualTarget > 0 ? (qSum / annualTarget) * 100 : 0,
                      )
                      const isOver = qSum > annualTarget
                      return (
                        <tr className="bg-white">
                          {/* Empty cell under the button */}
                          <td className="px-3 pb-3" />
                          {/* Indicator spans only the 4 quarter columns */}
                          <td colSpan={4} className="px-3 pb-3 pt-1">
                            <div className="mb-1.5 h-2 w-full overflow-hidden rounded-full bg-gray-100">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${isMatch ? 'bg-emerald-400' : isOver ? 'bg-red-400' : 'bg-amber-400'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              {isMatch ? (
                                <svg
                                  className="h-3.5 w-3.5 shrink-0 text-emerald-500"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2.5}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M5 13l4 4L19 7"
                                  />
                                </svg>
                              ) : (
                                <svg
                                  className="h-3.5 w-3.5 shrink-0 text-amber-500"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                                  />
                                </svg>
                              )}
                              <span
                                className={`text-xs font-semibold ${isMatch ? 'text-emerald-700' : isOver ? 'text-red-700' : 'text-amber-700'}`}
                              >
                                {isMatch
                                  ? `${fmtShort(qSum)} allocated — all set`
                                  : isOver
                                    ? `${fmtShort(qSum)} allocated — ${fmtShort(qSum - annualTarget)} over target`
                                    : `${fmtShort(qSum)} of ${fmtShort(annualTarget)} — ${fmtShort(annualTarget - qSum)} unallocated`}
                              </span>
                              <span
                                className={`ml-auto text-xs font-bold ${isMatch ? 'text-emerald-600' : isOver ? 'text-red-600' : 'text-amber-600'}`}
                              >
                                {Math.round(pct)}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      )
                    })()}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}

      {/* Legend */}
      {managers.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-gray-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-300" /> Total Price — unit price ×
            qty
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Weighted Price — total
            × probability %
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-300" /> Quarters — auto ÷4 by
            default; edit one to pin it and the rest auto-share the remainder
          </span>
        </div>
      )}
    </div>
  )
}

// ── Management report ─────────────────────────────────────────────────────────
// Printable "Annual Sales Plan" modeled on the company's planning sheet:
// one row per manager (territory, Q1–Q4, per-product sales, units, plan,
// expected revenue) with a company TOTAL, followed by rollups by territory,
// country, customer and product. The toolbar prints or closes; print CSS in
// globals.css isolates the sheet.
function TargetsReport({
  year,
  managers,
  rowsByManager,
  territories,
  managerColors = {},
  quartersByManager,
  onClose,
}: {
  year: string
  managers: string[]
  rowsByManager: Record<string, ProductTargetRow[]>
  territories: Record<string, string>
  managerColors?: Record<string, string>
  quartersByManager: Record<string, QuarterlyData>
  onClose: () => void
}) {
  useEffect(() => {
    document.body.classList.add('targets-report-open')
    return () => document.body.classList.remove('targets-report-open')
  }, [])

  const mgrStats = managers
    .map((name) => {
      const rows = rowsByManager[name] ?? []
      const sales = rows.reduce((s, r) => s + r.price * r.quantity, 0)
      const expected = rows.reduce((s, r) => s + r.price * r.quantity * (r.probability / 100), 0)
      const units = rows.reduce((s, r) => s + (r.quantity || 0), 0)
      const perProduct: Record<string, number> = {}
      for (const r of rows) {
        const sale = r.price * r.quantity
        if (sale <= 0) continue
        const p = r.product || 'Unspecified'
        perProduct[p] = (perProduct[p] ?? 0) + sale
      }
      return {
        name,
        territory: (territories[name] ?? '').trim() || '—',
        q: quartersByManager[name] ?? { q1: 0, q2: 0, q3: 0, q4: 0 },
        sales,
        expected: Math.round(expected),
        units,
        perProduct,
      }
    })
    .filter((m) => m.sales > 0)
    .sort((a, b) => b.expected - a.expected)

  const productCols = Array.from(
    new Set(mgrStats.flatMap((m) => Object.keys(m.perProduct))),
  ).sort()

  const total = {
    sales: mgrStats.reduce((s, m) => s + m.sales, 0),
    expected: mgrStats.reduce((s, m) => s + m.expected, 0),
    units: mgrStats.reduce((s, m) => s + m.units, 0),
    q: (['q1', 'q2', 'q3', 'q4'] as QKey[]).map((k) =>
      mgrStats.reduce((s, m) => s + (m.q[k] ?? 0), 0),
    ),
    perProduct: Object.fromEntries(
      productCols.map((p) => [p, mgrStats.reduce((s, m) => s + (m.perProduct[p] ?? 0), 0)]),
    ) as Record<string, number>,
  }

  // Rollups with units / sales / expected per label.
  function rollup(pick: (r: ProductTargetRow, manager: string) => string) {
    const map = new Map<string, { units: number; sales: number; expected: number }>()
    for (const name of managers) {
      for (const r of rowsByManager[name] ?? []) {
        const sales = r.price * r.quantity
        if (sales <= 0) continue
        const label = pick(r, name).trim() || 'Unassigned'
        const e = map.get(label) ?? { units: 0, sales: 0, expected: 0 }
        e.units += r.quantity || 0
        e.sales += sales
        e.expected += sales * (r.probability / 100)
        map.set(label, e)
      }
    }
    return Array.from(map, ([label, e]) => ({ label, ...e, expected: Math.round(e.expected) }))
      .sort((a, b) => b.expected - a.expected)
  }

  const sections: { title: string; rows: ReturnType<typeof rollup> }[] = [
    { title: 'By Territory', rows: rollup((_, m) => territories[m] ?? '') },
    { title: 'By Country', rows: rollup((r) => r.country ?? '') },
    { title: 'By Customer', rows: rollup((r) => r.customer ?? '') },
    { title: 'By Product', rows: rollup((r) => r.product ?? '') },
  ]

  const generated = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })

  const th = 'px-3 py-2 text-xs font-semibold text-white whitespace-nowrap'
  const td = 'px-3 py-2 text-sm text-gray-800 whitespace-nowrap tabular-nums'

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-gray-200/95">
      {/* Toolbar — never printed */}
      <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-6 py-3 shadow-sm">
        <p className="text-sm font-bold text-gray-900">Management Report — preview</p>
        <div className="flex items-center gap-2">
          <button
            onClick={() => window.print()}
            className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 transition-colors"
          >
            🖨 Print / Save as PDF
          </button>
          <button
            onClick={onClose}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors"
          >
            Close
          </button>
        </div>
      </div>

      {/* The sheet */}
      <div className="print-report mx-auto my-6 max-w-6xl bg-white p-10 shadow-xl">
        {/* Letterhead */}
        <div className="mb-6 flex items-center justify-between border-b-2 border-gray-200 pb-5">
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/OS-Logo.png" alt="Over-Sat" style={{ height: 44, width: 'auto' }} />
            <div className="border-l border-gray-300 pl-4">
              <h1 className="text-xl font-bold text-gray-900">Annual Sales Plan — {year}</h1>
              <p className="text-xs text-gray-500">All Sales Managers · Amounts in US$</p>
            </div>
          </div>
          <div className="text-right text-xs text-gray-400">
            <p>Generated {generated}</p>
            <p>Over-Sat CRM</p>
          </div>
        </div>

        {/* Headline numbers */}
        <div className="mb-6 grid grid-cols-4 gap-3">
          {[
            ['Annual Sales Plan', fmt(total.sales), 'text-blue-700'],
            ['Expected Revenue', fmt(total.expected), 'text-emerald-700'],
            ['Total Units', String(total.units), 'text-gray-900'],
            [
              'Avg. Probability',
              total.sales > 0 ? `${Math.round((total.expected / total.sales) * 100)}%` : '—',
              'text-purple-700',
            ],
          ].map(([label, value, cls]) => (
            <div key={label} className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                {label}
              </p>
              <p className={`mt-0.5 text-lg font-bold ${cls}`}>{value}</p>
            </div>
          ))}
        </div>

        {/* Main table — one row per manager */}
        <div className="mb-8 overflow-x-auto">
          <table className="min-w-full border-collapse">
            <thead>
              <tr className="bg-slate-800">
                <th className={`${th} rounded-l-md text-left`}>Sales Manager</th>
                <th className={`${th} text-left`}>Territory</th>
                {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => (
                  <th key={q} className={`${th} text-right`}>
                    {q} ($)
                  </th>
                ))}
                {productCols.map((p) => (
                  <th key={p} className={`${th} text-right`}>
                    {p} ($)
                  </th>
                ))}
                <th className={`${th} text-right`}>Units</th>
                <th className={`${th} text-right`}>Sales Plan ($)</th>
                <th className={`${th} rounded-r-md text-right`}>Expected ($)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {mgrStats.map((m) => (
                <tr key={m.name}>
                  <td className={`${td} font-semibold`}>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: managerColors[m.name] ?? '#94a3b8' }}
                      />
                      {m.name}
                    </span>
                  </td>
                  <td className={td}>{m.territory}</td>
                  {(['q1', 'q2', 'q3', 'q4'] as QKey[]).map((k) => (
                    <td key={k} className={`${td} text-right`}>
                      {(m.q[k] ?? 0).toLocaleString('en-US')}
                    </td>
                  ))}
                  {productCols.map((p) => (
                    <td key={p} className={`${td} text-right`}>
                      {(m.perProduct[p] ?? 0).toLocaleString('en-US')}
                    </td>
                  ))}
                  <td className={`${td} text-right`}>{m.units}</td>
                  <td className={`${td} text-right font-semibold text-blue-700`}>
                    {m.sales.toLocaleString('en-US')}
                  </td>
                  <td className={`${td} text-right font-bold text-emerald-700`}>
                    {m.expected.toLocaleString('en-US')}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 border-gray-300 bg-slate-50 font-bold">
                <td className={`${td} uppercase`} colSpan={2}>
                  Total Company
                </td>
                {total.q.map((v, i) => (
                  <td key={i} className={`${td} text-right`}>
                    {v.toLocaleString('en-US')}
                  </td>
                ))}
                {productCols.map((p) => (
                  <td key={p} className={`${td} text-right`}>
                    {total.perProduct[p].toLocaleString('en-US')}
                  </td>
                ))}
                <td className={`${td} text-right`}>{total.units}</td>
                <td className={`${td} text-right text-blue-700`}>
                  {total.sales.toLocaleString('en-US')}
                </td>
                <td className={`${td} text-right text-emerald-700`}>
                  {total.expected.toLocaleString('en-US')}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Rollup sections */}
        <div className="grid grid-cols-2 gap-x-10 gap-y-8">
          {sections.map(({ title, rows }) => (
            <div key={title}>
              <h3 className="mb-2 border-b-2 border-amber-400 pb-1 text-sm font-bold text-gray-900">
                {title}
              </h3>
              {rows.length === 0 ? (
                <p className="text-xs text-gray-400">No data.</p>
              ) : (
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 text-left">
                      <th className="py-1.5 pr-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        {title.replace('By ', '')}
                      </th>
                      <th className="py-1.5 pr-3 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Units
                      </th>
                      <th className="py-1.5 pr-3 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Sales ($)
                      </th>
                      <th className="py-1.5 pr-3 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Expected ($)
                      </th>
                      <th className="py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Share
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <td
                          className={`py-1.5 pr-3 text-sm ${r.label === 'Unassigned' ? 'font-semibold text-amber-600' : 'text-gray-800'}`}
                        >
                          {r.label}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-sm tabular-nums text-gray-600">
                          {r.units}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-sm tabular-nums text-gray-800">
                          {r.sales.toLocaleString('en-US')}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-sm font-semibold tabular-nums text-emerald-700">
                          {r.expected.toLocaleString('en-US')}
                        </td>
                        <td className="py-1.5 text-right text-sm tabular-nums text-gray-500">
                          {total.expected > 0
                            ? Math.round((r.expected / total.expected) * 100)
                            : 0}
                          %
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>

        {/* Detailed plan — every line, per manager */}
        <div className="mt-10">
          <h2 className="mb-4 border-b-2 border-slate-800 pb-1 text-base font-bold text-gray-900">
            Detailed Plan — All Lines
          </h2>
          {mgrStats.map((m) => {
            const rows = (rowsByManager[m.name] ?? []).filter(
              (r) => r.price * r.quantity > 0,
            )
            return (
              <div key={m.name} className="mb-6">
                <p className="mb-1.5 flex items-center gap-2 text-sm font-bold text-gray-900">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: managerColors[m.name] ?? '#94a3b8' }}
                  />
                  {m.name}
                  <span className="font-normal text-gray-400">· {m.territory}</span>
                </p>
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50 text-left">
                      {[
                        'Country',
                        'Customer',
                        'Product',
                        'Quarter',
                        'Note',
                        'Units',
                        'Unit Price ($)',
                        'Total ($)',
                        'Prob.',
                        'Expected ($)',
                      ].map((h, i) => (
                        <th
                          key={h}
                          className={`px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 ${i >= 5 ? 'text-right' : ''}`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {rows.map((r) => {
                      const sale = r.price * r.quantity
                      const exp = Math.round(sale * (r.probability / 100))
                      return (
                        <tr key={r.id}>
                          <td className="px-2 py-1.5 text-sm text-gray-700">
                            {r.country || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-sm text-gray-700">
                            {r.customer || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-sm font-medium text-gray-800">
                            {r.product || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-sm text-amber-700">
                            {r.quarter || '—'}
                          </td>
                          <td className="max-w-[180px] truncate px-2 py-1.5 text-xs text-gray-500">
                            {r.description || ''}
                          </td>
                          <td className="px-2 py-1.5 text-right text-sm tabular-nums text-gray-700">
                            {r.quantity}
                          </td>
                          <td className="px-2 py-1.5 text-right text-sm tabular-nums text-gray-700">
                            {r.price.toLocaleString('en-US')}
                          </td>
                          <td className="px-2 py-1.5 text-right text-sm font-semibold tabular-nums text-blue-700">
                            {sale.toLocaleString('en-US')}
                          </td>
                          <td className="px-2 py-1.5 text-right text-sm tabular-nums text-purple-700">
                            {r.probability}%
                          </td>
                          <td className="px-2 py-1.5 text-right text-sm font-bold tabular-nums text-emerald-700">
                            {exp.toLocaleString('en-US')}
                          </td>
                        </tr>
                      )
                    })}
                    <tr className="border-t border-gray-200 bg-gray-50 font-bold">
                      <td className="px-2 py-1.5 text-[11px] uppercase tracking-wider text-gray-500" colSpan={5}>
                        Subtotal
                      </td>
                      <td className="px-2 py-1.5 text-right text-sm tabular-nums">{m.units}</td>
                      <td />
                      <td className="px-2 py-1.5 text-right text-sm tabular-nums text-blue-700">
                        {m.sales.toLocaleString('en-US')}
                      </td>
                      <td />
                      <td className="px-2 py-1.5 text-right text-sm tabular-nums text-emerald-700">
                        {m.expected.toLocaleString('en-US')}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="mt-8 border-t border-gray-200 pt-4 text-center text-[11px] text-gray-400">
          <p>
            Sales Plan = units × unit price · Expected Revenue = sales × probability · Quarters
            show expected revenue
          </p>
          <p className="mt-0.5 font-semibold">Over-Sat Proprietary &amp; Confidential</p>
        </div>
      </div>
    </div>
  )
}
