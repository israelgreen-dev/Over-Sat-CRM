'use client'

import { useState } from 'react'
import { NumericInput } from './OpportunitiesTable'
import { downloadXlsx, type XlsxCell } from '@/lib/xlsx'

/**
 * ActivitiesTab — the sales team's planned activities & expenses budget,
 * modeled on the annual activities planning sheet: per person, one row per
 * activity in two categories (A. Exhibitions & Congresses, B. Customer Tours
 * & Meetings), with the cost entered in the quarter(s) it lands.
 * Admin/HoS see everyone plus the company summary; a manager sees and
 * maintains only their own card.
 */

export type ActivityRow = {
  id: string
  category: 'exhibition' | 'tour'
  name: string
  location: string
  q1: number
  q2: number
  q3: number
  q4: number
}

const CATEGORIES = [
  { key: 'exhibition' as const, label: 'A. Exhibitions & Congresses', accent: 'text-indigo-600' },
  { key: 'tour' as const, label: 'B. Customer Tours & Meetings', accent: 'text-cyan-700' },
]

const QS = ['q1', 'q2', 'q3', 'q4'] as const
type QK = (typeof QS)[number]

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

export function newActivityRow(category: 'exhibition' | 'tour'): ActivityRow {
  return {
    id: Math.random().toString(36).slice(2),
    category,
    name: '',
    location: '',
    q1: 0,
    q2: 0,
    q3: 0,
    q4: 0,
  }
}

export const rowTotal = (r: ActivityRow) => r.q1 + r.q2 + r.q3 + r.q4

export function sumRows(rows: ActivityRow[]) {
  const out = { q1: 0, q2: 0, q3: 0, q4: 0, total: 0 }
  for (const r of rows) {
    for (const q of QS) out[q] += r[q] || 0
    out.total += rowTotal(r)
  }
  return out
}

const inputCls =
  'w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-gray-900 placeholder-gray-400 focus:border-teal-400 focus:bg-white focus:outline-none transition-colors'
const numCls =
  'w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-center font-medium text-gray-900 focus:border-teal-400 focus:bg-white focus:outline-none transition-colors'

