/**
 * /api/notifications/digest — summary emails (daily / weekly / monthly).
 *
 * Invoked once a day by Vercel Cron (see vercel.json). Admin and Head of
 * Sales each have their own configuration, so each role group is evaluated
 * independently — its own cadence, its own event filter, its own digest:
 *   daily   → every run (last 24 h of activity)
 *   weekly  → Mondays   (last 7 days)
 *   monthly → the 1st   (previous calendar month)
 *
 * Auth: Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" when the
 * CRON_SECRET env var is set. An admin bearer token also works, so the
 * digest can be triggered manually for testing (manual runs skip the
 * is-it-due check).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/api-auth'
import { sendMail, emailShell, mailerConfigured } from '@/lib/mailer'
import { serviceClient, resolveRecipientsByRole } from '@/lib/recipients'
import {
  EVENT_LABELS,
  NOTIFY_ROLES,
  normalizeNotificationConfig,
  type FollowUpSettings,
  type NotificationEvent,
  type NotificationSettings,
  type NotifyRole,
} from '@/lib/notification-types'

type AuditRow = {
  action: string
  changed_by: string | null
  changed_at: string
  changes: Record<string, { old: unknown; new: unknown }>
}

const ACTION_TO_EVENT: Record<string, { lead: NotificationEvent; opp: NotificationEvent }> = {
  INSERT: { lead: 'lead_created', opp: 'opp_created' },
  UPDATE: { lead: 'lead_updated', opp: 'opp_updated' },
  DELETE: { lead: 'lead_deleted', opp: 'opp_deleted' },
}

function entryName(row: AuditRow, key: 'name' | 'account'): string {
  const c = row.changes ?? {}
  return String(c[key]?.new ?? c[key]?.old ?? (c[`_${key}`] as unknown) ?? '') || '—'
}

function isDue(mode: NotificationSettings['mode'], now: Date): boolean {
  return (
    mode === 'daily' ||
    (mode === 'weekly' && now.getUTCDay() === 1) ||
    (mode === 'monthly' && now.getUTCDate() === 1)
  )
}

function windowStart(mode: NotificationSettings['mode'], now: Date): Date {
  const since = new Date(now)
  if (mode === 'daily') since.setUTCDate(now.getUTCDate() - 1)
  if (mode === 'weekly') since.setUTCDate(now.getUTCDate() - 7)
  if (mode === 'monthly') since.setUTCMonth(now.getUTCMonth() - 1)
  return since
}

export async function GET(req: NextRequest) {
  // Auth: cron secret, or an admin bearer token for manual runs.
  const auth = req.headers.get('Authorization') ?? ''
  const cronOk = !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`
  if (!cronOk) {
    const { user, error } = await requireAdmin(req)
    if (error || !user)
      return NextResponse.json({ error: error ?? 'Unauthorized' }, { status: 401 })
  }

  const sb = serviceClient()
  const { data: settingsRow } = await sb
    .from('crm_settings')
    .select('notification_settings')
    .eq('id', 1)
    .single()
  const config = normalizeNotificationConfig(settingsRow?.notification_settings)

  if (!mailerConfigured())
    return NextResponse.json({ sent: false, reason: 'smtp-not-configured' })

  const now = new Date()
  const byRole = await resolveRecipientsByRole(sb)
  const results: Record<string, unknown> = {}

  for (const role of NOTIFY_ROLES) {
    const c = config[role]
    if (!c.enabled || c.mode === 'instant') {
      results[role] = 'not-digest'
      continue
    }
    if (cronOk && !isDue(c.mode, now)) {
      results[role] = 'not-due'
      continue
    }
    const recipients = byRole[role as NotifyRole]
    if (recipients.length === 0) {
      results[role] = 'no-recipients'
      continue
    }

    const since = windowStart(c.mode, now)
    const [oppAudit, leadAudit] = await Promise.all([
      sb
        .from('opportunity_audit')
        .select('action, changed_by, changed_at, changes')
        .gte('changed_at', since.toISOString())
        .order('changed_at', { ascending: false })
        .limit(500),
      sb
        .from('lead_audit')
        .select('action, changed_by, changed_at, changes')
        .gte('changed_at', since.toISOString())
        .order('changed_at', { ascending: false })
        .limit(500),
    ])

    const sections: string[] = []
    let total = 0

    function section(
      title: string,
      rows: AuditRow[],
      kind: 'lead' | 'opp',
      nameKey: 'name' | 'account',
    ) {
      const included = rows.filter((r) => c.events[ACTION_TO_EVENT[r.action]?.[kind]] !== false)
      if (included.length === 0) return
      total += included.length
      const items = included
        .slice(0, 30)
        .map(
          (r) =>
            `<li><strong>${EVENT_LABELS[ACTION_TO_EVENT[r.action][kind]]}</strong> — ${entryName(r, nameKey)}
          <span style="color:#9ca3af">(${r.changed_by ?? 'unknown'}, ${new Date(r.changed_at).toUTCString().slice(0, 22)})</span></li>`,
        )
        .join('')
      sections.push(
        `<h3 style="margin:12px 0 4px;font-size:14px">${title} (${included.length})</h3><ul style="margin:0;padding-left:18px">${items}${included.length > 30 ? '<li>…and more</li>' : ''}</ul>`,
      )
    }

    section('Leads', (leadAudit.data ?? []) as AuditRow[], 'lead', 'account')
    section('Opportunities', (oppAudit.data ?? []) as AuditRow[], 'opp', 'name')

    if (total === 0) {
      results[role] = 'no-activity'
      continue
    }

    const period = c.mode === 'daily' ? 'Daily' : c.mode === 'weekly' ? 'Weekly' : 'Monthly'
    const body = emailShell(
      `${period} summary · ${total} change${total !== 1 ? 's' : ''}`,
      sections.join('') +
        `<p style="margin-top:12px"><a href="https://over-sat-crm.com" style="color:#f97316">Open the CRM →</a></p>`,
    )

    try {
      const sent = await sendMail(
        recipients,
        `[Over-Sat CRM] ${period} summary — ${total} change${total !== 1 ? 's' : ''}`,
        body,
      )
      results[role] = sent ? `sent:${total}` : 'send-skipped'
    } catch (e) {
      results[role] = e instanceof Error ? e.message : 'send-failed'
    }
  }

  // ── Follow-up reminders (configured in Settings → Follow-up Reminders) ───
  // Owners get their own due list; Admin / Head of Sales can additionally
  // receive a team-wide summary. Window and overdue behavior come from the
  // stored followUps settings.
  // Only on the weekdays selected in Settings (Israel time). Manual admin
  // runs skip the weekday check, like the digests above.
  const fu = config.followUps
  results.follow_up_reminders = !(fu.owners || fu.admin || fu.head_of_sales)
    ? 'disabled'
    : cronOk && !fu.sendDays.includes(israelWeekday(now))
      ? 'not-a-send-day'
      : await sendFollowUpReminders(sb, now, fu)

  return NextResponse.json({ results })
}

/** 0 = Sunday … 6 = Saturday, in Israel time. */
function israelWeekday(d: Date): number {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' })
    .format(d)
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd)
}

