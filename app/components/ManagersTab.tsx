'use client'

import { useState } from 'react'
import { type Opportunity } from '@/lib/opportunity'
import { type Lead } from './LeadsTab'
// Legacy fallbacks (formerly from DashboardAnalytics) — real values always
// arrive via props from Dashboard; these just keep the defaults typed.
const MANAGER_TARGETS: Record<string, number> = {}
const MANAGER_COLORS: Record<string, string> = {}
import ManagerDocuments from './ManagerDocuments'
import { toUSD, fmtUSD } from '@/lib/currency'
import { downloadXlsx, type XlsxCell } from '@/lib/xlsx'

const MANAGERS = Object.keys(MANAGER_TARGETS)

const STAGE_DOT: Record<string, string> = {
  Discovery: 'bg-blue-400',
  Proposal: 'bg-yellow-400',
  Negotiation: 'bg-orange-400',
  Win: 'bg-green-500',
  Loss: 'bg-red-400',
}

function fmtShort(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}K`
  return `$${n}`
}

export default function ManagersTab({
  opportunities,
  leads = [],
  managerTargets = MANAGER_TARGETS,
  managers: managerNames = MANAGERS,
  managerColors: managerColorsProp = MANAGER_COLORS,
  uploaderName = '',
  readOnly = false,
}: {
  opportunities: Opportunity[]
  leads?: Lead[]
  managerTargets?: Record<string, number>
  managers?: string[]
  managerColors?: Record<string, string>
  uploaderName?: string
  /** Partners: hide document upload/delete (server enforces this too). */
  readOnly?: boolean
}) {
  const managerColors = managerColorsProp
  const managers = managerNames.map((name) => {
    const opps = opportunities.filter(
      (o) => (o.owner as string)?.toLowerCase() === name.toLowerCase(),
    )
    // All sums converted to USD so mixed-currency deals aggregate correctly.
    const forecast = opps
      .filter((o) => o.stage !== 'Loss')
      .reduce((s, o) => s + toUSD(o.value ?? 0, o.currency), 0)
    const closed = opps
      .filter((o) => o.stage === 'Win')
      .reduce((s, o) => s + toUSD(o.final_win_value ?? o.value ?? 0, o.currency), 0)
    const open = opps
      .filter((o) => !['Win', 'Loss'].includes(o.stage))
      .reduce((s, o) => s + toUSD(o.value ?? 0, o.currency), 0)
    const target = managerTargets[name] ?? 0
    const pct = target > 0 ? Math.min(Math.round((closed / target) * 100), 999) : 0
    const topDeals = [...opps].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 3)
    // Active leads only — dropped/converted no longer need attention.
    const activeLeads = leads.filter(
      (l) =>
        (l.owner ?? '').toLowerCase() === name.toLowerCase() &&
        !['Dropped', 'Converted'].includes(l.status ?? 'New'),
    ).length
    return {
      name,
      target,
      forecast,
      closed,
      open,
      pct,
      topDeals,
      count: opps.length,
      activeLeads,
    }
  })

  const [selected, setSelected] = useState<string | null>(null)

  if (selected) {
    const m = managers.find((x) => x.name === selected)!
    const color = managerColors[selected] ?? '#94a3b8'
    const opps = opportunities.filter(
      (o) => (o.owner as string)?.toLowerCase() === selected.toLowerCase(),
    )
    return (
      <ManagerDrillDown
        m={m}
        color={color}
        opps={opps}
        onBack={() => setSelected(null)}
        uploaderName={uploaderName}
        readOnly={readOnly}
      />
    )
  }

  // ── Excel export: one summary row per manager + their opportunities ──────
  function exportExcel() {
    const money = (v: number) => ({ v: Math.round(v), s: 'money' as const })
    const moneyB = (v: number) => ({ v: Math.round(v), s: 'moneyBold' as const })
    const bold = (v: string) => ({ v, s: 'bold' as const })
    const summary: XlsxCell[][] = [
      ['Manager', 'Target ($)', 'Won ($)', 'Achievement', 'Open Pipeline ($)', 'Forecast ($)', 'Opportunities', 'Active Leads'],
    ]
    const tot = { target: 0, closed: 0, open: 0, forecast: 0, count: 0, leads: 0 }
    for (const m of managers) {
      tot.target += m.target
      tot.closed += m.closed
      tot.open += m.open
      tot.forecast += m.forecast
      tot.count += m.count
      tot.leads += m.activeLeads
      summary.push([
        m.name,
        money(m.target),
        money(m.closed),
        m.target > 0 ? { v: m.closed / m.target, s: 'percent' } : null,
        money(m.open),
        money(m.forecast),
        m.count,
        m.activeLeads,
      ])
    }
    summary.push([
      bold('TOTAL'),
      moneyB(tot.target),
      moneyB(tot.closed),
      tot.target > 0 ? { v: tot.closed / tot.target, s: 'percent' } : null,
      moneyB(tot.open),
      moneyB(tot.forecast),
      { v: tot.count, s: 'numberBold' },
      { v: tot.leads, s: 'numberBold' },
    ])

    const opps: XlsxCell[][] = [
      ['Manager', 'Opportunity', 'Account', 'Stage', 'Status', 'Country', 'Close Date', 'Currency', 'Value', 'Value (USD)', 'Win Value'],
    ]
    for (const name of managerNames) {
      for (const o of opportunities.filter(
        (x) => (x.owner as string)?.toLowerCase() === name.toLowerCase(),
      )) {
        opps.push([
          name,
          o.name,
          o.customer_name,
          o.stage,
          (o.status as string) ?? '',
          (o.country as string) ?? '',
          o.close_date ? String(o.close_date).slice(0, 10) : '',
          o.currency ?? 'USD',
          o.value ?? null,
          o.value != null ? money(toUSD(o.value, o.currency)) : null,
          o.final_win_value ?? null,
        ])
      }
    }

    downloadXlsx(`sales-managers-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      { name: 'Managers', rows: summary, widths: [24, 14, 14, 13, 17, 14, 14, 13] },
      { name: 'Opportunities', rows: opps, widths: [20, 30, 24, 12, 12, 14, 11, 9, 13, 13, 13] },
    ])
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          onClick={exportExcel}
          disabled={managers.length === 0}
          title="Download the managers summary and their opportunities as an Excel file"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-40"
        >
          Export to Excel
        </button>
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {managers.map((m) => (
          <ManagerCard
            key={m.name}
            m={m}
            color={managerColors[m.name] ?? '#94a3b8'}
            onClick={() => setSelected(m.name)}
          />
        ))}
      </div>
    </div>
  )
}

