'use client'

/**
 * TargetsPlanTable — one manager's sales plan in the company sheet layout:
 *
 *   Customer | System | Unit price | Units by quarter (Q1–Q4) |
 *   Units per system | Probability | Weighted units per system |
 *   Pipeline value | Weighted value
 *
 * with a dark total row. Units of different systems are never added together,
 * so there are no quarterly unit totals. Lines can be pasted from Excel.
 */

import { useMemo, useState } from 'react'
import { NumericInput, SearchableSelect } from './OpportunitiesTable'
import { COUNTRIES } from '@/lib/opportunity'
import {
  Q_KEYS,
  ZERO_UNITS,
  parsePastedPlan,
  setQuarterUnits,
  unitsOf,
  type ParsedPlanRow,
} from '@/lib/target-plan'
import type { ProductTargetRow } from './TargetsTab'

const NAVY = '#0f1f3d'

// One color per system, in Settings product order (header fill + cell tint).
const SYSTEM_STYLES = [
  { head: '#2f6db5', cell: 'bg-blue-50 text-blue-700' },
  { head: '#4b8a37', cell: 'bg-green-50 text-green-700' },
  { head: '#d0662a', cell: 'bg-orange-50 text-orange-700' },
  { head: '#7c4dbd', cell: 'bg-purple-50 text-purple-700' },
  { head: '#0f8b8d', cell: 'bg-teal-50 text-teal-700' },
  { head: '#c2416b', cell: 'bg-rose-50 text-rose-700' },
  { head: '#8a6d1f', cell: 'bg-amber-50 text-amber-800' },
]

