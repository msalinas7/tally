/**
 * Pure aggregation helpers for the V2 Status page.
 * No Supabase / React imports — fully unit-testable.
 */

// ── Status sets ───────────────────────────────────────────────────────────────

export const COMPLETE_STATUSES = new Set(['Done', 'QA Approved'])

export const IN_FLIGHT_STATUSES = new Set([
  'In progress',
  'In Code Review',
  'Merged - Ready for Build',
  'Ready For QA',
  'In QA Review',
  'QA Rejected',
])

// ── Feature group config ──────────────────────────────────────────────────────
// Keys are the display names shown in FeatureProgressCards.
// Values are epic names matched case-insensitively.

export const FEATURE_GROUPS = {
  'OTP Authentication': [
    'otp authentication',
  ],
  'Notifications Hub': [
    'notifications hub screen',
    'notifications icon in home screen',
    'read notifications',
    'update notifications',
  ],
  'Shipping Calendar': [
    'create shipment',
    'edit shipment',
    'delete shipment',
    'shipment details',
    'shipment status tags',
    'filter shipment',
    'search shipment',
    'send shipment information',
    'add loads of a shipment',
    'add or remove photos',
    'calendar visualization',
  ],
  'Content Admin': [
    'content admin features',
  ],
}

// ── Status bucket classification (for mini charts) ───────────────────────────

/**
 * Maps a canonical status to one of five chart buckets.
 * @param {string} status
 * @returns {'Complete'|'In QA'|'In development'|'Needs attention'|'Not started'}
 */
export function getStatusBucket(status) {
  if (COMPLETE_STATUSES.has(status)) return 'Complete'
  if (status === 'Ready For QA' || status === 'In QA Review') return 'In QA'
  if (
    status === 'In progress' ||
    status === 'In Code Review' ||
    status === 'Merged - Ready for Build'
  ) return 'In development'
  if (status === 'QA Rejected' || status === 'Blocked') return 'Needs attention'
  return 'Not started'
}

export const BUCKET_COLORS = {
  Complete:         '#8CC63F',   // Puzzle Grow Green
  'In QA':          '#29ABE0',   // Puzzle Signal Cyan
  'In development': '#00406C',   // Puzzle Blue
  'Needs attention':'#E05C5C',   // Red — universally understood for issues
  'Not started':    '#E1EAF0',   // Light surface tint
}

// ── Core aggregations ─────────────────────────────────────────────────────────

/**
 * Computes overall progress for an array of tasks.
 * @param {import('../queries/v2status').Task[]} tasks
 * @returns {{ pct: number, complete: number, total: number, buckets: Record<string,number> }}
 */
// Sub-statuses shown as grey breakdown rows under "In progress"
export const PIPELINE_SUB_STATUSES = [
  { key: 'In Code Review',  label: 'In Code Review' },
  { key: 'Ready For QA',    label: 'RFQA'           },
  { key: 'QA Rejected',     label: 'QA Rejected'    },
]

export function computeProgress(tasks) {
  const total = tasks.length
  if (total === 0) return { pct: 0, complete: 0, total: 0, buckets: {}, subStatuses: {} }
  const buckets = {}
  const subStatuses = {}
  for (const t of tasks) {
    const b = getStatusBucket(t.status)
    buckets[b] = (buckets[b] ?? 0) + 1
    if (PIPELINE_SUB_STATUSES.some((s) => s.key === t.status)) {
      subStatuses[t.status] = (subStatuses[t.status] ?? 0) + 1
    }
  }
  const complete = buckets['Complete'] ?? 0
  return { pct: Math.round((complete / total) * 100), complete, total, buckets, subStatuses }
}

/**
 * Groups tasks by assigned engineer and computes progress for each.
 * Tasks with no assignee are grouped under '(Unassigned)'.
 *
 * @param {import('../queries/v2status').Task[]} tasks
 * @returns {Array<{ engineer: string, engineerFirst: string, pct: number, complete: number, total: number, buckets: Object, tasks: Task[] }>}
 */
export function groupByEngineer(tasks) {
  const map = new Map()
  for (const t of tasks) {
    const key = t.engineer ?? '(Unassigned)'
    if (!map.has(key)) map.set(key, { engineer: key, engineerFirst: t.engineerFirst ?? key, tasks: [] })
    map.get(key).tasks.push(t)
  }
  return [...map.entries()]
    .map(([, entry]) => ({
      ...entry,
      ...computeProgress(entry.tasks),
    }))
    .sort((a, b) => b.pct - a.pct)
}

