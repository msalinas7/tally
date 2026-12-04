import { supabase } from '../supabase'

// ── Role classification helpers (shared with BudgetTracker + Dashboard) ───────

const DEV_ROLE_PATTERNS = ['developer', 'mobile', 'fullstack', 'backend', 'frontend']
export const isDevRole = (resource) => {
  const r = (resource ?? '').toLowerCase()
  return DEV_ROLE_PATTERNS.some((k) => r.includes(k)) && !r.includes('qa')
}

const FIXED_ROLE_PATTERNS = ['product manager', 'project manager', 'qa engineer', 'ui/ux', 'uiux', 'ux engineer', 'ux designer']
export const isFixedRole = (resource) => {
  const r = (resource ?? '').toLowerCase()
  return FIXED_ROLE_PATTERNS.some((k) => r.includes(k))
}

/** Count Mon–Fri working days between two dates (inclusive). */
export function countWorkingDays(start, end) {
  if (!start || !end || start > end) return 0
  let count = 0
  const cur = new Date(start)
  cur.setHours(0, 0, 0, 0)
  const to = new Date(end)
  to.setHours(0, 0, 0, 0)
  while (cur <= to) {
    const d = cur.getDay()
    if (d !== 0 && d !== 6) count++
    cur.setDate(cur.getDate() + 1)
  }
  return count
}

/**
 * Merges baseline rows with actual hours using the three-way classification:
 *   dev roles   → task_events hours (via engineer junction table)
 *   fixed roles → daily burn (elapsed working days / total release days × allocated hours)
 *   other roles → pm_hours entries
 *
 * Returns { totalBudget, totalActual, burnPct, rows }
 */
export function computeBudgetMerge({ baseline, devHours, pmHours, engineerRoles, release, people = [] }) {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const releaseStart = release?.start_date ? new Date(release.start_date + 'T00:00:00') : null
  const releaseEnd   = release?.planned_delivery_date ? new Date(release.planned_delivery_date + 'T00:00:00') : null
  const totalReleaseDays   = releaseStart && releaseEnd ? countWorkingDays(releaseStart, releaseEnd) : 0
  const elapsedReleaseDays = releaseStart ? countWorkingDays(releaseStart, today < releaseStart ? releaseStart : today) : 0

  // Build people_id → baseline_id map
  // Priority 1: explicit junction-table assignments
  // Priority 2: people_id set directly on a dev baseline row (auto-fallback)
  const peopleToBaseline = {}
  for (const er of (engineerRoles ?? [])) {
    peopleToBaseline[er.people_id] = er.baseline_id
  }
  for (const row of (baseline ?? [])) {
    if (isDevRole(row.resource) && row.people_id != null && peopleToBaseline[row.people_id] == null) {
      peopleToBaseline[row.people_id] = row.id
    }
  }
  // Priority 3: match person.role to baseline resource name
  const devBaselineRows = (baseline ?? []).filter((r) => isDevRole(r.resource))
  for (const person of people) {
    if (person.id == null || peopleToBaseline[person.id] != null) continue
    const personRole = (person.role ?? '').toLowerCase().trim()
    if (!personRole) continue
    const match =
      devBaselineRows.find((r) => r.resource.toLowerCase() === personRole) ??
      devBaselineRows.find((r) => {
        const res = r.resource.toLowerCase()
        return res.includes(personRole) || personRole.includes(res)
      })
    if (match) peopleToBaseline[person.id] = match.id
  }

  // Accumulate dev hours by baseline_id
  const actualByBaselineId = {}
  for (const row of (devHours ?? [])) {
    const pid = row.assigned_to_id
    const bId = pid != null ? peopleToBaseline[pid] : null
    if (bId != null) {
      if (!actualByBaselineId[bId]) actualByBaselineId[bId] = 0
      actualByBaselineId[bId] += Number(row.hours_logged ?? 0)
    }
  }

  // Accumulate pm_hours by resource name
  const actualByName = {}
  for (const row of (pmHours ?? [])) {
    const name = row.resource
    if (!actualByName[name]) actualByName[name] = { hours: 0, cost: 0 }
    actualByName[name].hours += Number(row.hours_logged ?? 0)
    actualByName[name].cost  += Number(row.actual_cost  ?? 0)
  }

  const rows = (baseline ?? []).map((row) => {
    let actualHours = 0
    let actualCost  = 0

    if (isDevRole(row.resource)) {
      actualHours = actualByBaselineId[row.id] ?? 0
      actualCost  = actualHours * Number(row.hourly_rate)
    } else if (isFixedRole(row.resource)) {
      const dailyRate = totalReleaseDays > 0 ? Number(row.allocated_hours) / totalReleaseDays : 0
      actualHours = parseFloat((dailyRate * elapsedReleaseDays).toFixed(2))
      actualCost  = actualHours * Number(row.hourly_rate)
    } else {
      const actual = actualByName[row.resource]
      actualHours  = actual?.hours ?? 0
      actualCost   = actual?.cost  ?? 0
    }

    return { ...row, actualHours, actualCost }
  })

  const totalBudget = rows.reduce((s, r) => s + Number(r.budgeted_cost ?? 0), 0)
  const totalActual = rows.reduce((s, r) => s + r.actualCost, 0)
  const burnPct = totalBudget > 0 ? Math.round((totalActual / totalBudget) * 100) : null

  return { totalBudget, totalActual, burnPct, rows }
}

