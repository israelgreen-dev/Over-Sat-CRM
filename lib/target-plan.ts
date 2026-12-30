/**
 * target-plan.ts — helpers for the sales-plan layout of the Targets tab.
 *
 * Each target line carries units per quarter (`units`); its `quantity` is
 * always their sum, so every existing total (annual target, systems, reports,
 * analytics) keeps working from price × quantity × probability.
 *
 * Older lines have no `units`: a line with a single `quarter` counts all its
 * quantity in that quarter; a line with neither is "unassigned".
 */

export type QUnits = { q1: number; q2: number; q3: number; q4: number }
export const Q_KEYS = ['q1', 'q2', 'q3', 'q4'] as const

type PlanLine = {
  quantity: number
  quarter?: '' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
  units?: QUnits
}

export const ZERO_UNITS: QUnits = { q1: 0, q2: 0, q3: 0, q4: 0 }

/** Units per quarter for a line, or null when it isn't assigned to quarters. */
export function unitsOf(row: PlanLine): QUnits | null {
  if (row.units) return row.units
  if (row.quarter) {
    const k = row.quarter.toLowerCase() as keyof QUnits
    return { ...ZERO_UNITS, [k]: row.quantity || 0 }
  }
  return null
}

export const sumUnits = (u: QUnits) => u.q1 + u.q2 + u.q3 + u.q4

/** Set one quarter's units; quantity follows as the sum. */
export function setQuarterUnits<T extends PlanLine>(row: T, q: keyof QUnits, v: number): T {
  const units = { ...(unitsOf(row) ?? ZERO_UNITS), [q]: Math.max(0, Math.round(v || 0)) }
  return { ...row, units, quantity: sumUnits(units), quarter: '' }
}

/** Short label like "Q1 2 · Q3 4" for reports. */
export function unitsLabel(row: PlanLine): string {
  const u = unitsOf(row)
  if (!u) return '—'
  const parts = Q_KEYS.filter((k) => u[k] > 0).map((k) => `${k.toUpperCase()} ${u[k]}`)
  return parts.length ? parts.join(' · ') : '—'
}

// ── Paste from Excel ─────────────────────────────────────────────────────────

export type ParsedPlanRow = {
  customer: string
  country: string
  product: string
  price: number
  units: QUnits
  probability: number
}

const COUNTRY_ALIASES: Record<string, string> = {
  uae: 'United Arab Emirates',
  usa: 'United States',
  us: 'United States',
  uk: 'United Kingdom',
  ksa: 'Saudi Arabia',
  'south korea': 'South Korea',
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function toNumber(raw: string | undefined): number | null {
  if (raw == null) return null
  const s = raw.replace(/[$,\s₪€]/g, '').replace(/^\((.*)\)$/, '-$1')
  if (s === '' || s === '-' || s === '—') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function matchCountry(raw: string, countries: string[]): string | null {
  const key = raw.trim().toLowerCase()
  if (!key) return null
  const alias = COUNTRY_ALIASES[key]
  if (alias && countries.includes(alias)) return alias
  return countries.find((c) => c.toLowerCase() === key) ?? null
}

/** Match a pasted system name to the Settings product list (spaces/dashes ignored). */
export function matchProduct(raw: string, products: string[]): string {
  const n = norm(raw)
  if (!n) return ''
  return (
    products.find((p) => norm(p) === n) ??
    products.find((p) => norm(p).startsWith(n) || n.startsWith(norm(p))) ??
    raw.trim()
  )
}

/**
 * Parse rows copied from the sales-plan sheet. Columns, in order:
 *   Customer ("Country - Customer") | System | Unit price | Q1 | Q2 | Q3 | Q4 | … | Probability %
 * The probability is the first cell after Q4 that ends with "%". Header rows,
 * blank lines and "Total" rows are skipped.
 */
export function parsePastedPlan(
  text: string,
  products: string[],
  countries: string[],
): { rows: ParsedPlanRow[]; skipped: string[] } {
  const rows: ParsedPlanRow[] = []
  const skipped: string[] = []
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line.trim()) continue
    const c = line.split('\t').map((x) => x.trim())
    const first = (c[0] ?? '').toLowerCase()
    if (first.startsWith('total') || first === 'customer') continue
    const price = toNumber(c[2])
    if (!c[1] || price === null || price <= 0) {
      skipped.push(line.trim().slice(0, 60))
      continue
    }
    const units: QUnits = {
      q1: Math.max(0, Math.round(toNumber(c[3]) ?? 0)),
      q2: Math.max(0, Math.round(toNumber(c[4]) ?? 0)),
      q3: Math.max(0, Math.round(toNumber(c[5]) ?? 0)),
      q4: Math.max(0, Math.round(toNumber(c[6]) ?? 0)),
    }
    const pctCell = c.slice(7).find((x) => /%\s*$/.test(x))
    const probability = pctCell != null ? toNumber(pctCell.replace('%', '')) : null
    if (probability === null) {
      skipped.push(line.trim().slice(0, 60))
      continue
    }

    // "Poland - GISS" → country Poland, customer GISS (when the left side is a country).
    let customer = c[0] ?? ''
    let country = ''
    const m = customer.match(/^(.+?)\s+[-–—]\s+(.+)$/)
    if (m) {
      const ctry = matchCountry(m[1], countries)
      if (ctry) {
        country = ctry
        customer = m[2].trim()
      }
    }

    rows.push({
      customer,
      country,
      product: matchProduct(c[1], products),
      price,
      units,
      probability: Math.min(100, Math.max(0, probability)),
    })
  }
  return { rows, skipped }
}