/**
 * Earliest due date to include when overdue reminders are off: the day after
 * the previous send day, so items that fell due on skipped days (e.g. over
 * the weekend) still get one reminder on the next send day.
 */
function firstUncoveredISO(now: Date, sendDays: number[]): string {
  const d = new Date(now)
  for (let i = 1; i <= 7; i++) {
    d.setUTCDate(d.getUTCDate() - 1)
    if (sendDays.includes(israelWeekday(d))) break
  }
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

async function sendFollowUpReminders(
  sb: ReturnType<typeof serviceClient>,
  now: Date,
  fu: FollowUpSettings,
): Promise<Record<string, string> | string> {
  const todayISO = now.toISOString().slice(0, 10)
  // Reminder window: up to remindDaysBefore ahead; overdue items are included
  // only while overdueDaily is on (off = stop reminding once the date passed).
  const maxDate = new Date(now)
  maxDate.setUTCDate(maxDate.getUTCDate() + Math.max(0, fu.remindDaysBefore || 0))
  const maxISO = maxDate.toISOString().slice(0, 10)
  let leadsQuery = sb
    .from('leads')
    .select('account, owner, follow_up_at, status')
    .lte('follow_up_at', maxISO)
    .limit(500)
  let oppsQuery = sb
    .from('opportunities')
    .select('name, customer_name, owner, follow_up_at, stage')
    .lte('follow_up_at', maxISO)
    .limit(500)
  if (!fu.overdueDaily) {
    const fromISO = fu.sendDays.length ? firstUncoveredISO(now, fu.sendDays) : todayISO
    leadsQuery = leadsQuery.gte('follow_up_at', fromISO < todayISO ? fromISO : todayISO)
    oppsQuery = oppsQuery.gte('follow_up_at', fromISO < todayISO ? fromISO : todayISO)
  }
  const [dueLeads, dueOpps] = await Promise.all([leadsQuery, oppsQuery])
  // Migration 017 not applied yet → the column doesn't exist; stay dormant.
  if (dueLeads.error || dueOpps.error)
    return (dueLeads.error ?? dueOpps.error)!.message

  type DueItem = { kind: 'Lead' | 'Opportunity'; name: string; date: string }
  const byOwner = new Map<string, DueItem[]>()
  const add = (owner: string | null, item: DueItem) => {
    if (!owner) return
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), item])
  }
  for (const l of dueLeads.data ?? []) {
    if (['Dropped', 'Converted'].includes(l.status ?? 'New')) continue
    add(l.owner, { kind: 'Lead', name: l.account ?? '—', date: l.follow_up_at })
  }
  for (const o of dueOpps.data ?? []) {
    if (['Win', 'Loss'].includes(o.stage ?? '')) continue
    add(o.owner, {
      kind: 'Opportunity',
      name: `${o.name ?? '—'}${o.customer_name ? ` (${o.customer_name})` : ''}`,
      date: o.follow_up_at,
    })
  }
  if (byOwner.size === 0) return 'none-due'

  // Resolve owner display names to account emails (app_metadata.name).
  const { data: usersData, error: usersError } = await sb.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  })
  if (usersError) return usersError.message
  const emailByName = new Map<string, string>()
  for (const u of usersData.users) {
    const name = (u.app_metadata?.name as string) ?? (u.user_metadata?.name as string) ?? ''
    if (name && u.email) emailByName.set(name, u.email)
  }

  // "3 days overdue" / "due today" / "due in 2 days" with matching color.
  function whenLabel(date: string): string {
    const days = Math.round(
      (new Date(todayISO).getTime() - new Date(date).getTime()) / 86_400_000,
    )
    if (days > 0)
      return `<span style="color:#dc2626;font-weight:bold">${days} day${days !== 1 ? 's' : ''} overdue</span>`
    if (days === 0) return `<span style="color:#d97706;font-weight:bold">due today</span>`
    return `<span style="color:#6b7280">due in ${-days} day${days !== -1 ? 's' : ''}</span>`
  }
  const itemRows = (items: { kind: string; name: string; date: string }[]) =>
    items
      .slice(0, 30)
      .map((i) => `<li><strong>${esc(i.kind)}</strong> — ${esc(i.name)} · ${whenLabel(i.date)}</li>`)
      .join('') + (items.length > 30 ? '<li>…and more</li>' : '')

  const outcome: Record<string, string> = {}

  // Personal reminder to each record owner.
  if (fu.owners) {
    for (const [owner, items] of byOwner) {
      const email = emailByName.get(owner)
      if (!email) {
        outcome[owner] = 'no-account-email'
        continue
      }
      items.sort((a, b) => a.date.localeCompare(b.date))
      const overdueCount = items.filter((i) => i.date < todayISO).length
      const body = emailShell(
        `You have ${items.length} follow-up${items.length !== 1 ? 's' : ''} due`,
        `<p style="margin:0 0 8px">Hi ${esc(owner)}, these need your attention:</p>
         <ul style="margin:0;padding-left:18px">${itemRows(items)}</ul>
         <p style="margin-top:12px"><a href="https://over-sat-crm.com" style="color:#f97316">Open the CRM →</a></p>
         <p style="margin-top:8px;color:#9ca3af;font-size:12px">Reminder settings are managed in Settings → Email Notifications.</p>`,
      )
      try {
        const sent = await sendMail(
          [email],
          `[Over-Sat CRM] ${items.length} follow-up${items.length !== 1 ? 's' : ''} due${overdueCount > 0 ? ` (${overdueCount} overdue)` : ''}`,
          body,
        )
        outcome[owner] = sent ? `sent:${items.length}` : 'send-skipped'
      } catch (e) {
        outcome[owner] = e instanceof Error ? e.message : 'send-failed'
      }
    }
  }

  // Team-wide summary for Admin / Head of Sales, when enabled per role.
  const teamRoles = (['admin', 'head_of_sales'] as const).filter((r) => fu[r])
  if (teamRoles.length > 0) {
    const byRole = await resolveRecipientsByRole(sb)
    const owners = [...byOwner.keys()].sort()
    const total = [...byOwner.values()].reduce((s, v) => s + v.length, 0)
    const sections = owners
      .map((owner) => {
        const items = [...byOwner.get(owner)!].sort((a, b) => a.date.localeCompare(b.date))
        return `<h3 style="margin:12px 0 4px;font-size:14px">${esc(owner)} (${items.length})</h3>
                <ul style="margin:0;padding-left:18px">${itemRows(items)}</ul>`
      })
      .join('')
    const body = emailShell(
      `Team follow-ups due · ${total}`,
      sections +
        `<p style="margin-top:12px"><a href="https://over-sat-crm.com" style="color:#f97316">Open the CRM →</a></p>`,
    )
    for (const role of teamRoles) {
      const recipients = byRole[role]
      if (recipients.length === 0) {
        outcome[`team:${role}`] = 'no-recipients'
        continue
      }
      try {
        const sent = await sendMail(
          recipients,
          `[Over-Sat CRM] Team follow-ups due — ${total}`,
          body,
        )
        outcome[`team:${role}`] = sent ? `sent:${total}` : 'send-skipped'
      } catch (e) {
        outcome[`team:${role}`] = e instanceof Error ? e.message : 'send-failed'
      }
    }
  }
  return outcome
}
