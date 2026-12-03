import { useEffect, useRef, useMemo, useState } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import { setProductVersion } from '../store/filtersSlice'
import { getProductVersionList } from '../lib/queries/v2status'
import { fetchCycleTimeData } from '../lib/queries/cycleTime'

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDuration(seconds) {
  if (seconds == null || seconds <= 0) return '—'
  const s = Math.round(seconds)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function fmtDate(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// All statuses in pipeline order, with display labels and colors
const STATUS_COLS = [
  { key: 'seconds_in_progress',    label: 'In Progress',    color: '#00406C' },
  { key: 'seconds_in_code_review', label: 'Code Review',    color: '#29ABE0' },
  { key: 'seconds_merged_rfb',     label: 'Merged/RFB',     color: '#5B9BD5' },
  { key: 'seconds_rfqa',           label: 'RFQA',           color: '#8CC63F' },
  { key: 'seconds_in_qa_review',   label: 'In QA',          color: '#F59E0B' },
  { key: 'seconds_qa_rejected',    label: 'QA Rejected',    color: '#EF4444' },
  { key: 'seconds_blocked',        label: 'Blocked',        color: '#6B7280' },
]

// ── Multi-select filter with typeahead ────────────────────────────────────────
function MultiSelectFilter({ label, options, selected, onChange }) {
  const [query, setQuery]   = useState('')
  const [open, setOpen]     = useState(false)
  const ref                 = useRef(null)

  useEffect(() => {
    function onMouseDown(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [])

  const filtered = options.filter(
    (o) => !selected.includes(o) && o.toLowerCase().includes(query.toLowerCase()),
  )

  function toggle(opt) {
    onChange(selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt])
  }

  return (
    <div ref={ref} className="relative">
      <div
        className="flex flex-wrap gap-1 items-center min-w-[160px] max-w-[280px] rounded-md border border-slate-200 bg-white px-2 py-1.5 cursor-text focus-within:border-[#00406C] focus-within:ring-1 focus-within:ring-[#00406C]"
        onClick={() => setOpen(true)}
      >
        {selected.map((s) => (
          <span key={s} className="flex items-center gap-1 rounded-full bg-[#00406C]/10 text-[#00406C] px-2 py-0.5 text-xs font-medium shrink-0">
            {s}
            <button
              onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); toggle(s) }}
              className="leading-none text-[#00406C]/50 hover:text-[#00406C]"
            >×</button>
          </span>
        ))}
        <input
          className="flex-1 min-w-[70px] text-sm text-slate-700 outline-none bg-transparent placeholder:text-slate-400"
          placeholder={selected.length === 0 ? label : ''}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered.length > 0) { toggle(filtered[0]); setQuery('') }
            if (e.key === 'Escape') { setOpen(false); setQuery('') }
            if (e.key === 'Backspace' && !query && selected.length > 0) onChange(selected.slice(0, -1))
          }}
        />
      </div>

      {open && (filtered.length > 0 || query) && (
        <div className="absolute z-50 mt-1 w-full min-w-[200px] rounded-md border border-slate-200 bg-white shadow-lg max-h-52 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400 italic">No matches</p>
          ) : (
            filtered.map((opt) => (
              <button
                key={opt}
                className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                onMouseDown={(e) => { e.preventDefault(); toggle(opt); setQuery('') }}
              >
                {opt}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ── Status bar ────────────────────────────────────────────────────────────────
function StatusBar({ row }) {
  const total = STATUS_COLS.reduce((s, c) => s + (row[c.key] ?? 0), 0)
  if (total === 0) return <span className="text-xs text-slate-300">No data</span>
  return (
    <div className="flex h-3 w-full rounded-full overflow-hidden gap-px min-w-[120px]" title="Time per status">
      {STATUS_COLS.map(({ key, label, color }) => {
        const val = row[key] ?? 0
        if (val === 0) return null
        const pct = (val / total) * 100
        return (
          <div
            key={key}
            style={{ width: `${pct}%`, background: color, minWidth: 2 }}
            title={`${label}: ${fmtDuration(val)}`}
          />
        )
      })}
    </div>
  )
}

// ── Expandable status breakdown ───────────────────────────────────────────────
function StatusBreakdown({ row }) {
  const total = STATUS_COLS.reduce((s, c) => s + (row[c.key] ?? 0), 0)
  return (
    <div className="flex flex-wrap gap-2 py-2">
      {STATUS_COLS.map(({ key, label, color }) => {
        const val = row[key] ?? 0
        if (val === 0) return null
        const pct = total > 0 ? Math.round((val / total) * 100) : 0
        return (
          <div key={key} className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
            <span className="text-slate-600 font-medium">{label}</span>
            <span className="text-slate-400">{fmtDuration(val)}</span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-500">{pct}%</span>
          </div>
        )
      })}
    </div>
  )
}

// ── Sort icon ─────────────────────────────────────────────────────────────────
function SortIcon({ active, dir }) {
  if (!active) return <span className="ml-1 text-slate-300">↕</span>
  return <span className="ml-1 text-[#00406C]">{dir === 'asc' ? '↑' : '↓'}</span>
}

// ── Summary stat card ─────────────────────────────────────────────────────────
function StatCard({ label, value, sub, warn }) {
  return (
    <div className={`rounded-lg border p-4 ${warn ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}>
      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-semibold text-slate-900 mt-1">{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function CycleTime() {
  const dispatch  = useDispatch()
  const storedVersion = useSelector((s) => s.filters.productVersion)

  const [versions, setVersions]       = useState([])
  const [rows, setRows]               = useState([])
  const [loading, setLoading]         = useState(true)
  const [error, setError]             = useState(null)

  // Filters (multi-select arrays)
  const [filterMilestone, setFilterMilestone] = useState([])
  const [filterEpic, setFilterEpic]           = useState([])
  const [filterAssignee, setFilterAssignee]   = useState([])
  const [filterStatus, setFilterStatus]       = useState([])

  // Sort
  const [sortKey, setSortKey]   = useState('cycle_time_seconds')
  const [sortDir, setSortDir]   = useState('desc')

  // Expanded rows (status breakdown)
  const [expanded, setExpanded] = useState(new Set())

  const activeVersion = storedVersion || versions[0] || null

  useEffect(() => {
    getProductVersionList().then((list) => {
      setVersions(list)
      if (!storedVersion && list.length > 0) dispatch(setProductVersion(list[list.length - 1]))
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeVersion) return
    setLoading(true)
    setError(null)
    setExpanded(new Set())
    fetchCycleTimeData(activeVersion).then(({ data, error: e }) => {
      if (e) { setError(e.message); setLoading(false); return }
      setRows(data ?? [])
      setLoading(false)
    })
  }, [activeVersion])

  // Filter options
  const milestones = useMemo(() => [...new Set(rows.map((r) => r.milestone_name).filter(Boolean))].sort(), [rows])
  const epics      = useMemo(() => [...new Set(rows.map((r) => r.epic_name).filter(Boolean))].sort(), [rows])
  const assignees  = useMemo(() => [...new Set(rows.map((r) => r.assignee_name).filter(Boolean))].sort(), [rows])
  const statuses   = useMemo(() => [...new Set(rows.map((r) => r.current_status).filter(Boolean))].sort(), [rows])

  // Filter + sort
  const visible = useMemo(() => {
    let out = rows
    if (filterMilestone.length) out = out.filter((r) => filterMilestone.includes(r.milestone_name))
    if (filterEpic.length)      out = out.filter((r) => filterEpic.includes(r.epic_name))
    if (filterAssignee.length)  out = out.filter((r) => filterAssignee.includes(r.assignee_name))
    if (filterStatus.length)    out = out.filter((r) => filterStatus.includes(r.current_status))
    return [...out].sort((a, b) => {
      const av = a[sortKey] ?? -1
      const bv = b[sortKey] ?? -1
      const cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [rows, filterMilestone, filterEpic, filterAssignee, filterStatus, sortKey, sortDir])

  // Summary stats (from filtered set)
  const completedRows = visible.filter((r) => r.cycle_time_seconds != null && r.cycle_time_seconds > 0)
  const avgCycleTime  = completedRows.length
    ? completedRows.reduce((s, r) => s + r.cycle_time_seconds, 0) / completedRows.length
    : null
  const maxCycleTime  = completedRows.length
    ? Math.max(...completedRows.map((r) => r.cycle_time_seconds))
    : null
  const totalRejections = visible.reduce((s, r) => s + (r.qa_rejection_count ?? 0), 0)
  const avgRejections   = visible.length ? (totalRejections / visible.length).toFixed(1) : '—'

  function toggleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('desc') }
  }

  function toggleExpand(id) {
    setExpanded((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const Th = ({ label, sortable, sk, className = '' }) => (
    <th
      className={`px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wide whitespace-nowrap ${sortable ? 'cursor-pointer select-none hover:text-slate-700' : ''} ${className}`}
      onClick={sortable ? () => toggleSort(sk) : undefined}
    >
      {label}{sortable && <SortIcon active={sortKey === sk} dir={sortDir} />}
    </th>
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-2xl font-semibold text-slate-900">Cycle Time Analytics</p>
          <p className="text-sm text-slate-500 mt-1">Task flow metrics calculated from task_events history</p>
        </div>
        <select
          value={activeVersion ?? ''}
          onChange={(e) => dispatch(setProductVersion(e.target.value))}
          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#00406C]"
        >
          {versions.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-400">Loading…</div>
      ) : (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatCard label="Tasks Analyzed" value={visible.length} sub={activeVersion} />
            <StatCard label="Avg Cycle Time" value={avgCycleTime ? fmtDuration(avgCycleTime) : '—'} sub="first In Progress → QA Approved" />
            <StatCard label="Longest Cycle" value={maxCycleTime ? fmtDuration(maxCycleTime) : '—'} sub="full journey" />
            <StatCard label="Avg QA Rejections" value={avgRejections} sub={`${totalRejections} total rejections`} warn={Number(avgRejections) >= 2} />
          </div>

          {/* Filters */}
          <div className="flex flex-wrap gap-3 items-start">
            <MultiSelectFilter label="Milestones" options={milestones} selected={filterMilestone} onChange={setFilterMilestone} />
            <MultiSelectFilter label="Epics"      options={epics}      selected={filterEpic}      onChange={setFilterEpic}      />
            <MultiSelectFilter label="Assignees"  options={assignees}  selected={filterAssignee}  onChange={setFilterAssignee}  />
            <MultiSelectFilter label="Statuses"   options={statuses}   selected={filterStatus}    onChange={setFilterStatus}    />
            {(filterMilestone.length || filterEpic.length || filterAssignee.length || filterStatus.length) ? (
              <button
                onClick={() => { setFilterMilestone([]); setFilterEpic([]); setFilterAssignee([]); setFilterStatus([]) }}
                className="text-xs text-slate-400 hover:text-slate-600 underline self-center"
              >Clear all</button>
            ) : null}
          </div>

          {/* Legend */}
          <div className="flex flex-wrap gap-3 items-center">
            <span className="text-xs text-slate-400 font-medium">Status bar:</span>
            {STATUS_COLS.map(({ key, label, color }) => (
              <span key={key} className="flex items-center gap-1 text-xs text-slate-500">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color }} />
                {label}
              </span>
            ))}
          </div>

          {/* Table */}
          <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 w-8" />
                  <Th label="Task"         sortable sk="task_name"           />
                  <Th label="Epic"         sortable sk="epic_name"           />
                  <Th label="Assignee"     sortable sk="assignee_name"       />
                  <Th label="Current Status" sortable sk="current_status"    />
                  <Th label="Cycle Time"   sortable sk="cycle_time_seconds"  />
                  <Th label="QA Rejected"  sortable sk="qa_rejection_count"  />
                  <Th label="Status Breakdown" className="min-w-[180px]"     />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-14 text-center text-slate-400 text-sm">
                      No tasks found. Make sure the SQL view has been created in Supabase and tasks have event history.
                    </td>
                  </tr>
                ) : (
                  visible.map((row) => {
                    const isOpen = expanded.has(row.task_id)
                    return (
                      <>
                        <tr
                          key={row.task_id}
                          className={`hover:bg-slate-50 cursor-pointer ${isOpen ? 'bg-slate-50' : ''}`}
                          onClick={() => toggleExpand(row.task_id)}
                        >
                          {/* Expand toggle */}
                          <td className="px-4 py-3 text-slate-400 text-xs select-none">
                            {isOpen ? '▾' : '▸'}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800 max-w-[220px]">
                            <span className="line-clamp-2 leading-snug">{row.task_name}</span>
                          </td>
                          <td className="px-4 py-3 text-slate-500 max-w-[140px]">
                            <span className="truncate block">{row.epic_name ?? '—'}</span>
                          </td>
                          <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{row.assignee_name ?? '—'}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-full px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-600 whitespace-nowrap">
                              {row.current_status ?? '—'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800 tabular-nums whitespace-nowrap">
                            {fmtDuration(row.cycle_time_seconds)}
                            {row.first_in_progress_at && (
                              <p className="text-[10px] text-slate-400 font-normal mt-0.5">
                                {fmtDate(row.first_in_progress_at)} → {fmtDate(row.last_qa_approved_at)}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center tabular-nums">
                            {row.qa_rejection_count > 0 ? (
                              <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold ${row.qa_rejection_count >= 3 ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-700'}`}>
                                {row.qa_rejection_count}
                              </span>
                            ) : (
                              <span className="text-slate-300 text-xs">0</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBar row={row} />
                          </td>
                        </tr>
                        {isOpen && (
                          <tr key={`${row.task_id}-detail`} className="bg-slate-50 border-b border-slate-100">
                            <td />
                            <td colSpan={8} className="px-4 pb-3 pt-0">
                              <StatusBreakdown row={row} />
                            </td>
                          </tr>
                        )}
                      </>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