/**
 * Groups tasks by milestone and computes progress for each.
 * Tasks with no milestone are placed in an '(No milestone)' bucket.
 *
 * @param {import('../queries/v2status').Task[]} tasks
 * @returns {Array<{ feature: string, pct: number, complete: number, total: number, tasks: Task[] }>}
 */
export function groupByMilestone(tasks) {
  const map = new Map()
  for (const t of tasks) {
    const key = t.milestone ?? '(No milestone)'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(t)
  }
  return [...map.entries()]
    .map(([name, milestoneTasks]) => ({
      feature: name,
      ...computeProgress(milestoneTasks),
      tasks: milestoneTasks,
    }))
    .sort((a, b) => b.pct - a.pct)
}

/**
 * Groups tasks into features and computes progress for each.
 * Tasks whose epic doesn't match any feature are placed in an 'Other' bucket.
 *
 * @param {import('../queries/v2status').Task[]} tasks
 * @param {string[]} [excludeAssignees]
 * @returns {Array<{ feature: string, pct: number, complete: number, total: number, tasks: Task[] }>}
 */
export function groupByFeature(tasks, excludeAssignees = []) {
  const filtered = excludeAssignees.length
    ? tasks.filter((t) => !t.assignees.some((a) => excludeAssignees.includes(a)))
    : tasks

  return Object.entries(FEATURE_GROUPS).map(([feature, epicNames]) => {
    const epicSet = new Set(epicNames) // already lowercased in config
    const featureTasks = filtered.filter(
      (t) => t.epic != null && epicSet.has(t.epic.toLowerCase()),
    )
    return { feature, ...computeProgress(featureTasks), tasks: featureTasks }
  })
}

/**
 * Derives an epic-level status from its tasks.
 * Priority: Ready for release > In progress > Blocked > Not started
 *
 * @param {import('../queries/v2status').Task[]} epicTasks
 * @returns {'Ready for release'|'In progress'|'Blocked'|'Not started'}
 */
export function computeEpicStatus(epicTasks) {
  if (epicTasks.length === 0) return 'Not started'
  if (epicTasks.every((t) => COMPLETE_STATUSES.has(t.status))) return 'Ready for release'
  if (epicTasks.some((t) => IN_FLIGHT_STATUSES.has(t.status))) return 'In progress'
  if (epicTasks.some((t) => t.status === 'Blocked')) return 'Blocked'
  return 'Not started'
}

/**
 * Groups tasks by epic name and returns one entry per epic, sorted by:
 *   1. Status priority (In progress, Ready for release, Blocked, Not started)
 *   2. Percent complete descending
 *
 * @param {import('../queries/v2status').Task[]} tasks
 * @param {string[]} [excludeAssignees]
 * @returns {Array<{ epic: string, epicStatus: string, pct: number, complete: number, total: number, buckets: Object, tasks: Task[] }>}
 */
const MILESTONE_STATUS_MAP = {
  'In Progress':  'In progress',
  'QA Approved':  'Ready for release',
  'Done':         'Done',
  'Not Started':  'Not started',
}

export function buildEpicRows(tasks, excludeAssignees = []) {
  const filtered = excludeAssignees.length
    ? tasks.filter((t) => !t.assignees.some((a) => excludeAssignees.includes(a)))
    : tasks

  const epicMap = new Map()
  for (const t of filtered) {
    const key = t.epic ?? '(No epic)'
    if (!epicMap.has(key)) epicMap.set(key, [])
    epicMap.get(key).push(t)
  }

  const STATUS_ORDER = { 'In progress': 0, 'Ready for release': 1, Blocked: 2, 'Not started': 3, Done: 4 }

  return [...epicMap.entries()]
    .map(([epic, epicTasks]) => {
      const { pct, complete, total } = computeProgress(epicTasks)
      const milestoneStatus = epicTasks[0]?.milestoneStatus ?? null
      const epicStatus = milestoneStatus
        ? (MILESTONE_STATUS_MAP[milestoneStatus] ?? computeEpicStatus(epicTasks))
        : computeEpicStatus(epicTasks)
      const buckets = {}
      for (const t of epicTasks) {
        const b = getStatusBucket(t.status)
        buckets[b] = (buckets[b] ?? 0) + 1
      }
      return { epic, epicStatus, pct, complete, total, buckets, tasks: epicTasks }
    })
    .sort((a, b) => {
      const so = (STATUS_ORDER[a.epicStatus] ?? 99) - (STATUS_ORDER[b.epicStatus] ?? 99)
      if (so !== 0) return so
      return b.pct - a.pct
    })
}
