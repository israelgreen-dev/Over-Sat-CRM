'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import {
  EVENT_LABELS,
  NOTIFY_ROLES,
  NOTIFY_ROLE_LABELS,
  DEFAULT_NOTIFICATION_CONFIG,
  type NotificationConfig,
  type NotificationSettings,
  type NotificationMode,
  type NotifyRole,
  type NotificationEvent,
  type FollowUpSettings,
  WEEKDAY_LABELS,
} from '@/lib/notification-types'

const PROBABILITY_STAGES = ['Discovery', 'Proposal', 'Negotiation', 'Win', 'Loss']

const STAGE_ACCENTS: Record<string, string> = {
  Discovery: '#3b82f6',
  Proposal: '#f59e0b',
  Negotiation: '#f97316',
  Win: '#10b981',
  Loss: '#ef4444',
}

export default function SettingsTab({
  products,
  probabilityDefaults,
  onProductsChange,
  onProbabilityDefaultsChange,
  notificationSettings = DEFAULT_NOTIFICATION_CONFIG,
  onNotificationSettingsChange,
}: {
  products: string[]
  probabilityDefaults: Record<string, number>
  onProductsChange: (v: string[]) => void
  onProbabilityDefaultsChange: (v: Record<string, number>) => void
  notificationSettings?: NotificationConfig
  onNotificationSettingsChange?: (v: NotificationConfig) => void
}) {
  // Recipient emails per role — read-only, sourced from the Users section.
  const [roleEmails, setRoleEmails] = useState<Record<NotifyRole, string[]>>({
    admin: [],
    head_of_sales: [],
  })
  useEffect(() => {
    void (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession()
        if (!session?.access_token) return
        const res = await fetch('/api/admin/users', {
          headers: { Authorization: `Bearer ${session.access_token}` },
        })
        if (!res.ok) return
        const users = ((await res.json())?.users ?? []) as { email: string; role: string }[]
        setRoleEmails({
          admin: users
            .filter((u) => u.role === 'admin')
            .map((u) => u.email)
            .filter(Boolean),
          head_of_sales: users
            .filter((u) => u.role === 'head_of_sales')
            .map((u) => u.email)
            .filter(Boolean),
        })
      } catch {
        /* panel simply shows the generic hint */
      }
    })()
  }, [])

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-base font-bold text-gray-900">Settings</h2>
        <p className="mt-0.5 text-sm text-gray-400">
          People — including manager colors and territories — are managed in User Management
          below. Targets are managed in the Targets tab.
        </p>
      </div>

      {/* ── Probability defaults ───────────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div className="mb-1 flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
          <h3 className="text-sm font-bold text-gray-900">Default Probability % by Stage</h3>
        </div>
        <p className="mb-4 text-xs text-gray-400">
          Used for an opportunity&apos;s Probability % and Weighted Value when no probability is
          set manually on the deal.
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {PROBABILITY_STAGES.map((stage) => (
            <div key={stage} className="rounded-xl bg-gray-50 p-3">
              <div className="mb-1.5 flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: STAGE_ACCENTS[stage] }}
                />
                <span className="text-xs font-semibold text-gray-700">{stage}</span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="0"
                  max="100"
                  className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm font-semibold tabular-nums text-gray-900 focus:border-blue-400 focus:outline-none"
                  value={probabilityDefaults[stage] ?? 0}
                  onChange={(e) => {
                    const v = Math.min(100, Math.max(0, Number(e.target.value) || 0))
                    onProbabilityDefaultsChange({ ...probabilityDefaults, [stage]: v })
                  }}
                />
                <span className="text-xs text-gray-400">%</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Email notifications — independent per role ─────────────────────── */}
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
        <div className="mb-1 flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
          <h3 className="text-sm font-bold text-gray-900">Email Notifications</h3>
        </div>
        <p className="mb-4 text-xs text-gray-400">
          Admin and Head of Sales are configured separately — each group has its own delivery
          schedule and event selection, sent to every user of that role. Sending requires the
          SMTP settings to be configured on the server (see the deployment notes).
        </p>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {NOTIFY_ROLES.map((role) => (
            <RoleNotificationPanel
              key={role}
              role={role}
              settings={notificationSettings[role]}
              recipients={roleEmails[role]}
              onChange={(v) =>
                onNotificationSettingsChange?.({ ...notificationSettings, [role]: v })
              }
            />
          ))}
        </div>

        {/* Follow-up reminders — who is emailed about due follow-ups, and when */}
        <FollowUpReminderPanel
          settings={notificationSettings.followUps}
          onChange={(followUps) =>
            onNotificationSettingsChange?.({ ...notificationSettings, followUps })
          }
        />
      </div>

      {/* ── Products ───────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <ListEditor
          title="Products"
          description="Values shown in the Product dropdown on opportunity forms."
          items={products}
          onChange={onProductsChange}
          placeholder="e.g. Falcon9"
          accent="#8b5cf6"
        />
      </div>
    </div>
  )
}

// One role's notification configuration (Admin / Head of Sales).
function RoleNotificationPanel({
  role,
  settings,
  recipients,
  onChange,
}: {
  role: NotifyRole
  settings: NotificationSettings
  /** Read-only — the emails of every user with this role (Users section). */
  recipients: string[]
  onChange: (v: NotificationSettings) => void
}) {
  const accent = role === 'admin' ? 'bg-purple-500' : 'bg-slate-600'
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${accent}`} />
        <h4 className="text-sm font-bold text-gray-900">{NOTIFY_ROLE_LABELS[role]}</h4>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2">
          <span
            className={`text-xs font-semibold ${settings.enabled ? 'text-emerald-600' : 'text-gray-400'}`}
          >
            {settings.enabled ? 'Enabled' : 'Disabled'}
          </span>
          <button
            type="button"
            onClick={() => onChange({ ...settings, enabled: !settings.enabled })}
            className={`relative h-6 w-11 rounded-full transition-colors ${settings.enabled ? 'bg-emerald-500' : 'bg-gray-200'}`}
            title={
              settings.enabled
                ? `Turn ${NOTIFY_ROLE_LABELS[role]} notifications off`
                : `Turn ${NOTIFY_ROLE_LABELS[role]} notifications on`
            }
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${settings.enabled ? 'left-[22px]' : 'left-0.5'}`}
            />
          </button>
        </label>
      </div>

      <div className={settings.enabled ? '' : 'pointer-events-none opacity-40'}>
        {/* Delivery mode */}
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-400">
          Delivery
        </p>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(
            [
              ['instant', 'On every event'],
              ['daily', 'Daily'],
              ['weekly', 'Weekly (Mon)'],
              ['monthly', 'Monthly (1st)'],
            ] as [NotificationMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChange({ ...settings, mode })}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                settings.mode === mode
                  ? 'bg-rose-500 text-white'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Event toggles — grouped by object (Lead / Opportunity) */}
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-400">
          Notify about
        </p>
        <div className="space-y-2">
          {(
            [
              ['Lead', ['lead_created', 'lead_updated', 'lead_deleted']],
              ['Opportunity', ['opp_created', 'opp_updated', 'opp_deleted']],
            ] as [string, NotificationEvent[]][]
          ).map(([group, events]) => (
            <div key={group} className="rounded-lg border border-gray-100 bg-white p-2.5">
              <p className="mb-1.5 text-xs font-bold text-gray-700">{group}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {events.map((ev) => {
                  const on = settings.events?.[ev] !== false
                  const action = ev.endsWith('_created')
                    ? 'Creation'
                    : ev.endsWith('_updated')
                      ? 'Update'
                      : 'Deletion'
                  return (
                    <label
                      key={ev}
                      title={EVENT_LABELS[ev]}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-gray-50 px-2 py-1.5 border border-gray-100"
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          onChange({ ...settings, events: { ...settings.events, [ev]: !on } })
                        }
                        className="h-4 w-4 rounded border-gray-300 text-rose-500 focus:ring-rose-400"
                      />
                      <span className="text-xs text-gray-700">{action}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Recipients — read-only, sourced from the Users section */}
        <p className="mb-1.5 mt-3 text-xs font-semibold uppercase tracking-wider text-gray-400">
          Send to
        </p>
        {recipients.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {recipients.map((email) => (
              <span
                key={email}
                className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700"
              >
                {email}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-400">No {NOTIFY_ROLE_LABELS[role]} users found.</p>
        )}
        <p className="mt-1 text-[11px] text-gray-400">
          Automatic — every {NOTIFY_ROLE_LABELS[role]} user. Manage the list in the Users
          section below.
        </p>
      </div>
    </div>
  )
}

function ListEditor({
  title,
  description,
  items,
  onChange,
  placeholder,
  accent,
  itemColors,
  onItemColorChange,
  itemTerritories,
  onItemTerritoryChange,
}: {
  title: string
  description: string
  items: string[]
  onChange: (v: string[]) => void
  placeholder: string
  accent: string
  itemColors?: Record<string, string>
  onItemColorChange?: (item: string, color: string) => void
  itemTerritories?: Record<string, string>
  onItemTerritoryChange?: (item: string, territory: string) => void
}) {
  const [newItem, setNewItem] = useState('')
  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [editingVal, setEditingVal] = useState('')
  // Direction the next click of the sort button will apply (toggles each click).
  const [sortAsc, setSortAsc] = useState(true)

  function add() {
    const val = newItem.trim()
    if (!val || items.map((i) => i.toLowerCase()).includes(val.toLowerCase())) return
    onChange([...items, val])
    setNewItem('')
  }

  function move(idx: number, dir: -1 | 1) {
    const target = idx + dir
    if (target < 0 || target >= items.length) return
    const next = [...items]
    ;[next[idx], next[target]] = [next[target], next[idx]]
    onChange(next)
  }

  function toggleSort() {
    onChange([...items].sort((a, b) => (sortAsc ? a.localeCompare(b) : b.localeCompare(a))))
    setSortAsc((v) => !v)
  }

  function remove(idx: number) {
    onChange(items.filter((_, i) => i !== idx))
    if (editingIdx === idx) setEditingIdx(null)
  }

  function startEdit(idx: number) {
    setEditingIdx(idx)
    setEditingVal(items[idx])
  }

  function commitEdit() {
    if (editingIdx === null) return
    const val = editingVal.trim()
    if (!val) {
      setEditingIdx(null)
      return
    }
    const updated = items.map((item, i) => (i === editingIdx ? val : item))
    onChange(updated)
    setEditingIdx(null)
  }

  function cancelEdit() {
    setEditingIdx(null)
  }

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
      {/* Header */}
      <div className="mb-1 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: accent }} />
        <h3 className="text-sm font-bold text-gray-900">{title}</h3>
        {items.length > 1 && (
          <button
            onClick={toggleSort}
            title={sortAsc ? 'Sort A–Z' : 'Sort Z–A'}
            className="ml-auto flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
          >
            <svg
              className="h-3.5 w-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              {sortAsc ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 4h13M3 8h9M3 12h5m4 6l3 3m0 0l3-3m-3 3V4"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 4h5M3 8h9M3 12h13m4-8l3-3m0 0l3 3m-3-3v18"
                />
              )}
            </svg>
            {sortAsc ? 'A–Z' : 'Z–A'}
          </button>
        )}
        <span
          className={`${items.length > 1 ? '' : 'ml-auto'} rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500`}
        >
          {items.length}
        </span>
      </div>
      <p className="mb-4 text-xs text-gray-400">{description}</p>

      {/* List */}
      <ul className="mb-4 space-y-1.5">
        {items.length === 0 && (
          <li className="rounded-xl bg-gray-50 px-3 py-3 text-center text-xs text-gray-400">
            No items yet.
          </li>
        )}
        {items.map((item, idx) => (
          <li key={idx} className="rounded-xl bg-gray-50 px-3 py-2">
            <div className="flex items-center gap-2">
              {/* Index badge — uses the item's own color when colors are enabled */}
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                style={{ backgroundColor: itemColors?.[item] ?? accent }}
              >
                {idx + 1}
              </span>

              {editingIdx === idx ? (
                /* ── Edit mode ─────────────────────────────────────────── */
                <>
                  <input
                    autoFocus
                    className="flex-1 rounded-lg border border-blue-300 bg-white px-2 py-1 text-sm text-gray-900 focus:outline-none"
                    value={editingVal}
                    onChange={(e) => setEditingVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitEdit()
                      if (e.key === 'Escape') cancelEdit()
                    }}
                  />
                  {/* Save */}
                  <button
                    onClick={commitEdit}
                    className="rounded-lg p-1 text-green-500 transition-colors hover:bg-green-50"
                    title="Save"
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2.5}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </button>
                  {/* Cancel */}
                  <button
                    onClick={cancelEdit}
                    className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100"
                    title="Cancel"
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
                        d="M6 18L18 6M6 6l12 12"
                      />
                    </svg>
                  </button>
                </>
              ) : (
                /* ── Read mode ─────────────────────────────────────────── */
                <>
                  <span className="flex-1 text-sm font-medium text-gray-900">{item}</span>
                  {/* Reorder up / down */}
                  <div className="flex shrink-0 flex-col">
                    <button
                      onClick={() => move(idx, -1)}
                      disabled={idx === 0}
                      className="rounded p-0.5 text-gray-300 transition-colors hover:bg-gray-200 hover:text-gray-600 disabled:opacity-30 disabled:hover:bg-transparent"
                      title="Move up"
                    >
                      <svg
                        className="h-3.5 w-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2.5}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
                      </svg>
                    </button>
                    <button
                      onClick={() => move(idx, 1)}
                      disabled={idx === items.length - 1}
                      className="rounded p-0.5 text-gray-300 transition-colors hover:bg-gray-200 hover:text-gray-600 disabled:opacity-30 disabled:hover:bg-transparent"
                      title="Move down"
                    >
                      <svg
                        className="h-3.5 w-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2.5}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                  </div>
                  {/* Color picker */}
                  {itemColors && onItemColorChange && (
                    <label
                      className="relative h-6 w-6 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-gray-200 transition-transform hover:scale-110"
                      style={{ backgroundColor: itemColors[item] ?? accent }}
                      title={`Change color for ${item}`}
                    >
                      <input
                        type="color"
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        value={itemColors[item] ?? accent}
                        onChange={(e) => onItemColorChange(item, e.target.value)}
                      />
                    </label>
                  )}
                  {/* Edit */}
                  <button
                    onClick={() => startEdit(idx)}
                    className="rounded-lg p-1 text-gray-300 transition-colors hover:bg-blue-50 hover:text-blue-500"
                    title={`Edit ${item}`}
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
                        d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 012.828 2.828L11.828 15.828a2 2 0 01-1.414.586H8v-2.414a2 2 0 01.586-1.414z"
                      />
                    </svg>
                  </button>
                  {/* Remove — trash icon, consistent with row deletes everywhere */}
                  <button
                    onClick={() => remove(idx)}
                    className="rounded-lg p-1 text-gray-300 transition-colors hover:bg-red-50 hover:text-red-500"
                    title={`Delete ${item}`}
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
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </>
              )}
            </div>

            {/* Territory — free text, only when enabled (Sales Managers) */}
            {itemTerritories && onItemTerritoryChange && editingIdx !== idx && (
              <div className="mt-2 flex items-center gap-2 pl-8">
                <svg
                  className="h-3.5 w-3.5 shrink-0 text-gray-300"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                </svg>
                <input
                  type="text"
                  placeholder="Territory (e.g. EMEA, West Coast)…"
                  value={itemTerritories[item] ?? ''}
                  onChange={(e) => onItemTerritoryChange(item, e.target.value)}
                  className="flex-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 placeholder-gray-400 focus:border-blue-400 focus:outline-none transition-colors"
                />
              </div>
            )}
          </li>
        ))}
      </ul>

      {/* Add row */}
      <div className="flex gap-2">
        <input
          className="flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-400 focus:bg-white focus:outline-none transition-colors"
          placeholder={placeholder}
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button
          onClick={add}
          disabled={!newItem.trim()}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-40"
          style={{ backgroundColor: accent }}
        >
          + Add
        </button>
      </div>
    </div>
  )
}

