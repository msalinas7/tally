import React, { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { setSelectedReleaseId, setSelectedEngineer } from '../store/filtersSlice'

const ENGINEERS = ['Renan', 'Elkerton', 'Guilherme']
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer, ReferenceLine
} from 'recharts'
import {
  fetchReleases,
  fetchBudgetBaseline,
  fetchDevHours,
  fetchPmHours,
  fetchPeople,
  insertBaselineRow,
  updateBaselineRow,
  deleteBaselineRow,
  fetchEngineerRoles,
  insertEngineerRole,
  deleteEngineerRole,
  isDevRole,
  isFixedRole,
  countWorkingDays,
} from '../lib/queries/budget'

const fmt = (n) =>
  n == null ? '—' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
const fmtHrs = (n) => (n == null ? '—' : `${Number(n).toFixed(1)} h`)
const burnPct = (actual, budget) => (budget > 0 ? Math.round((actual / budget) * 100) : 0)

// isDevRole, isFixedRole, countWorkingDays are imported from budget.js

export default function BudgetTracker() {
  const dispatch = useDispatch()
  const selectedRelease = useSelector((state) => state.filters.selectedReleaseId)
  const selectedEngineer = useSelector((state) => state.filters.selectedEngineer)

  const [tab, setTab] = useState('overview')
  const [releases, setReleases] = useState([])
  const [people, setPeople] = useState([])
  const [baseline, setBaseline] = useState([])
  const [devHours, setDevHours] = useState([])
  const [pmHours, setPmHours] = useState([])
  const [engineerRoles, setEngineerRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // Filters
  const [filterMilestone, setFilterMilestone] = useState('')
  const [filterEpic, setFilterEpic] = useState('')

  const currentRelease = releases.find((r) => r.id === selectedRelease)

  const loadData = async (releaseId) => {
    if (!releaseId) return
    setLoading(true)
    const release = releases.find((r) => r.id === releaseId)
    const version = release?.version_name ?? null

    const [{ data: b, error: be }, { data: d, error: de }, { data: pm, error: pme }] =
      await Promise.all([
        fetchBudgetBaseline(releaseId),
        fetchDevHours(version),
        fetchPmHours(releaseId),
      ])

    if (be || de || pme) { setError((be ?? de ?? pme).message); setLoading(false); return }
    const bData = b ?? []
    setBaseline(bData)
    setDevHours(d ?? [])
    setPmHours(pm ?? [])

    // Fetch engineer→role assignments keyed to this release's baseline rows
    const bIds = bData.map((r) => r.id)
    const { data: er } = await fetchEngineerRoles(bIds)
    setEngineerRoles(er ?? [])
    setLoading(false)
  }

  useEffect(() => {
    fetchReleases().then(({ data, error: e }) => {
      if (e) { setError(e.message); return }
      const list = data ?? []
      setReleases(list)
      if (list.length > 0 && !selectedRelease) dispatch(setSelectedReleaseId(list[list.length - 1].id))
    })
    fetchPeople().then(({ data }) => setPeople(data ?? []))
  }, [])

  useEffect(() => { if (releases.length > 0) loadData(selectedRelease) }, [selectedRelease, releases])

  // ── Engineer filter ───────────────────────────────────────────────────────
  const visibleDevHours = selectedEngineer
    ? devHours.filter((r) => (r.resource ?? '').toLowerCase().includes(selectedEngineer.toLowerCase()))
    : devHours

  // ── Build people_id → baseline_id map ───────────────────────────────────────
  // Priority 1: explicit junction-table assignments (budget_engineer_roles)
  // Priority 2: people_id set directly on a dev baseline row
  // Priority 3: match person.role to baseline resource name (auto, no setup needed)
  const peopleToBaseline = {}

  for (const er of engineerRoles) {
    peopleToBaseline[er.people_id] = er.baseline_id
  }
  for (const row of baseline) {
    if (isDevRole(row.resource) && row.people_id != null && peopleToBaseline[row.people_id] == null) {
      peopleToBaseline[row.people_id] = row.id
    }
  }

  // Priority 3: role-name matching — person.role vs baseline.resource
  const devBaselineRows = baseline.filter((r) => isDevRole(r.resource))
  for (const person of people) {
    if (person.id == null || peopleToBaseline[person.id] != null) continue
    const personRole = (person.role ?? '').toLowerCase().trim()
    if (!personRole) continue
    // Try exact match first, then substring match
    const match =
      devBaselineRows.find((r) => r.resource.toLowerCase() === personRole) ??
      devBaselineRows.find((r) => {
        const res = r.resource.toLowerCase()
        return res.includes(personRole) || personRole.includes(res)
      })
    if (match) peopleToBaseline[person.id] = match.id
  }

  // ── Accumulate actual dev hours by baseline row id ────────────────────────
  // Engineers assigned via budget_engineer_roles (or via people_id on baseline)
  // roll into their role's budget row.
  // Engineers with hours but no assignment appear as unbudgeted rows below.
  const actualByBaselineId = {}   // key: budget_baseline.id
  const actualByName       = {}   // key: resource name (PM/QA from pm_hours)
  const unassignedActual   = {}   // engineers with hours but no role assignment

  // Per-engineer hours breakdown: baseline_id → { [peopleId]: { name, hours } }
  // Seed from junction table first …
  const engineerHoursByBaseline = {}
  for (const er of engineerRoles) {
    if (!engineerHoursByBaseline[er.baseline_id]) engineerHoursByBaseline[er.baseline_id] = {}
    engineerHoursByBaseline[er.baseline_id][er.people_id] = {
      name: er.people?.name ?? 'Unknown',
      hours: 0,
    }
  }
  // … then seed from people_id fallback (avoid overwriting junction entries)
  for (const row of baseline) {
    if (!isDevRole(row.resource) || row.people_id == null) continue
    if (engineerHoursByBaseline[row.id]?.[row.people_id] != null) continue
    if (!engineerHoursByBaseline[row.id]) engineerHoursByBaseline[row.id] = {}
    const person = people.find((p) => p.id === row.people_id)
    engineerHoursByBaseline[row.id][row.people_id] = {
      name: person?.name ?? row.resource,
      hours: 0,
    }
  }
  // … then seed from role-matched people (priority 3)
  for (const person of people) {
    if (person.id == null) continue
    const bId = peopleToBaseline[person.id]
    if (bId == null) continue
    if (!engineerHoursByBaseline[bId]) engineerHoursByBaseline[bId] = {}
    if (engineerHoursByBaseline[bId][person.id] != null) continue
    engineerHoursByBaseline[bId][person.id] = { name: person.name ?? 'Unknown', hours: 0 }
  }

  for (const row of visibleDevHours) {
    const pid  = row.assigned_to_id
    const name = row.resource ?? 'Unknown'
    const hrs  = Number(row.hours_logged ?? 0)
    const bId  = pid != null ? peopleToBaseline[pid] : null

    if (bId != null) {
      if (!actualByBaselineId[bId]) actualByBaselineId[bId] = { hours: 0 }
      actualByBaselineId[bId].hours += hrs
      // Also accumulate into per-engineer breakdown
      if (engineerHoursByBaseline[bId]?.[pid] != null) {
        engineerHoursByBaseline[bId][pid].hours += hrs
      }
    } else {
      const key = pid != null ? `pid:${pid}` : `name:${name}`
      if (!unassignedActual[key]) unassignedActual[key] = { hours: 0, name, pid: pid ?? null }
      unassignedActual[key].hours += hrs
    }
  }

  for (const row of pmHours) {
    const name = row.resource
    if (!actualByName[name]) actualByName[name] = { hours: 0, cost: 0 }
    actualByName[name].hours += Number(row.hours_logged ?? 0)
    actualByName[name].cost  += Number(row.actual_cost  ?? 0)
  }

  // Compute daily burn context from release dates
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const releaseStart = currentRelease?.start_date ? new Date(currentRelease.start_date + 'T00:00:00') : null
  const releaseEnd   = currentRelease?.planned_delivery_date ? new Date(currentRelease.planned_delivery_date + 'T00:00:00') : null
  const totalReleaseDays  = releaseStart && releaseEnd ? countWorkingDays(releaseStart, releaseEnd) : 0
  const elapsedReleaseDays = releaseStart ? countWorkingDays(releaseStart, today < releaseStart ? releaseStart : today) : 0

  // Merge with baseline
  const mergedFromBaseline = baseline.map((row) => {
    let actualHours = 0
    let actualCost  = 0
    let source      = 'pm_hours'
    let dailyHoursRate = null

    if (isDevRole(row.resource)) {
      // Dev hours roll up through the junction table into this role row
      actualHours = actualByBaselineId[row.id]?.hours ?? 0
      actualCost  = actualHours * Number(row.hourly_rate)
      source      = 'task_events'
    } else if (isFixedRole(row.resource)) {
      // Fixed overhead roles: auto-accrue hours daily based on elapsed working days
      dailyHoursRate = totalReleaseDays > 0 ? Number(row.allocated_hours) / totalReleaseDays : 0
      actualHours    = parseFloat((dailyHoursRate * elapsedReleaseDays).toFixed(2))
      actualCost     = actualHours * Number(row.hourly_rate)
      source         = 'daily_burn'
    } else {
      // Other non-dev roles: manual pm_hours entries
      const actual = actualByName[row.resource]
      actualHours  = actual?.hours ?? 0
      actualCost   = actual?.cost  ?? 0
      source       = 'pm_hours'
    }

    return {
      ...row,
      actualHours,
      actualCost,
      variance: Number(row.budgeted_cost) - actualCost,
      burn: burnPct(actualCost, row.budgeted_cost),
      source,
      dailyHoursRate,
      elapsedReleaseDays,
      totalReleaseDays,
    }
  })

  // Surface engineers with hours but no role assignment in this release
  const unbudgetedRows = Object.values(unassignedActual).map((u) => ({
    id: `unbudgeted-${u.pid ?? u.name}`,
    resource: u.name,
    role: 'Developer',
    hourly_rate: 0,
    allocated_hours: null,
    budgeted_cost: 0,
    people_id: u.pid,
    actualHours: u.hours,
    actualCost: 0,
    variance: null,
    burn: null,
    source: 'task_events',
    unbudgeted: true,
  }))
  const merged = [...mergedFromBaseline, ...unbudgetedRows]

  const totalBudget = merged.reduce((s, r) => s + Number(r.budgeted_cost ?? 0), 0)
  const totalActual = merged.reduce((s, r) => s + r.actualCost, 0)
  const totalVariance = totalBudget - totalActual
  const totalBurn = burnPct(totalActual, totalBudget)

  // ── Milestone / Epic breakdown ────────────────────────────────────────────
  // Apply filters (engineer already filtered via visibleDevHours)
  const filteredDevHours = visibleDevHours.filter((r) => {
    if (filterMilestone && r.milestone_name !== filterMilestone) return false
    if (filterEpic && r.epic_name !== filterEpic) return false
    return true
  })

  // Group: milestone → epic → { hours, resources[] }
  const milestoneGroups = {}
  for (const row of filteredDevHours) {
    const mKey = row.milestone_name ?? 'No Milestone'
    const eKey = row.epic_name ?? 'No Epic'
    if (!milestoneGroups[mKey]) milestoneGroups[mKey] = {}
    if (!milestoneGroups[mKey][eKey]) milestoneGroups[mKey][eKey] = { hours: 0, cost: 0, resources: {} }
    const hrs = Number(row.hours_logged ?? 0)
    milestoneGroups[mKey][eKey].hours += hrs
    const baseRow = baseline.find((b) => b.resource === row.resource)
    const rate = Number(baseRow?.hourly_rate ?? 0)
    milestoneGroups[mKey][eKey].cost += hrs * rate
    const res = row.resource ?? 'Unassigned'
    if (!milestoneGroups[mKey][eKey].resources[res]) milestoneGroups[mKey][eKey].resources[res] = 0
    milestoneGroups[mKey][eKey].resources[res] += hrs
  }

  // Filter options (scoped to visible engineer)
  const allMilestones = [...new Set(visibleDevHours.map((r) => r.milestone_name).filter(Boolean))].sort()
  const allEpics = [...new Set(visibleDevHours.map((r) => r.epic_name).filter(Boolean))].sort()

  // Build weekly time-series per role for carousel charts
  function buildRoleSeries(row) {
    if (!releaseStart || row.unbudgeted) return []
    const seriesEnd = releaseEnd && today < releaseEnd ? today : (releaseEnd ?? today)
    const totalDays = totalReleaseDays
    const totalBudget = Number(row.budgeted_cost)

    // Weekly checkpoints from release start to seriesEnd
    const checkpoints = []
    const cur = new Date(releaseStart)
    while (cur <= seriesEnd) {
      checkpoints.push(new Date(cur))
      cur.setDate(cur.getDate() + 7)
    }
    if (!checkpoints.length || checkpoints[checkpoints.length - 1] < seriesEnd) {
      checkpoints.push(new Date(seriesEnd))
    }

    // PIDs that belong to this baseline row (for dev roles)
    const rolePids = new Set(engineerRoles.filter((er) => er.baseline_id === row.id).map((er) => er.people_id))

    return checkpoints.map((weekEnd) => {
      const elapsed = countWorkingDays(releaseStart, weekEnd)
      const projected = totalDays > 0 ? Math.round((elapsed / totalDays) * totalBudget) : 0

      let actual = 0
      if (row.source === 'daily_burn') {
        actual = totalDays > 0 ? Math.round((elapsed / totalDays) * totalBudget) : 0
      } else if (row.source === 'task_events') {
        const hrs = devHours
          .filter((h) => rolePids.has(h.assigned_to_id) && h.in_progress_at && new Date(h.in_progress_at) <= weekEnd)
          .reduce((s, h) => s + Number(h.hours_logged ?? 0), 0)
        actual = Math.round(hrs * Number(row.hourly_rate))
      } else {
        actual = pmHours
          .filter((h) => h.resource === row.resource && h.week_ending && new Date(h.week_ending) <= weekEnd)
          .reduce((s, h) => s + Number(h.actual_cost ?? 0), 0)
      }

      return {
        label: weekEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        Projected: projected,
        Actual: actual,
      }
    })
  }

  const chartRoles = merged.filter((r) => !r.unbudgeted).map((r) => ({
    ...r,
    series: buildRoleSeries(r),
  }))

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Budget Tracker</h1>
          <p className="text-sm text-slate-500 mt-1">SOW baseline vs. actual hours from task events</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-700 bg-white focus:outline-none focus:ring-1 focus:ring-[#00406C]"
            value={selectedEngineer}
            onChange={(e) => { dispatch(setSelectedEngineer(e.target.value)); setFilterMilestone(''); setFilterEpic('') }}
          >
            <option value="">All engineers</option>
            {ENGINEERS.map((eng) => (
              <option key={eng} value={eng}>{eng}</option>
            ))}
          </select>
          <select
            className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-700 bg-white focus:outline-none focus:ring-1 focus:ring-[#00406C]"
            value={selectedRelease ?? ''}
            onChange={(e) => { dispatch(setSelectedReleaseId(Number(e.target.value))); setFilterMilestone(''); setFilterEpic('') }}
          >
            {releases.map((r) => (
              <option key={r.id} value={r.id}>{r.version_name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-slate-200">
        {[
          { key: 'overview',   label: 'Overview' },
          { key: 'milestone',  label: 'By Milestone & Epic' },
          { key: 'breakdown',  label: 'By Engineer & Role' },
          { key: 'baseline',   label: 'Baseline Maintenance' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.key
                ? 'border-[#00406C] text-[#00406C]'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-400">Loading…</div>
      ) : tab === 'overview' ? (
        <Overview
          merged={merged}
          chartRoles={chartRoles}
          totalBudget={totalBudget}
          totalActual={totalActual}
          totalVariance={totalVariance}
          totalBurn={totalBurn}
          releaseName={currentRelease?.version_name ?? ''}
          engineerHoursByBaseline={engineerHoursByBaseline}
        />
      ) : tab === 'milestone' ? (
        <MilestoneBreakdown
          milestoneGroups={milestoneGroups}
          allMilestones={allMilestones}
          allEpics={allEpics}
          filterMilestone={filterMilestone}
          setFilterMilestone={setFilterMilestone}
          filterEpic={filterEpic}
          setFilterEpic={setFilterEpic}
          baseline={baseline}
        />
      ) : tab === 'breakdown' ? (
        <BreakdownTab
          merged={merged}
          engineerRoles={engineerRoles}
          engineerHoursByBaseline={engineerHoursByBaseline}
          people={people}
        />
      ) : (
        <BaselineMaintenance
          baseline={baseline}
          people={people}
          engineerRoles={engineerRoles}
          selectedRelease={selectedRelease}
          onRefresh={() => loadData(selectedRelease)}
        />
      )}
    </div>
  )
}

/* ── Summary card ── */
function SummaryCard({ label, value, sub, warn }) {
  return (
    <div className={`rounded-lg border p-4 ${warn ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}>
      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-semibold text-slate-900 mt-1">{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
    </div>
  )
}

/* ── Burn bar ── */
function BurnBar({ pct }) {
  const color = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-400' : 'bg-[#8CC63F]'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
        <div className={`h-2 rounded-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className="text-xs text-slate-600 w-8 text-right">{pct}%</span>
    </div>
  )
}

/* ── Overview tab ── */
function Overview({ merged, chartRoles, totalBudget, totalActual, totalVariance, totalBurn, releaseName, engineerHoursByBaseline }) {
  const [carouselIdx, setCarouselIdx] = useState(0)
  const roles = chartRoles ?? []
  const activeRole = roles[carouselIdx] ?? null

  return (
    <>
      <div className="grid grid-cols-4 gap-4 mb-8">
        <SummaryCard label="Total Budgeted" value={fmt(totalBudget)} sub={releaseName} />
        <SummaryCard label="Total Actual" value={fmt(totalActual)} />
        <SummaryCard label="Remaining" value={fmt(totalVariance)} warn={totalVariance < 0} />
        <SummaryCard label="Burn %" value={`${totalBurn}%`} sub="of total budget" warn={totalBurn >= 90} />
      </div>

      {roles.length > 0 && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 mb-6">
          {/* Carousel header */}
          <div className="flex items-center justify-between mb-1">
            <div>
              <p className="text-sm font-semibold text-slate-800">{activeRole?.resource}</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Projected vs. actual spend over release timeline
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCarouselIdx((i) => (i - 1 + roles.length) % roles.length)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-slate-500 hover:bg-slate-50 text-sm"
              >‹</button>
              <span className="text-xs text-slate-400 tabular-nums">{carouselIdx + 1} / {roles.length}</span>
              <button
                onClick={() => setCarouselIdx((i) => (i + 1) % roles.length)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-slate-500 hover:bg-slate-50 text-sm"
              >›</button>
            </div>
          </div>

          {/* Role stat chips */}
          <div className="flex gap-4 mb-4 mt-2">
            <span className="text-xs text-slate-500">Budgeted <span className="font-semibold text-slate-700">{fmt(activeRole?.budgeted_cost)}</span></span>
            <span className="text-slate-200">|</span>
            <span className="text-xs text-slate-500">Actual <span className="font-semibold text-slate-700">{fmt(activeRole?.actualCost)}</span></span>
            <span className="text-slate-200">|</span>
            <span className={`text-xs font-semibold ${(activeRole?.burn ?? 0) >= 90 ? 'text-red-500' : 'text-[#8CC63F]'}`}>{activeRole?.burn ?? 0}% burned</span>
          </div>

          {/* Line chart */}
          {activeRole?.series?.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={activeRole.series} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 11 }} width={48} />
                <Tooltip formatter={(v) => fmt(v)} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={Number(activeRole.budgeted_cost)} stroke="#00406C" strokeDasharray="4 2" strokeWidth={1} label={{ value: 'Budget', position: 'right', fontSize: 10, fill: '#00406C' }} />
                <Line type="monotone" dataKey="Projected" stroke="#CBD5E1" strokeWidth={1.5} strokeDasharray="4 2" dot={false} />
                <Line type="monotone" dataKey="Actual" stroke="#29ABE0" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-40 flex items-center justify-center text-xs text-slate-400">
              No timeline data — set a release start date in Release Register.
            </div>
          )}

          {/* Dot indicators */}
          <div className="flex justify-center gap-1.5 mt-3">
            {roles.map((_, i) => (
              <button
                key={i}
                onClick={() => setCarouselIdx(i)}
                className={`w-1.5 h-1.5 rounded-full transition-colors ${i === carouselIdx ? 'bg-[#00406C]' : 'bg-slate-200'}`}
              />
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              {['Resource', 'Role', 'Source', 'Alloc. Hrs', 'Actual Hrs', 'Budgeted', 'Actual', 'Variance', 'Burn'].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wide">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {merged.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                  No baseline data. Add resources in Baseline Maintenance.
                </td>
              </tr>
            ) : (
              merged.map((row) => {
                const engBreakdown = row.source === 'task_events'
                  ? Object.values(engineerHoursByBaseline?.[row.id] ?? {})
                  : []
                const hasBreakdown = engBreakdown.length > 0

                return (
                  <React.Fragment key={row.id}>
                    <tr className={`hover:bg-slate-50 ${hasBreakdown ? 'border-b-0' : ''}`}>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.resource}
                        {row.unbudgeted && (
                          <span className="ml-2 inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-xs text-amber-600">No rate</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{row.role ?? '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                          row.source === 'task_events'
                            ? 'bg-[#29ABE0]/10 text-[#29ABE0]'
                            : row.source === 'daily_burn'
                            ? 'bg-[#8CC63F]/10 text-[#5a8c20]'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {row.source === 'task_events' ? 'Dev Hours' : row.source === 'daily_burn' ? 'Daily Burn' : 'PM Hours'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{row.allocated_hours != null ? fmtHrs(row.allocated_hours) : '—'}</td>
                      <td className="px-4 py-3 text-slate-700 font-medium">{fmtHrs(row.actualHours)}</td>
                      <td className="px-4 py-3 text-slate-700">{row.unbudgeted ? '—' : fmt(row.budgeted_cost)}</td>
                      <td className="px-4 py-3 text-slate-700">{row.unbudgeted ? '—' : fmt(row.actualCost)}</td>
                      <td className={`px-4 py-3 font-medium ${row.unbudgeted ? 'text-slate-400' : row.variance < 0 ? 'text-red-600' : 'text-[#8CC63F]'}`}>
                        {row.unbudgeted ? '—' : fmt(row.variance)}
                      </td>
                      <td className="px-4 py-3 w-32">
                        {row.unbudgeted
                          ? <span className="text-xs text-amber-500">Add to baseline</span>
                          : <BurnBar pct={row.burn} />}
                      </td>
                    </tr>
                    {hasBreakdown && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={9} className="px-4 pb-3 pt-0">
                          <div className="pl-4 border-l-2 border-slate-200 ml-1 flex flex-wrap gap-2 mt-1">
                            {engBreakdown
                              .filter((e) => e.hours > 0)
                              .sort((a, b) => b.hours - a.hours)
                              .map((eng) => {
                                const pct = row.actualHours > 0 ? Math.round((eng.hours / row.actualHours) * 100) : 0
                                return (
                                  <div
                                    key={eng.name}
                                    className="flex items-center gap-2 rounded-md bg-white border border-slate-200 px-3 py-1.5 text-xs"
                                  >
                                    <span className="w-2 h-2 rounded-full bg-[#29ABE0] shrink-0" />
                                    <span className="font-medium text-slate-700">{eng.name.split(' ')[0]}</span>
                                    <span className="text-slate-500">{fmtHrs(eng.hours)}</span>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-slate-500 tabular-nums">{pct}%</span>
                                  </div>
                                )
                              })}
                            {engBreakdown.every((e) => e.hours === 0) && (
                              <span className="text-xs text-slate-400 italic">No hours logged yet</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

/* ── Milestone & Epic breakdown tab ── */
function MilestoneBreakdown({ milestoneGroups, allMilestones, allEpics, filterMilestone, setFilterMilestone, filterEpic, setFilterEpic, baseline }) {
  const entries = Object.entries(milestoneGroups)

  return (
    <>
      {/* Filters */}
      <div className="flex gap-3 mb-6">
        <select
          value={filterMilestone}
          onChange={(e) => { setFilterMilestone(e.target.value); setFilterEpic('') }}
          className="rounded-md border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-[#00406C]"
        >
          <option value="">All milestones</option>
          {allMilestones.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select
          value={filterEpic}
          onChange={(e) => setFilterEpic(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-[#00406C]"
        >
          <option value="">All epics</option>
          {allEpics.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </div>

      {entries.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-400">
          No task-event hours found for this release. Hours are derived from tasks moving In Progress → Ready for QA.
        </div>
      ) : (
        <div className="space-y-6">
          {entries.map(([milestone, epics]) => {
            const milestoneHours = Object.values(epics).reduce((s, e) => s + e.hours, 0)
            const milestoneCost = Object.values(epics).reduce((s, e) => s + e.cost, 0)
            return (
              <div key={milestone} className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                {/* Milestone header */}
                <div className="flex items-center justify-between px-5 py-3 bg-slate-50 border-b border-slate-200">
                  <span className="font-semibold text-slate-900">{milestone}</span>
                  <div className="flex gap-6 text-sm text-slate-600">
                    <span>{fmtHrs(milestoneHours)} total</span>
                    <span className="font-medium">{fmt(milestoneCost)}</span>
                  </div>
                </div>

                {/* Epic rows */}
                <table className="w-full text-sm">
                  <thead className="border-b border-slate-100">
                    <tr>
                      {['Epic', 'Hours', 'Cost', 'Resources'].map((h) => (
                        <th key={h} className="px-4 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wide">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {Object.entries(epics).map(([epic, data]) => (
                      <tr key={epic} className="hover:bg-slate-50">
                        <td className="px-4 py-3 text-slate-800">{epic}</td>
                        <td className="px-4 py-3 text-slate-600">{fmtHrs(data.hours)}</td>
                        <td className="px-4 py-3 text-slate-700 font-medium">{fmt(data.cost)}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(data.resources).map(([res, hrs]) => (
                              <span key={res} className="inline-flex items-center rounded-full bg-[#29ABE0]/10 border border-[#29ABE0]/20 px-2 py-0.5 text-xs text-[#29ABE0]">
                                {res.split(' ')[0]} · {Number(hrs).toFixed(1)}h
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

/* ── Baseline Maintenance tab ── */
function BaselineMaintenance({ baseline, people, engineerRoles, selectedRelease, onRefresh }) {
  const empty = { people_id: '', resource: '', role: '', hourly_rate: '', allocated_hours: '', notes: '' }
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(empty)
  const [editId, setEditId] = useState(null)
  const [editForm, setEditForm] = useState({})
  const [saving, setSaving] = useState(false)

  // Engineer assignment state
  const [assigningRowId, setAssigningRowId] = useState(null)

  // Group engineerRoles by baseline_id for quick lookup
  const engsByBaselineId = {}
  for (const er of engineerRoles) {
    if (!engsByBaselineId[er.baseline_id]) engsByBaselineId[er.baseline_id] = []
    engsByBaselineId[er.baseline_id].push(er)
  }
  // People already assigned to any dev role in this release (prevent double-booking)
  const assignedPeopleIds = new Set(engineerRoles.map((er) => er.people_id))

  const handleAssignEngineer = async (baselineId, peopleId) => {
    if (!peopleId) return
    const { error } = await insertEngineerRole(baselineId, Number(peopleId))
    if (error) { alert(error.message); return }
    setAssigningRowId(null)
    onRefresh()
  }

  const handleUnassignEngineer = async (erId) => {
    const { error } = await deleteEngineerRole(erId)
    if (error) { alert(error.message); return }
    onRefresh()
  }

  // When a person is selected from the dropdown, auto-fill name and role
  const handlePersonSelect = (peopleId, setter) => {
    const person = people.find((p) => p.id === Number(peopleId))
    if (person) {
      setter((f) => ({
        ...f,
        people_id: person.id,
        resource: person.name,
        role: person.role || f.role,
      }))
    } else {
      setter((f) => ({ ...f, people_id: '', resource: '' }))
    }
  }

  const handleAdd = async () => {
    if (!form.resource || !form.hourly_rate || !form.allocated_hours) {
      alert('Role name, rate, and hours are required.')
      return
    }
    setSaving(true)
    const { error } = await insertBaselineRow({ ...form, release_id: selectedRelease })
    setSaving(false)
    if (error) { alert(error.message); return }
    setAdding(false)
    setForm(empty)
    onRefresh()
  }

  const handleUpdate = async (id) => {
    setSaving(true)
    const { error } = await updateBaselineRow(id, editForm)
    setSaving(false)
    if (error) { alert(error.message); return }
    setEditId(null)
    onRefresh()
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Remove this resource from the baseline?')) return
    const { error } = await deleteBaselineRow(id)
    if (error) { alert(error.message); return }
    onRefresh()
  }

  const Input = ({ value, onChange, type = 'text', placeholder }) => (
    <input
      type={type}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded border border-slate-200 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-[#00406C]"
    />
  )

  return (
    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <div>
          <p className="text-sm font-medium text-slate-700">Resource allocation for this release</p>
          <p className="text-xs text-slate-400 mt-0.5">Devs: hours from task events · PM/QA: hours from pm_hours table</p>
        </div>
        <button
          onClick={() => { setAdding(true); setForm(empty) }}
          className="rounded-md bg-[#00406C] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#003358]"
        >
          + Add Resource
        </button>
      </div>
      <table className="w-full text-sm">
        <thead className="bg-slate-50 border-b border-slate-200">
          <tr>
            {['Role', 'Engineers', 'Rate ($/hr)', 'Allocated Hrs', 'Budgeted Cost', 'Notes', ''].map((h) => (
              <th key={h} className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wide">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {adding && (
            <tr className="bg-[#29ABE0]/10">
              <td className="px-3 py-2"><Input value={form.resource} onChange={(v) => setForm((f) => ({ ...f, resource: v }))} placeholder="e.g. Mobile Developer" /></td>
              <td className="px-3 py-2 text-xs text-slate-400 italic">Assign after saving</td>
              <td className="px-3 py-2"><Input type="number" value={form.hourly_rate} onChange={(v) => setForm((f) => ({ ...f, hourly_rate: v }))} placeholder="0.00" /></td>
              <td className="px-3 py-2"><Input type="number" value={form.allocated_hours} onChange={(v) => setForm((f) => ({ ...f, allocated_hours: v }))} placeholder="0" /></td>
              <td className="px-3 py-2 text-xs text-slate-400 italic">Auto-calculated</td>
              <td className="px-3 py-2"><Input value={form.notes} onChange={(v) => setForm((f) => ({ ...f, notes: v }))} placeholder="Optional" /></td>
              <td className="px-3 py-2">
                <div className="flex gap-3">
                  <button onClick={handleAdd} disabled={saving} className="text-xs font-medium text-[#8CC63F] hover:underline">Save</button>
                  <button onClick={() => setAdding(false)} className="text-xs text-slate-400 hover:underline">Cancel</button>
                </div>
              </td>
            </tr>
          )}
          {baseline.length === 0 && !adding ? (
            <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No resources yet. Click "+ Add Resource" to start.</td></tr>
          ) : (
            baseline.map((row) =>
              editId === row.id ? (
                <tr key={row.id} className="bg-amber-50">
                  <td className="px-3 py-2"><Input value={editForm.resource} onChange={(v) => setEditForm((f) => ({ ...f, resource: v }))} /></td>
                  <td className="px-3 py-2 text-xs text-slate-400 italic">Manage in view mode</td>
                  <td className="px-3 py-2"><Input type="number" value={editForm.hourly_rate} onChange={(v) => setEditForm((f) => ({ ...f, hourly_rate: v }))} /></td>
                  <td className="px-3 py-2"><Input type="number" value={editForm.allocated_hours} onChange={(v) => setEditForm((f) => ({ ...f, allocated_hours: v }))} /></td>
                  <td className="px-3 py-2 text-xs text-slate-400 italic">Auto-calculated</td>
                  <td className="px-3 py-2"><Input value={editForm.notes} onChange={(v) => setEditForm((f) => ({ ...f, notes: v }))} /></td>
                  <td className="px-3 py-2">
                    <div className="flex gap-3">
                      <button onClick={() => handleUpdate(row.id)} disabled={saving} className="text-xs font-medium text-[#8CC63F] hover:underline">Save</button>
                      <button onClick={() => setEditId(null)} className="text-xs text-slate-400 hover:underline">Cancel</button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{row.resource}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1 items-center">
                        {(engsByBaselineId[row.id] ?? []).map((er) => (
                          <span key={er.id} className="inline-flex items-center gap-1 rounded-full bg-[#29ABE0]/10 border border-[#29ABE0]/20 px-2 py-0.5 text-xs text-[#29ABE0]">
                            {(er.people?.name ?? '').split(' ')[0]}
                            <button
                              onClick={() => handleUnassignEngineer(er.id)}
                              className="text-[#29ABE0] hover:text-[#29ABE0] leading-none font-medium"
                            >×</button>
                          </span>
                        ))}
                        {assigningRowId === row.id ? (
                          <select
                            autoFocus
                            defaultValue=""
                            onChange={(e) => { if (e.target.value) handleAssignEngineer(row.id, e.target.value) }}
                            onBlur={() => setAssigningRowId(null)}
                            className="rounded border border-slate-200 px-1 py-0.5 text-xs focus:outline-none focus:ring-1 focus:ring-[#00406C]"
                          >
                            <option value="">Select…</option>
                            {people.filter((p) => !assignedPeopleIds.has(p.id)).map((p) => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                          </select>
                        ) : (
                          <button
                            onClick={() => setAssigningRowId(row.id)}
                            className="inline-flex items-center rounded-full border border-dashed border-slate-300 px-1.5 py-0.5 text-xs text-slate-400 hover:border-[#00406C] hover:text-[#00406C]"
                          >+</button>
                        )}
                      </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">${Number(row.hourly_rate).toFixed(2)}</td>
                  <td className="px-4 py-3 text-slate-700">{fmtHrs(row.allocated_hours)}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{fmt(row.budgeted_cost)}</td>
                  <td className="px-4 py-3 text-slate-400 text-xs">{row.notes ?? '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      <button onClick={() => { setEditId(row.id); setEditForm({ ...row }) }} className="text-xs text-[#00406C] hover:underline">Edit</button>
                      <button onClick={() => handleDelete(row.id)} className="text-xs text-red-500 hover:underline">Remove</button>
                    </div>
                  </td>
                </tr>
              )
            )
          )}
        </tbody>
      </table>
    </div>
  )
}

/* ── By Engineer & Role tab ── */
const AVATAR_COLORS = ['#00406C', '#29ABE0', '#8CC63F', '#7C3AED', '#DB2777', '#D97706']
function avatarColor(name = '') {
  let h = 0
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

function BreakdownBurnBar({ actual, budget }) {
  const pct = budget > 0 ? Math.min(Math.round((actual / budget) * 100), 150) : 0
  const color = pct >= 100 ? 'bg-red-500' : pct >= 75 ? 'bg-amber-400' : 'bg-[#8CC63F]'
  return (
    <div className="flex items-center gap-2 min-w-[120px]">
      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className={`text-xs tabular-nums w-9 text-right font-medium ${pct >= 100 ? 'text-red-600' : 'text-slate-600'}`}>{pct}%</span>
    </div>
  )
}

function BreakdownTab({ merged, engineerRoles, engineerHoursByBaseline, people }) {
  // ── Build per-person rows ─────────────────────────────────────────────────
  const personMap = {}   // peopleId → { name, assignments: [{ role, source, hours, cost, allocatedHours, allocatedCost, rate }] }

  // Dev roles — hours come from engineerHoursByBaseline
  for (const [bIdStr, personsMap] of Object.entries(engineerHoursByBaseline)) {
    const bId = Number(bIdStr)
    const baseRow = merged.find((r) => r.id === bId)
    if (!baseRow) continue
    const rate = Number(baseRow.hourly_rate)
    const peopleCount = Object.keys(personsMap).length || 1
    const allocPerPerson = Number(baseRow.allocated_hours) / peopleCount

    for (const [pidStr, { name, hours }] of Object.entries(personsMap)) {
      const pid = Number(pidStr)
      if (!personMap[pid]) personMap[pid] = { name, assignments: [] }
      personMap[pid].assignments.push({
        role: baseRow.resource,
        source: 'task_events',
        hours,
        cost: hours * rate,
        allocatedHours: allocPerPerson,
        allocatedCost: allocPerPerson * rate,
        rate,
      })
    }
  }

  // Fixed & PM roles — distribute accrued hours evenly among assigned people
  for (const row of merged.filter((r) => r.source !== 'task_events' && !r.unbudgeted)) {
    const assigned = engineerRoles.filter((er) => er.baseline_id === row.id)
    if (!assigned.length) continue
    const n = assigned.length
    const rate = Number(row.hourly_rate)
    const shareHours = row.actualHours / n
    const shareAlloc = Number(row.allocated_hours) / n

    for (const er of assigned) {
      const person = people.find((p) => p.id === er.people_id)
      const name = person?.name ?? er.people?.name ?? 'Unknown'
      const pid = er.people_id
      if (!personMap[pid]) personMap[pid] = { name, assignments: [] }
      personMap[pid].assignments.push({
        role: row.resource,
        source: row.source,
        hours: shareHours,
        cost: shareHours * rate,
        allocatedHours: shareAlloc,
        allocatedCost: shareAlloc * rate,
        rate,
      })
    }
  }

  const personRows = Object.entries(personMap)
    .map(([pid, { name, assignments }]) => ({
      pid: Number(pid),
      name,
      assignments,
      totalHours:    assignments.reduce((s, a) => s + a.hours, 0),
      totalCost:     assignments.reduce((s, a) => s + a.cost, 0),
      totalAllocHrs: assignments.reduce((s, a) => s + a.allocatedHours, 0),
      totalAllocCost:assignments.reduce((s, a) => s + a.allocatedCost, 0),
    }))
    .sort((a, b) => b.totalCost - a.totalCost)

  // ── Role rows ─────────────────────────────────────────────────────────────
  const roleRows = merged
    .filter((r) => !r.unbudgeted)
    .map((r) => ({
      ...r,
      assigned: engineerRoles.filter((er) => er.baseline_id === r.id),
    }))

  return (
    <div className="space-y-10">

      {/* ── By Engineer ── */}
      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500 mb-4">By Engineer</h2>
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-5 py-3 text-left">Person</th>
                <th className="px-4 py-3 text-left">Role(s)</th>
                <th className="px-4 py-3 text-right">Hours Logged</th>
                <th className="px-4 py-3 text-right">Actual Cost</th>
                <th className="px-4 py-3 text-right">Allocated</th>
                <th className="px-4 py-3 text-left">Burn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {personRows.length === 0 ? (
                <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-400">No assignments yet — assign people in Baseline Maintenance.</td></tr>
              ) : personRows.map((p) => {
                const initials = p.name.split(' ').map((w) => w[0]).slice(0, 2).join('')
                const color = avatarColor(p.name)
                return (
                  <tr key={p.pid} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                          style={{ backgroundColor: color }}>
                          {initials}
                        </div>
                        <span className="font-medium text-slate-900">{p.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {p.assignments.map((a, i) => (
                          <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{a.role}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{p.totalHours.toFixed(1)} h</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">{fmt(p.totalCost)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-500">{fmt(p.totalAllocCost)}</td>
                    <td className="px-4 py-3">
                      <BreakdownBurnBar actual={p.totalCost} budget={p.totalAllocCost} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {personRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                  <td className="px-5 py-3 text-slate-700" colSpan={2}>Total</td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {personRows.reduce((s, p) => s + p.totalHours, 0).toFixed(1)} h
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                    {fmt(personRows.reduce((s, p) => s + p.totalCost, 0))}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-500">
                    {fmt(personRows.reduce((s, p) => s + p.totalAllocCost, 0))}
                  </td>
                  <td className="px-4 py-3">
                    <BreakdownBurnBar
                      actual={personRows.reduce((s, p) => s + p.totalCost, 0)}
                      budget={personRows.reduce((s, p) => s + p.totalAllocCost, 0)}
                    />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* ── By Role ── */}
      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500 mb-4">By Role</h2>
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-5 py-3 text-left">Role</th>
                <th className="px-4 py-3 text-left">People</th>
                <th className="px-4 py-3 text-left">Source</th>
                <th className="px-4 py-3 text-right">Hours Logged</th>
                <th className="px-4 py-3 text-right">Actual Cost</th>
                <th className="px-4 py-3 text-right">Budget</th>
                <th className="px-4 py-3 text-left">Burn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roleRows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-medium text-slate-900">{row.resource}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {row.assigned.length === 0
                        ? <span className="text-xs text-slate-300">—</span>
                        : row.assigned.map((er) => (
                            <span key={er.id} className="inline-flex items-center rounded-full bg-[#29ABE0]/10 border border-[#29ABE0]/20 px-2 py-0.5 text-xs text-[#29ABE0]">
                              {(er.people?.name ?? '').split(' ')[0]}
                            </span>
                          ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.source === 'task_events' ? 'bg-purple-50 text-purple-700' :
                      row.source === 'daily_burn'  ? 'bg-blue-50 text-blue-700' :
                      'bg-slate-100 text-slate-500'
                    }`}>
                      {row.source === 'task_events' ? 'Task hours' : row.source === 'daily_burn' ? 'Daily burn' : 'Manual'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">{row.actualHours.toFixed(1)} h</td>
                  <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">{fmt(row.actualCost)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-500">{fmt(row.budgeted_cost)}</td>
                  <td className="px-4 py-3">
                    <BreakdownBurnBar actual={row.actualCost} budget={Number(row.budgeted_cost)} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                <td className="px-5 py-3 text-slate-700" colSpan={3}>Total</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                  {roleRows.reduce((s, r) => s + r.actualHours, 0).toFixed(1)} h
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                  {fmt(roleRows.reduce((s, r) => s + r.actualCost, 0))}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-500">
                  {fmt(roleRows.reduce((s, r) => s + Number(r.budgeted_cost), 0))}
                </td>
                <td className="px-4 py-3">
                  <BreakdownBurnBar
                    actual={roleRows.reduce((s, r) => s + r.actualCost, 0)}
                    budget={roleRows.reduce((s, r) => s + Number(r.budgeted_cost), 0)}
                  />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

    </div>
  )
}