const money = (n: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(n)
const units1 = (n: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n)

const cellInput =
  'w-full rounded-md border border-gray-200 bg-white px-1.5 py-1 text-sm text-center tabular-nums text-gray-900 focus:border-blue-400 focus:outline-none'
const textInput =
  'w-full rounded-md border border-gray-200 bg-white px-1.5 py-1 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-400 focus:outline-none'

const newId = () => Math.random().toString(36).slice(2)

export default function TargetsPlanTable({
  name,
  rows,
  products,
  readOnly,
  onChange,
}: {
  name: string
  rows: ProductTargetRow[]
  products: string[]
  readOnly: boolean
  onChange: (rows: ProductTargetRow[]) => void
}) {
  const [importOpen, setImportOpen] = useState(false)

  // Systems used on this card, in Settings order, then any unknown ones.
  const systems = useMemo(() => {
    const used = Array.from(new Set(rows.map((r) => r.product).filter(Boolean)))
    return used.sort((a, b) => {
      const ia = products.indexOf(a)
      const ib = products.indexOf(b)
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
    })
  }, [rows, products])
  // Colors follow the order of systems on this card, so each gets its own.
  const styleOf = (sys: string) =>
    SYSTEM_STYLES[Math.max(0, systems.indexOf(sys)) % SYSTEM_STYLES.length]

  const update = (id: string, patch: Partial<ProductTargetRow>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const setUnits = (id: string, q: (typeof Q_KEYS)[number], v: number | null) =>
    onChange(rows.map((r) => (r.id === id ? setQuarterUnits(r, q, v ?? 0) : r)))
  const addRow = () =>
    onChange([
      ...rows,
      {
        id: newId(),
        product: '',
        price: 0,
        quantity: 0,
        probability: 30,
        description: '',
        customer: '',
        country: '',
        quarter: '',
        units: { ...ZERO_UNITS },
      },
    ])
  const duplicate = (id: string) => {
    const i = rows.findIndex((r) => r.id === id)
    if (i < 0) return
    onChange([...rows.slice(0, i + 1), { ...rows[i], id: newId() }, ...rows.slice(i + 1)])
  }
  const remove = (id: string) => onChange(rows.filter((r) => r.id !== id))

  // Totals
  const unitsBySys: Record<string, number> = {}
  const wUnitsBySys: Record<string, number> = {}
  let pipeline = 0
  let weighted = 0
  for (const r of rows) {
    const p = (r.probability || 0) / 100
    const qty = r.quantity || 0
    if (r.product) {
      unitsBySys[r.product] = (unitsBySys[r.product] ?? 0) + qty
      wUnitsBySys[r.product] = (wUnitsBySys[r.product] ?? 0) + qty * p
    }
    pipeline += r.price * qty
    weighted += r.price * qty * p
  }
  const avgProb = pipeline > 0 ? Math.round((weighted / pipeline) * 100) : 0
  const nSys = systems.length

  const th = 'px-2 py-2 text-center text-xs font-bold text-white'
  const productOptions = (current: string) =>
    current && !products.includes(current) ? [...products, current] : products

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr style={{ backgroundColor: NAVY }}>
              <th rowSpan={2} className={`${th} min-w-[190px] text-left`}>
                Customer
              </th>
              <th rowSpan={2} className={`${th} min-w-[120px]`}>
                System
              </th>
              <th rowSpan={2} className={`${th} min-w-[100px]`}>
                Unit price ($)
              </th>
              <th colSpan={4} className={`${th} border-l border-white/20`}>
                Units by quarter
              </th>
              {nSys > 0 && (
                <th colSpan={nSys} className={`${th} border-l border-white/20`}>
                  Units per system
                </th>
              )}
              <th rowSpan={2} className={`${th} border-l border-white/20 min-w-[90px]`}>
                Probability
              </th>
              {nSys > 0 && (
                <th colSpan={nSys} className={`${th} border-l border-white/20`}>
                  Weighted units
                </th>
              )}
              <th rowSpan={2} className={`${th} border-l border-white/20 min-w-[120px]`}>
                Pipeline value ($)
              </th>
              <th rowSpan={2} className={`${th} min-w-[120px]`}>
                Weighted value ($)
              </th>
              {!readOnly && <th rowSpan={2} className="w-14" />}
            </tr>
            <tr style={{ backgroundColor: NAVY }}>
              {Q_KEYS.map((q, i) => (
                <th
                  key={q}
                  className={`${th} min-w-[56px] ${i === 0 ? 'border-l border-white/20' : ''}`}
                >
                  {q.toUpperCase()}
                </th>
              ))}
              {systems.map((s, i) => (
                <th
                  key={`u-${s}`}
                  className={`${th} min-w-[84px] ${i === 0 ? 'border-l border-white/20' : ''}`}
                  style={{ backgroundColor: styleOf(s).head }}
                >
                  {s}
                </th>
              ))}
              {systems.map((s) => (
                <th
                  key={`w-${s}`}
                  className={`${th} min-w-[84px]`}
                  style={{ backgroundColor: styleOf(s).head }}
                >
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const u = unitsOf(r)
              const p = (r.probability || 0) / 100
              const qty = r.quantity || 0
              const sys = styleOf(r.product)
              return (
                <tr key={r.id} className="border-b border-gray-100 hover:bg-slate-50/60">
                  {/* Customer */}
                  <td className="px-2 py-1.5">
                    {readOnly ? (
                      <span className="font-semibold text-gray-900" title={r.description || undefined}>
                        {[r.country, r.customer].filter(Boolean).join(' - ') || '—'}
                      </span>
                    ) : (
                      <div className="flex gap-1">
                        <div className="w-[45%] shrink-0">
                          <SearchableSelect
                            value={r.country ?? ''}
                            onChange={(v) => update(r.id, { country: v })}
                            options={COUNTRIES}
                            placeholder="Country…"
                            className={textInput}
                          />
                        </div>
                        <input
                          type="text"
                          value={r.customer ?? ''}
                          onChange={(e) => update(r.id, { customer: e.target.value })}
                          placeholder="Customer…"
                          className={textInput}
                        />
                      </div>
                    )}
                  </td>
                  {/* System */}
                  <td className={`px-2 py-1.5 font-semibold ${r.product ? sys.cell : ''}`}>
                    {readOnly ? (
                      r.product || '—'
                    ) : (
                      <select
                        value={r.product}
                        onChange={(e) => update(r.id, { product: e.target.value })}
                        className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-sm font-semibold focus:border-blue-400 focus:bg-white focus:outline-none"
                      >
                        <option value="">Select…</option>
                        {productOptions(r.product).map((pr) => (
                          <option key={pr} value={pr}>
                            {pr}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  {/* Unit price */}
                  <td className="px-2 py-1.5 text-right tabular-nums text-gray-800">
                    {readOnly ? (
                      money(r.price)
                    ) : (
                      <NumericInput
                        className={cellInput}
                        value={r.price}
                        onChange={(v) => update(r.id, { price: Math.max(0, v ?? 0) })}
                      />
                    )}
                  </td>
                  {/* Units by quarter */}
                  {Q_KEYS.map((q, i) => (
                    <td
                      key={q}
                      className={`px-1 py-1.5 text-center tabular-nums text-gray-800 ${i === 0 ? 'border-l border-gray-100' : ''}`}
                    >
                      {readOnly ? (
                        u && u[q] > 0 ? u[q] : ''
                      ) : (
                        <NumericInput
                          className={cellInput}
                          value={u && u[q] > 0 ? u[q] : null}
                          onChange={(v) => setUnits(r.id, q, v)}
                        />
                      )}
                    </td>
                  ))}
                  {/* Units per system */}
                  {systems.map((s, i) => (
                    <td
                      key={`u-${s}`}
                      className={`px-2 py-1.5 text-center tabular-nums text-gray-800 ${i === 0 ? 'border-l border-gray-100' : ''}`}
                      title={!u && s === r.product ? 'Not assigned to quarters yet' : undefined}
                    >
                      {s === r.product && qty > 0 ? qty : ''}
                    </td>
                  ))}
                  {/* Probability */}
                  <td className="border-l border-gray-100 px-2 py-1.5 text-center tabular-nums text-gray-800">
                    {readOnly ? (
                      `${r.probability}%`
                    ) : (
                      <div className="flex items-center gap-0.5">
                        <NumericInput
                          className={cellInput}
                          value={r.probability}
                          onChange={(v) =>
                            update(r.id, { probability: Math.min(100, Math.max(0, v ?? 0)) })
                          }
                        />
                        <span className="text-xs text-gray-400">%</span>
                      </div>
                    )}
                  </td>
                  {/* Weighted units per system */}
                  {systems.map((s, i) => (
                    <td
                      key={`w-${s}`}
                      className={`px-2 py-1.5 text-center tabular-nums text-gray-800 ${i === 0 ? 'border-l border-gray-100' : ''}`}
                    >
                      {s === r.product && qty > 0 ? units1(qty * p) : ''}
                    </td>
                  ))}
                  {/* Values */}
                  <td className="border-l border-gray-100 px-2 py-1.5 text-right tabular-nums text-gray-800">
                    {money(r.price * qty)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums text-gray-900">
                    {money(r.price * qty * p)}
                  </td>
                  {!readOnly && (
                    <td className="whitespace-nowrap px-1 py-1.5 text-center">
                      <button
                        onClick={() => duplicate(r.id)}
                        title="Duplicate line"
                        className="rounded p-1 text-gray-300 transition-colors hover:bg-blue-50 hover:text-blue-500"
                      >
                        ⧉
                      </button>
                      <button
                        onClick={() => remove(r.id)}
                        title="Delete line"
                        className="rounded p-1 text-gray-300 transition-colors hover:bg-red-50 hover:text-red-500"
                      >
                        ✕
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}

            {rows.length === 0 && (
              <tr>
                <td colSpan={9 + nSys * 2} className="px-4 py-6 text-center text-xs text-gray-400">
                  No lines yet — click &quot;+ Add Line&quot; or &quot;Paste from Excel&quot; below.
                </td>
              </tr>
            )}

            {rows.length > 0 && (
              <tr style={{ backgroundColor: NAVY }} className="font-bold text-white">
                <td colSpan={7} className="px-2 py-2.5">
                  Total – {name}
                </td>
                {systems.map((s) => (
                  <td key={`tu-${s}`} className="px-2 py-2.5 text-center tabular-nums">
                    {unitsBySys[s] ?? 0}
                  </td>
                ))}
                <td className="px-2 py-2.5 text-center tabular-nums" title="Weighted value ÷ pipeline value">
                  {avgProb}%
                </td>
                {systems.map((s) => (
                  <td key={`tw-${s}`} className="px-2 py-2.5 text-center tabular-nums">
                    {units1(wUnitsBySys[s] ?? 0)}
                  </td>
                ))}
                <td className="px-2 py-2.5 text-right tabular-nums">{money(pipeline)}</td>
                <td className="bg-orange-500 px-2 py-2.5 text-right tabular-nums">{money(weighted)}</td>
                {!readOnly && <td />}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > 0 && (
        <p className="px-4 pt-1.5 text-[11px] italic text-gray-400">
          Quarterly totals are not shown — units of different systems are not added together.
        </p>
      )}

      {!readOnly && (
        <div className="flex flex-wrap gap-2 px-4 py-2">
          <button
            onClick={addRow}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-orange-500 transition-colors hover:bg-orange-50"
          >
            + Add Line
          </button>
          <button
            onClick={() => setImportOpen(true)}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-600 transition-colors hover:bg-emerald-50"
          >
            Paste from Excel
          </button>
        </div>
      )}

      {importOpen && (
        <PasteImportDialog
          name={name}
          products={products}
          hasRows={rows.length > 0}
          onClose={() => setImportOpen(false)}
          onImport={(parsed, mode) => {
            const imported: ProductTargetRow[] = parsed.map((p) => ({
              id: newId(),
              product: p.product,
              price: p.price,
              quantity: p.units.q1 + p.units.q2 + p.units.q3 + p.units.q4,
              probability: p.probability,
              description: '',
              customer: p.customer,
              country: p.country,
              quarter: '',
              units: p.units,
            }))
            onChange(mode === 'replace' ? imported : [...rows, ...imported])
            setImportOpen(false)
          }}
        />
      )}
    </div>
  )
}

function PasteImportDialog({
  name,
  products,
  hasRows,
  onClose,
  onImport,
}: {
  name: string
  products: string[]
  hasRows: boolean
  onClose: () => void
  onImport: (rows: ParsedPlanRow[], mode: 'replace' | 'append') => void
}) {
  const [text, setText] = useState('')
  const { rows, skipped } = useMemo(() => parsePastedPlan(text, products, COUNTRIES), [text, products])
  const unknown = Array.from(new Set(rows.map((r) => r.product).filter((p) => !products.includes(p))))
  let pipeline = 0
  let weighted = 0
  for (const r of rows) {
    const q = r.units.q1 + r.units.q2 + r.units.q3 + r.units.q4
    pipeline += r.price * q
    weighted += (r.price * q * r.probability) / 100
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-bold text-gray-900">Paste plan lines for {name}</h3>
        <p className="mt-1 text-xs text-gray-500">
          In Excel, select the plan rows (Customer through Probability or further) and copy
          (Ctrl+C), then paste below. Columns: Customer (“Country - Customer”), System, Unit
          price, Q1, Q2, Q3, Q4, … Probability %. Header and Total rows are ignored.
        </p>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={9}
          placeholder="Paste here…"
          className="mt-3 w-full rounded-lg border border-gray-200 bg-gray-50 p-2 font-mono text-xs focus:border-blue-400 focus:bg-white focus:outline-none"
        />
        {text.trim() && (
          <div className="mt-2 space-y-1 text-xs">
            <p className="font-semibold text-gray-700">
              {rows.length} line{rows.length === 1 ? '' : 's'} found · pipeline {money(pipeline)} ·
              weighted {money(weighted)}
            </p>
            {unknown.length > 0 && (
              <p className="text-amber-700">
                ⚠ Not in the Settings product list: {unknown.join(', ')} — they&apos;ll import
                as typed; add them in Settings to keep reports consistent.
              </p>
            )}
            {skipped.length > 0 && (
              <p className="text-red-600">
                Skipped {skipped.length} row{skipped.length === 1 ? '' : 's'} without a system,
                unit price or probability: {skipped.slice(0, 3).join(' | ')}
                {skipped.length > 3 ? ' …' : ''}
              </p>
            )}
          </div>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg px-3 py-2 text-sm font-medium text-gray-500 hover:bg-gray-100"
          >
            Cancel
          </button>
          {hasRows && (
            <button
              disabled={rows.length === 0}
              onClick={() => onImport(rows, 'append')}
              className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
            >
              Add to existing lines
            </button>
          )}
          <button
            disabled={rows.length === 0}
            onClick={() => {
              if (hasRows && !confirm(`Replace all of ${name}'s lines for this year with ${rows.length} pasted lines?`)) return
              onImport(rows, 'replace')
            }}
            className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            {hasRows ? 'Replace lines' : 'Import lines'}
          </button>
        </div>
      </div>
    </div>
  )
}