export default function ActivitiesTab({
  year,
  persons,
  rowsByPerson,
  onRowsChange,
  showSummary = false,
}: {
  year: string
  /** Everyone with an activities card (managers + head of sales). */
  persons: { name: string; role: string; color: string }[]
  rowsByPerson: Record<string, ActivityRow[]>
  onRowsChange: (person: string, rows: ActivityRow[]) => void
  /** Company summary table — full-access personas only. */
  showSummary?: boolean
}) {
  const rowsOf = (name: string) => rowsByPerson[name] ?? []

  const companyTotal = persons.reduce((s, p) => s + sumRows(rowsOf(p.name)).total, 0)

  // Quick filter for the per-person cards (the summary stays company-wide).
  const [filterPerson, setFilterPerson] = useState('')
  const shownPersons =
    filterPerson && persons.some((p) => p.name === filterPerson)
      ? persons.filter((p) => p.name === filterPerson)
      : persons

  function updateRow(person: string, id: string, patch: Partial<ActivityRow>) {
    onRowsChange(
      person,
      rowsOf(person).map((r) => (r.id === id ? { ...r, ...patch } : r)),
    )
  }
  function addRow(person: string, category: 'exhibition' | 'tour') {
    onRowsChange(person, [...rowsOf(person), newActivityRow(category)])
  }
  function duplicateRow(person: string, id: string) {
    const rows = rowsOf(person)
    const src = rows.find((r) => r.id === id)
    if (!src) return
    const idx = rows.findIndex((r) => r.id === id)
    const copy = { ...src, id: Math.random().toString(36).slice(2) }
    onRowsChange(person, [...rows.slice(0, idx + 1), copy, ...rows.slice(idx + 1)])
  }
  function deleteRow(person: string, id: string) {
    onRowsChange(
      person,
      rowsOf(person).filter((r) => r.id !== id),
    )
  }

  // ── Excel export: per-person summary + every activity line ───────────────
  function exportExcel() {
    const money = (v: number) => ({ v: Math.round(v || 0), s: 'money' as const })
    const moneyB = (v: number) => ({ v: Math.round(v || 0), s: 'moneyBold' as const })
    const bold = (v: string) => ({ v, s: 'bold' as const })
    const catLabel = (k: ActivityRow['category']) =>
      CATEGORIES.find((c) => c.key === k)?.label ?? k

    const summary: XlsxCell[][] = [
      ['Team Member', 'Role / Territory', 'Q1 ($)', 'Q2 ($)', 'Q3 ($)', 'Q4 ($)', 'Exhibitions ($)', 'Tours ($)', 'Annual ($)'],
    ]
    const tot = { q1: 0, q2: 0, q3: 0, q4: 0, ex: 0, tr: 0, total: 0 }
    for (const p of persons) {
      const rows = rowsOf(p.name)
      const t = sumRows(rows)
      const ex = sumRows(rows.filter((r) => r.category === 'exhibition')).total
      const tr = sumRows(rows.filter((r) => r.category === 'tour')).total
      for (const q of QS) tot[q] += t[q]
      tot.ex += ex
      tot.tr += tr
      tot.total += t.total
      summary.push([p.name, p.role, money(t.q1), money(t.q2), money(t.q3), money(t.q4), money(ex), money(tr), money(t.total)])
    }
    summary.push([
      bold('TOTAL'),
      '',
      moneyB(tot.q1),
      moneyB(tot.q2),
      moneyB(tot.q3),
      moneyB(tot.q4),
      moneyB(tot.ex),
      moneyB(tot.tr),
      moneyB(tot.total),
    ])

    const lines: XlsxCell[][] = [
      ['Team Member', 'Role / Territory', 'Category', 'Activity', 'Location / Country', 'Q1 ($)', 'Q2 ($)', 'Q3 ($)', 'Q4 ($)', 'Total ($)'],
    ]
    for (const p of persons) {
      for (const cat of CATEGORIES) {
        for (const r of rowsOf(p.name).filter((x) => x.category === cat.key)) {
          lines.push([
            p.name,
            p.role,
            catLabel(r.category),
            r.name,
            r.location,
            money(r.q1),
            money(r.q2),
            money(r.q3),
            money(r.q4),
            money(rowTotal(r)),
          ])
        }
      }
    }

    downloadXlsx(`activities-${year}.xlsx`, [
      {
        name: `Summary ${year}`,
        rows: summary,
        widths: [26, 24, 13, 13, 13, 13, 16, 13, 15],
      },
      {
        name: 'Activities',
        rows: lines,
        widths: [22, 22, 30, 34, 24, 12, 12, 12, 12, 13],
      },
    ])
  }

  return (
    <div className="space-y-6">
      {/* ── Page header ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-base font-bold text-gray-900">
          Activities &amp; Expenses — {year}
        </h2>
        <p className="mt-0.5 text-sm text-gray-400">
          Planned exhibitions, congresses, customer tours and travel. Enter each cost in the
          quarter the activity takes place. Total budget:{' '}
          <span className="font-semibold text-gray-700">{fmt(companyTotal)}</span>
        </p>
      </div>
        <button
          onClick={exportExcel}
          disabled={persons.length === 0}
          title="Download the activities summary and all activity lines as an Excel file"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-40"
        >
          Export to Excel
        </button>
      </div>

      {/* ── Company summary (full access) ───────────────────────────────────── */}
      {showSummary && persons.length > 1 && (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-slate-50 shadow-sm">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[160px]">
                  Team Member — {year}
                </th>
                <th className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-400">
                  Role / Territory
                </th>
                {QS.map((q) => (
                  <th
                    key={q}
                    className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-teal-600"
                  >
                    {q.toUpperCase()} ($)
                  </th>
                ))}
                <th className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-indigo-500">
                  Exhibitions
                </th>
                <th className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-cyan-600">
                  Tours
                </th>
                <th className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-gray-600">
                  Annual ($)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {persons.map((p) => {
                const rows = rowsOf(p.name)
                const t = sumRows(rows)
                const ex = sumRows(rows.filter((r) => r.category === 'exhibition')).total
                const tr = sumRows(rows.filter((r) => r.category === 'tour')).total
                return (
                  <tr key={p.name} className="bg-white">
                    <td className="whitespace-nowrap px-5 py-2.5 font-semibold text-gray-900">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: p.color }}
                        />
                        {p.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-gray-500">{p.role}</td>
                    {QS.map((q) => (
                      <td
                        key={q}
                        className="px-3 py-2.5 text-center tabular-nums text-gray-700"
                      >
                        {t[q] > 0 ? fmtShort(t[q]) : '—'}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 text-center tabular-nums text-indigo-600">
                      {ex > 0 ? fmtShort(ex) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-cyan-700">
                      {tr > 0 ? fmtShort(tr) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-gray-900">
                      {t.total > 0 ? fmt(t.total) : '—'}
                    </td>
                  </tr>
                )
              })}
              <tr className="border-t-2 border-gray-200 bg-slate-100 font-bold">
                <td className="px-5 py-2.5 text-xs uppercase tracking-wider text-gray-500" colSpan={2}>
                  Total
                </td>
                {QS.map((q) => (
                  <td key={q} className="px-3 py-2.5 text-center tabular-nums text-teal-700">
                    {fmtShort(persons.reduce((s, p) => s + sumRows(rowsOf(p.name))[q], 0))}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-center tabular-nums text-indigo-700">
                  {fmtShort(
                    persons.reduce(
                      (s, p) =>
                        s +
                        sumRows(rowsOf(p.name).filter((r) => r.category === 'exhibition'))
                          .total,
                      0,
                    ),
                  )}
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums text-cyan-700">
                  {fmtShort(
                    persons.reduce(
                      (s, p) =>
                        s +
                        sumRows(rowsOf(p.name).filter((r) => r.category === 'tour')).total,
                      0,
                    ),
                  )}
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums text-gray-900">
                  {fmt(companyTotal)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* ── Person quick filter (scopes the cards below) ────────────────────── */}
      {persons.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Quick filter:
          </span>
          <button
            onClick={() => setFilterPerson('')}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              filterPerson === ''
                ? 'bg-gray-800 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            All
          </button>
          {persons.map((p) => {
            const active = filterPerson === p.name
            return (
              <button
                key={p.name}
                onClick={() => setFilterPerson(active ? '' : p.name)}
                style={{
                  backgroundColor: active ? p.color : `${p.color}22`,
                  color: active ? '#fff' : p.color,
                  borderColor: p.color,
                }}
                className="rounded-full border px-3 py-1 text-xs font-semibold transition-all hover:opacity-90"
              >
                {p.name}
              </button>
            )
          })}
        </div>
      )}

      {/* ── Per-person cards ────────────────────────────────────────────────── */}
      {shownPersons.map((p) => {
        const rows = rowsOf(p.name)
        const personTotal = sumRows(rows)
        return (
          <div
            key={p.name}
            className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm"
          >
            {/* Person header */}
            <div className="flex flex-wrap items-center gap-4 border-b border-gray-100 bg-slate-50 px-5 py-3">
              <span className="flex items-center gap-2 font-bold text-gray-900">
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: p.color }}
                />
                {p.name}
              </span>
              <span className="text-sm text-gray-400">{p.role}</span>
              <span className="ml-auto text-sm text-gray-400">
                Annual Budget:{' '}
                <span className="font-semibold text-gray-700">{fmt(personTotal.total)}</span>
              </span>
            </div>

            {CATEGORIES.map(({ key, label, accent }) => {
              const catRows = rows.filter((r) => r.category === key)
              const catTotal = sumRows(catRows)
              return (
                <div key={key} className="border-b border-gray-50 last:border-b-0">
                  <p
                    className={`px-5 pt-4 pb-1 text-xs font-bold uppercase tracking-wider ${accent}`}
                  >
                    {label}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-50">
                          <th className="px-5 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[200px]">
                            Activity
                          </th>
                          <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-400 min-w-[160px]">
                            Location / Country
                          </th>
                          {QS.map((q) => (
                            <th
                              key={q}
                              className="px-3 py-2 text-center text-xs font-semibold uppercase tracking-wider text-teal-600 min-w-[95px]"
                            >
                              {q.toUpperCase()} ($)
                            </th>
                          ))}
                          <th className="px-3 py-2 text-center text-xs font-semibold uppercase tracking-wider text-gray-600 min-w-[100px]">
                            Total ($)
                          </th>
                          <th className="w-16" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {catRows.map((r, idx) => (
                          <tr key={r.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}>
                            <td className="px-5 py-2">
                              <input
                                type="text"
                                value={r.name}
                                onChange={(e) =>
                                  updateRow(p.name, r.id, { name: e.target.value })
                                }
                                placeholder={
                                  key === 'exhibition'
                                    ? 'Exhibition / congress name…'
                                    : 'Visit to customer…'
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                value={r.location}
                                onChange={(e) =>
                                  updateRow(p.name, r.id, { location: e.target.value })
                                }
                                placeholder="City, country…"
                                className={inputCls}
                              />
                            </td>
                            {QS.map((q) => (
                              <td key={q} className="px-3 py-2">
                                <NumericInput
                                  className={numCls}
                                  value={r[q]}
                                  onChange={(v) =>
                                    updateRow(p.name, r.id, { [q]: Math.max(0, v ?? 0) })
                                  }
                                />
                              </td>
                            ))}
                            <td className="px-3 py-2 text-center font-bold tabular-nums text-gray-900">
                              {rowTotal(r) > 0 ? fmtShort(rowTotal(r)) : '—'}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2 text-center">
                              <button
                                onClick={() => duplicateRow(p.name, r.id)}
                                title="Duplicate activity"
                                className="rounded-lg p-1 text-gray-300 transition-colors hover:bg-blue-50 hover:text-blue-500"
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
                                onClick={() => deleteRow(p.name, r.id)}
                                title="Delete activity"
                                className="rounded-lg p-1 text-gray-300 transition-colors hover:bg-red-50 hover:text-red-500"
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
                            </td>
                          </tr>
                        ))}
                        {catRows.length > 0 && (
                          <tr className="border-t border-gray-100 bg-slate-50 font-bold">
                            <td
                              className="px-5 py-2 text-xs uppercase tracking-wider text-gray-400"
                              colSpan={2}
                            >
                              Subtotal
                            </td>
                            {QS.map((q) => (
                              <td
                                key={q}
                                className="px-3 py-2 text-center tabular-nums text-teal-700"
                              >
                                {catTotal[q] > 0 ? fmtShort(catTotal[q]) : '—'}
                              </td>
                            ))}
                            <td className="px-3 py-2 text-center tabular-nums text-gray-900">
                              {fmt(catTotal.total)}
                            </td>
                            <td />
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="px-4 py-2">
                    <button
                      onClick={() => addRow(p.name, key)}
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold text-teal-600 transition-colors hover:bg-teal-50"
                    >
                      + Add Activity
                    </button>
                  </div>
                </div>
              )
            })}

            {/* Person total */}
            {rows.length > 0 && (
              <div className="flex items-center justify-between border-t-2 border-gray-100 bg-slate-50 px-5 py-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Total Activities Budget {year}
                </span>
                <span className="flex items-center gap-6 text-sm font-bold">
                  {QS.map((q) => (
                    <span key={q} className="tabular-nums text-teal-700">
                      {q.toUpperCase()}: {fmtShort(personTotal[q])}
                    </span>
                  ))}
                  <span className="tabular-nums text-gray-900">{fmt(personTotal.total)}</span>
                </span>
              </div>
            )}
          </div>
        )
      })}

      {persons.length === 0 && (
        <div className="rounded-2xl border border-gray-100 bg-white px-5 py-12 text-center text-sm text-gray-400 shadow-sm">
          No team members found.
        </div>
      )}
    </div>
  )
}