type ManagerRow = {
  name: string
  target: number
  forecast: number
  closed: number
  open: number
  pct: number
  count: number
  activeLeads: number
  topDeals: Opportunity[]
}

const STAGE_ORDER = ['Discovery', 'Proposal', 'Negotiation', 'Win', 'Loss']

function ManagerDrillDown({
  m,
  color,
  opps,
  onBack,
  uploaderName,
  readOnly = false,
}: {
  m: ManagerRow
  color: string
  opps: Opportunity[]
  onBack: () => void
  uploaderName: string
  readOnly?: boolean
}) {
  const sorted = [...opps].sort(
    (a, b) =>
      STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) ||
      (b.value ?? 0) - (a.value ?? 0),
  )

  return (
    <div>
      {/* Back button + header */}
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-600 shadow-sm hover:bg-gray-50 transition-colors"
        >
          <svg
            className="h-4 w-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Sales Managers
        </button>
        <div className="flex items-center gap-2">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold text-white"
            style={{ backgroundColor: color }}
          >
            {m.name[0]}
          </div>
          <h2 className="text-base font-bold text-gray-900">{m.name}</h2>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
            {opps.length} opportunit{opps.length === 1 ? 'y' : 'ies'}
          </span>
        </div>
      </div>

      {/* Summary strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Target', value: fmtShort(m.target), cls: 'text-gray-900' },
          { label: 'Won', value: fmtShort(m.closed), cls: 'text-green-600' },
          { label: 'Open Pipeline', value: fmtShort(m.open), cls: 'text-blue-600' },
          { label: 'Active Leads', value: String(m.activeLeads), cls: 'text-emerald-600' },
        ].map(({ label, value, cls }) => (
          <div
            key={label}
            className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm text-center"
          >
            <p className="text-xs text-gray-400">{label}</p>
            <p className={`text-lg font-bold ${cls}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Opportunities table */}
      <div className="rounded-xl border border-gray-100 bg-white shadow-sm overflow-hidden">
        {sorted.length === 0 ? (
          <p className="p-6 text-sm text-gray-400">No opportunities assigned yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-xs font-semibold uppercase tracking-wider text-gray-400">
                <th className="px-4 py-3 text-left">Opportunity</th>
                <th className="px-4 py-3 text-left">Customer</th>
                <th className="px-4 py-3 text-left">Stage</th>
                <th className="px-4 py-3 text-left">Product</th>
                <th className="px-4 py-3 text-right">Value</th>
                <th className="px-4 py-3 text-left">Close Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {sorted.map((o) => (
                <tr key={o.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 font-medium text-gray-900">{o.name ?? '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{o.customer_name ?? '—'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
                        o.stage === 'Win'
                          ? 'bg-green-100 text-green-700'
                          : o.stage === 'Loss'
                            ? 'bg-red-100 text-red-600'
                            : o.stage === 'Negotiation'
                              ? 'bg-orange-100 text-orange-700'
                              : o.stage === 'Proposal'
                                ? 'bg-yellow-100 text-yellow-700'
                                : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${STAGE_DOT[o.stage] ?? 'bg-gray-300'}`}
                      />
                      {o.stage}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{(o.product as string) ?? '—'}</td>
                  <td className="px-4 py-3 text-right font-bold text-gray-900">
                    {fmtUSD(o.value ?? 0, o.currency)}
                  </td>
                  <td className="px-4 py-3 text-gray-500">{o.close_date ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Documents */}
      <ManagerDocuments
        managerName={m.name}
        uploaderName={uploaderName}
        color={color}
        readOnly={readOnly}
      />
    </div>
  )
}

function ManagerCard({
  m,
  color,
  onClick,
}: {
  m: ManagerRow
  color: string
  onClick: () => void
}) {
  return (
    <div
      className="flex flex-col rounded-xl border border-gray-100 bg-white shadow-sm overflow-hidden cursor-pointer hover:shadow-md hover:border-gray-200 transition-all"
      onClick={onClick}
    >
      {/* Colored top strip */}
      <div className="h-1.5 w-full" style={{ backgroundColor: color }} />

      <div className="flex-1 p-5">
        {/* Header row */}
        <div className="mb-4 flex items-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
            style={{ backgroundColor: color }}
          >
            {m.name[0]}
          </div>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900">{m.name}</h3>
            <p className="text-xs text-gray-400">
              {m.count} opportunit{m.count === 1 ? 'y' : 'ies'}
              {m.activeLeads > 0 && (
                <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600">
                  {m.activeLeads} lead{m.activeLeads !== 1 ? 's' : ''}
                </span>
              )}
            </p>
          </div>
          <span className="text-xl font-bold" style={{ color }}>
            {m.pct}%
          </span>
        </div>

        {/* Progress bar */}
        <div className="mb-4">
          <div className="mb-1 flex justify-between text-xs text-gray-500">
            <span>Achievement</span>
            <span className="font-medium text-gray-700">
              {fmtShort(m.closed)} / {fmtShort(m.target)}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.min(m.pct, 100)}%`, backgroundColor: color }}
            />
          </div>
        </div>

        {/* Stats row */}
        <div className="mb-4 grid grid-cols-3 divide-x divide-gray-100 rounded-lg bg-gray-50 py-2">
          <div className="px-3 text-center">
            <p className="text-xs text-gray-400">Target</p>
            <p className="text-sm font-bold text-gray-900">{fmtShort(m.target)}</p>
          </div>
          <div className="px-3 text-center">
            <p className="text-xs text-gray-400">Win</p>
            <p className="text-sm font-bold text-green-600">{fmtShort(m.closed)}</p>
          </div>
          <div className="px-3 text-center">
            <p className="text-xs text-gray-400">Open</p>
            <p className="text-sm font-bold text-blue-600">{fmtShort(m.open)}</p>
          </div>
        </div>

        {/* Top deals */}
        {m.topDeals.length > 0 ? (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">
              Top Deals
            </p>
            <ul className="space-y-2">
              {m.topDeals.map((deal) => (
                <li key={deal.id} className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${STAGE_DOT[deal.stage as string] ?? 'bg-gray-300'}`}
                    />
                    <span className="truncate text-xs text-gray-700">
                      {(deal.name as string) ?? (deal.customer_name as string) ?? '—'}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs font-bold text-gray-900">
                    {fmtUSD(deal.value ?? 0, deal.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs text-gray-400">No deals assigned yet.</p>
        )}
      </div>
    </div>
  )
}