export async function fetchReleases() {
  return supabase
    .from('releases')
    .select('id, version_name, start_date, planned_delivery_date')
    .order('id', { ascending: true })
}

export async function fetchBudgetBaseline(releaseId) {
  return supabase
    .from('budget_baseline')
    .select('id, release_id, resource, role, hourly_rate, allocated_hours, budgeted_cost, notes, people_id')
    .eq('release_id', releaseId)
    .order('resource', { ascending: true })
}

export async function fetchPeople() {
  return supabase
    .from('people')
    .select('id, name, role')
    .not('name', 'is', null)
    .order('name', { ascending: true })
}

// Derived dev hours from task_events (In Progress → Ready for QA spans)
// Filtered by product_version which matches release version_name
export async function fetchDevHours(productVersion) {
  let q = supabase
    .from('dev_hours_by_epic')
    .select('assigned_to_id, resource, epic_name, milestone_name, product_version, task_id, task_name, hours_logged, in_progress_at, ready_for_qa_at')
  if (productVersion) q = q.eq('product_version', productVersion)
  return q
}

// PM/QA standard hours
export async function fetchPmHours(releaseId) {
  return supabase
    .from('pm_hours')
    .select('*')
    .eq('release_id', releaseId)
    .order('week_ending', { ascending: true })
}

export async function insertBaselineRow(row) {
  return supabase.from('budget_baseline').insert([{
    release_id: row.release_id,
    resource: row.resource,
    role: row.role || null,
    hourly_rate: Number(row.hourly_rate),
    allocated_hours: Number(row.allocated_hours),
    notes: row.notes || null,
    people_id: row.people_id || null,
  }])
}

export async function updateBaselineRow(id, row) {
  return supabase.from('budget_baseline').update({
    resource: row.resource,
    role: row.role || null,
    hourly_rate: Number(row.hourly_rate),
    allocated_hours: Number(row.allocated_hours),
    notes: row.notes || null,
    people_id: row.people_id || null,
  }).eq('id', id)
}

export async function deleteBaselineRow(id) {
  return supabase.from('budget_baseline').delete().eq('id', id)
}

// ── Engineer ↔ role assignments ───────────────────────────────────────────────

export async function fetchEngineerRoles(baselineIds) {
  if (!baselineIds?.length) return { data: [], error: null }
  return supabase
    .from('budget_engineer_roles')
    .select('id, baseline_id, people_id, people(id, name)')
    .in('baseline_id', baselineIds)
}

export async function insertEngineerRole(baselineId, peopleId) {
  return supabase
    .from('budget_engineer_roles')
    .insert([{ baseline_id: baselineId, people_id: peopleId }])
}

export async function deleteEngineerRole(id) {
  return supabase.from('budget_engineer_roles').delete().eq('id', id)
}