// Follow-up reminder configuration — who is emailed about due follow-ups,
// how far ahead reminders start, and whether overdue items repeat daily.
function FollowUpReminderPanel({
  settings,
  onChange,
}: {
  settings: FollowUpSettings
  onChange: (v: FollowUpSettings) => void
}) {
  const Toggle = ({
    checked,
    onToggle,
    label,
    hint,
  }: {
    checked: boolean
    onToggle: () => void
    label: string
    hint: string
  }) => (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-gray-100 bg-white px-3 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-rose-500 focus:ring-rose-400"
      />
      <span>
        <span className="block text-xs font-semibold text-gray-700">{label}</span>
        <span className="block text-[11px] text-gray-400">{hint}</span>
      </span>
    </label>
  )

  return (
    <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50/50 p-4">
      <div className="mb-1 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        <h4 className="text-sm font-bold text-gray-900">Follow-up Reminders</h4>
      </div>
      <p className="mb-3 text-xs text-gray-400">
        Emails about leads and opportunities whose follow-up date is due. Sent at 08:00
        Israel time on the days selected below; recipients derive from user accounts.
      </p>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
        <Toggle
          checked={settings.owners}
          onToggle={() => onChange({ ...settings, owners: !settings.owners })}
          label="Record owners"
          hint="Each Sales Manager gets their own due follow-ups"
        />
        <Toggle
          checked={settings.admin}
          onToggle={() => onChange({ ...settings, admin: !settings.admin })}
          label="Admin — team summary"
          hint="All due follow-ups across the team, grouped by owner"
        />
        <Toggle
          checked={settings.head_of_sales}
          onToggle={() => onChange({ ...settings, head_of_sales: !settings.head_of_sales })}
          label="Head of Sales — team summary"
          hint="All due follow-ups across the team, grouped by owner"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
          Start reminding
          <select
            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs font-medium text-gray-900 focus:border-blue-400 focus:outline-none"
            value={settings.remindDaysBefore}
            onChange={(e) => onChange({ ...settings, remindDaysBefore: Number(e.target.value) })}
          >
            <option value={0}>On the due date</option>
            <option value={1}>1 day before</option>
            <option value={3}>3 days before</option>
            <option value={7}>1 week before</option>
          </select>
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-700">
          <input
            type="checkbox"
            checked={settings.overdueDaily}
            onChange={() => onChange({ ...settings, overdueDaily: !settings.overdueDaily })}
            className="h-4 w-4 rounded border-gray-300 text-rose-500 focus:ring-rose-400"
          />
          Keep reminding while overdue (on each send day)
        </label>
      </div>

      <div className="mt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-gray-700">Send on</span>
          {WEEKDAY_LABELS.map((label, day) => {
            const on = (settings.sendDays ?? []).includes(day)
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    ...settings,
                    sendDays: on
                      ? settings.sendDays.filter((d) => d !== day)
                      : [...settings.sendDays, day].sort((a, b) => a - b),
                  })
                }
                className={`w-11 rounded-full border py-1 text-xs font-semibold transition-colors ${
                  on
                    ? 'border-amber-400 bg-amber-50 text-amber-700'
                    : 'border-gray-200 bg-white text-gray-400 hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            )
          })}
          <span className="ml-1 flex gap-1">
            <button
              type="button"
              onClick={() => onChange({ ...settings, sendDays: [0, 1, 2, 3, 4] })}
              className="rounded-full px-2 py-1 text-[11px] font-medium text-gray-500 hover:bg-gray-100"
            >
              Sun–Thu
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, sendDays: [0, 1, 2, 3, 4, 5, 6] })}
              className="rounded-full px-2 py-1 text-[11px] font-medium text-gray-500 hover:bg-gray-100"
            >
              Every day
            </button>
          </span>
        </div>
        <p className="mt-1 text-[11px] text-gray-400">
          {(settings.sendDays ?? []).length === 0
            ? '⚠ No days selected — no reminder emails will be sent.'
            : 'Follow-ups that fall due on a day off are included in the next send day’s email.'}
        </p>
      </div>
    </div>
  )
}
