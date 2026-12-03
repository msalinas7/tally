import { useState, useEffect, useCallback } from 'react'
import { fetchRiskIssues, insertRiskIssue, updateRiskIssue, deleteRiskIssue } from '../lib/queries/riskIssues'
import { supabase } from '../lib/supabase'

// ─── Colour tokens ─────────────────────────────────────────────────────────
const RATING = {
  Critical: { border: '#dc2626', bg: '#fef2f2', badge: 'bg-red-100 text-red-700',   dot: 'bg-red-500',    label: 'Critical' },
  High:     { border: '#d97706', bg: '#fffbeb', badge: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500',  label: 'High'     },
  Medium:   { border: '#ca8a04', bg: '#fefce8', badge: 'bg-yellow-100 text-yellow-700', dot: 'bg-yellow-500', label: 'Medium' },
  Low:      { border: '#16a34a', bg: '#f0fdf4', badge: 'bg-green-100 text-green-700', dot: 'bg-green-500',  label: 'Low'     },
}
const RATING_ORDER = ['Critical', 'High', 'Medium', 'Low']

const STATUS_PILL = {
  Open:        'bg-blue-100 text-blue-700',
  Monitoring:  'bg-purple-100 text-purple-700',
  'In Progress':'bg-cyan-100 text-cyan-700',
  Resolved:    'bg-green-100 text-green-700',
  Closed:      'bg-slate-100 text-slate-500',
  Accepted:    'bg-orange-100 text-orange-700',
}

const ACTIVE_STATUSES = ['Open', 'Monitoring', 'In Progress', 'Accepted']

function daysAgo(dateStr) {
  if (!dateStr) return null
  const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000)
  return diff
}

function fmtDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// ─── Summary bar ───────────────────────────────────────────────────────────
function SummaryBar({ items }) {
  const counts = RATING_ORDER.reduce((acc, r) => {
    acc[r] = items.filter((i) => i.rating === r).length
    return acc
  }, {})
  return (
    <div className="flex gap-3 flex-wrap">
      {RATING_ORDER.map((r) => {
        const cfg = RATING[r]
        return (
          <div
            key={r}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 shadow-sm border border-slate-200/60"
            style={{ backgroundColor: cfg.bg, borderLeftColor: cfg.border, borderLeftWidth: 4 }}
          >
            <span className={`inline-block w-2 h-2 rounded-full ${cfg.dot}`} />
            <span className="text-sm font-semibold text-slate-700">{r}</span>
            <span className="text-xl font-bold" style={{ color: cfg.border }}>{counts[r]}</span>
          </div>
        )
      })}
    </div>
  )
}

// ─── Single card ───────────────────────────────────────────────────────────
function RiskCard({ item, onClick }) {
  const cfg = RATING[item.rating] ?? RATING.Low
  const days = daysAgo(item.date_raised)
  return (
    <button
      type="button"
      onClick={() => onClick(item)}
      className="w-full text-left rounded-xl bg-white border border-slate-200 shadow-sm hover:shadow-md transition-shadow overflow-hidden"
      style={{ borderLeftColor: cfg.border, borderLeftWidth: 4 }}
    >
      <div className="p-4">
        {/* Top row */}
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full ${
              item.type === 'Issue' ? 'bg-rose-100 text-rose-700' : 'bg-indigo-100 text-indigo-700'
            }`}>
              {item.type === 'Issue' ? 'ISSUE' : 'RISK'}
            </span>
            <span className="text-[10px] font-mono text-slate-400">{item.id}</span>
          </div>
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_PILL[item.status] ?? 'bg-slate-100 text-slate-500'}`}>
            {item.status}
          </span>
        </div>

        {/* Title */}
        <p className="font-semibold text-slate-800 text-sm leading-snug mb-1 line-clamp-2">{item.title}</p>

        {/* Description */}
        {item.description && (
          <p className="text-xs text-slate-500 leading-relaxed line-clamp-2 mb-3">{item.description}</p>
        )}

        {/* Meta row */}
        <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500">
          {item.category && (
            <span className="bg-slate-100 text-slate-600 rounded-full px-2 py-0.5 font-medium">{item.category}</span>
          )}
          {item.releases?.version_name && (
            <span className="flex items-center gap-1">
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" /></svg>
              {item.releases.version_name}
            </span>
          )}
          {item.owner && (
            <span className="flex items-center gap-1">
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
              {item.owner}
            </span>
          )}
          {days !== null && (
            <span className="ml-auto text-slate-400">{days === 0 ? 'Today' : `${days}d open`}</span>
          )}
        </div>
      </div>
    </button>
  )
}

// ─── Rating group ─────────────────────────────────────────────────────────
function RatingGroup({ rating, items, onSelect }) {
  const cfg = RATING[rating]
  if (!items.length) return null
  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <span className={`w-2.5 h-2.5 rounded-full ${cfg.dot}`} />
        <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wide">{rating}</h2>
        <span className="text-xs text-slate-400">({items.length})</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((item) => (
          <RiskCard key={item.id} item={item} onClick={onSelect} />
        ))}
      </div>
    </div>
  )
}

// ─── Slide-over detail / edit panel ───────────────────────────────────────
const FIELD_LABEL = {
  title: 'Title', type: 'Type', description: 'Description', category: 'Category',
  status: 'Status', owner: 'Owner', date_raised: 'Date Raised', target_date: 'Target Date',
  probability: 'Probability (1–5)', impact: 'Impact (1–5)',
  root_cause: 'Root Cause', response_strategy: 'Response Strategy',
  action_plan: 'Action Plan', workaround: 'Workaround',
  raised_by: 'Raised By', source: 'Source',
  client_informed: 'Client Informed', resolution: 'Resolution',
  lessons_learned: 'Lessons Learned', reference_link: 'Reference Link',
  release_feature: 'Feature / Area',
}

function SlideOver({ item, releases, onClose, onSave, onDelete }) {
  const [editing, setEditing] = useState(!item.id)
  const [form, setForm] = useState({ ...item })
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const isNew = !item.id

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const handleSave = async () => {
    setSaving(true)
    await onSave(form)
    setSaving(false)
  }

  const cfg = RATING[form.rating ?? item.rating] ?? RATING.Low

  const Input = ({ field, type = 'text', options }) => {
    if (options) {
      return (
        <select
          value={form[field] ?? ''}
          onChange={(e) => set(field, e.target.value)}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#29ABE0]"
        >
          <option value="">—</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )
    }
    if (type === 'textarea') {
      return (
        <textarea
          value={form[field] ?? ''}
          onChange={(e) => set(field, e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#29ABE0] resize-none"
        />
      )
    }
    return (
      <input
        type={type}
        value={form[field] ?? ''}
        onChange={(e) => set(field, e.target.value)}
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#29ABE0]"
      />
    )
  }

  const Row = ({ label, children }) => (
    <div>
      <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-1">{label}</p>
      {children}
    </div>
  )

  const Val = ({ v }) => <p className="text-sm text-slate-700">{v || '—'}</p>

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />

      {/* Panel */}
      <div className="relative w-full max-w-xl bg-white shadow-2xl flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100" style={{ borderLeftColor: cfg.border, borderLeftWidth: 4 }}>
          <div className="flex items-center gap-2">
            <span className={`text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full ${
              (form.type ?? item.type) === 'Issue' ? 'bg-rose-100 text-rose-700' : 'bg-indigo-100 text-indigo-700'
            }`}>
              {(form.type ?? item.type) === 'Issue' ? 'ISSUE' : 'RISK'}
            </span>
            {item.id && <span className="text-xs font-mono text-slate-400">{item.id}</span>}
            {(form.rating ?? item.rating) && (
              <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${cfg.badge}`}>
                {form.rating ?? item.rating}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!isNew && !editing && (
              <button
                onClick={() => setEditing(true)}
                className="text-sm font-medium text-[#00406C] hover:text-[#29ABE0] transition-colors"
              >Edit</button>
            )}
            <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {editing ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <Row label="Type">
                  <Input field="type" options={['Issue', 'Risk']} />
                </Row>
                <Row label="Status">
                  <Input field="status" options={['Open', 'In Progress', 'Monitoring', 'Accepted', 'Resolved', 'Closed']} />
                </Row>
              </div>

              <Row label="Title">
                <Input field="title" />
              </Row>

              <Row label="Description">
                <Input field="description" type="textarea" />
              </Row>

              <div className="grid grid-cols-2 gap-4">
                <Row label="Category">
                  <Input field="category" />
                </Row>
                <Row label="Feature / Area">
                  <Input field="release_feature" />
                </Row>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Row label="Release">
                  <select
                    value={form.release_id ?? ''}
                    onChange={(e) => set('release_id', e.target.value ? Number(e.target.value) : null)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#29ABE0]"
                  >
                    <option value="">—</option>
                    {releases.map((r) => <option key={r.id} value={r.id}>{r.version_name}</option>)}
                  </select>
                </Row>
                <Row label="Owner">
                  <Input field="owner" />
                </Row>
              </div>

              {(form.type ?? item.type) === 'Risk' && (
                <div className="grid grid-cols-2 gap-4">
                  <Row label="Probability (1–5)">
                    <Input field="probability" type="number" />
                  </Row>
                  <Row label="Impact (1–5)">
                    <Input field="impact" type="number" />
                  </Row>
                </div>
              )}

              {(form.type ?? item.type) === 'Issue' && (
                <Row label="Impact (1–5)">
                  <Input field="impact" type="number" />
                </Row>
              )}

              <div className="grid grid-cols-2 gap-4">
                <Row label="Date Raised">
                  <Input field="date_raised" type="date" />
                </Row>
                <Row label="Target Date">
                  <Input field="target_date" type="date" />
                </Row>
              </div>

              <Row label="Root Cause">
                <Input field="root_cause" type="textarea" />
              </Row>

              <Row label="Response Strategy">
                <Input field="response_strategy" options={['Avoid', 'Mitigate', 'Transfer', 'Accept', 'Monitor', 'Escalate', 'Resolve']} />
              </Row>

              <Row label="Action Plan">
                <Input field="action_plan" type="textarea" />
              </Row>

              <Row label="Workaround">
                <Input field="workaround" type="textarea" />
              </Row>

              <div className="grid grid-cols-2 gap-4">
                <Row label="Raised By">
                  <Input field="raised_by" />
                </Row>
                <Row label="Source">
                  <Input field="source" />
                </Row>
              </div>

              <Row label="Client Informed">
                <Input field="client_informed" options={['Yes', 'No', 'N/A']} />
              </Row>

              <Row label="Resolution">
                <Input field="resolution" type="textarea" />
              </Row>

              <Row label="Lessons Learned">
                <Input field="lessons_learned" type="textarea" />
              </Row>

              <Row label="Reference Link">
                <Input field="reference_link" />
              </Row>
            </>
          ) : (
            /* Read mode */
            <>
              <div>
                <p className="text-lg font-bold text-slate-800 leading-snug">{item.title}</p>
                {item.description && <p className="mt-1 text-sm text-slate-500 leading-relaxed">{item.description}</p>}
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                <Row label="Status"><Val v={item.status} /></Row>
                <Row label="Rating"><Val v={item.rating} /></Row>
                <Row label="Category"><Val v={item.category} /></Row>
                <Row label="Feature / Area"><Val v={item.release_feature} /></Row>
                <Row label="Release"><Val v={item.releases?.version_name} /></Row>
                <Row label="Owner"><Val v={item.owner} /></Row>
                <Row label="Raised By"><Val v={item.raised_by} /></Row>
                <Row label="Date Raised"><Val v={fmtDate(item.date_raised)} /></Row>
                <Row label="Target Date"><Val v={fmtDate(item.target_date)} /></Row>
                <Row label="Last Reviewed"><Val v={fmtDate(item.last_reviewed)} /></Row>
                {item.type === 'Risk' && (
                  <>
                    <Row label="Probability"><Val v={item.probability} /></Row>
                    <Row label="Impact"><Val v={item.impact} /></Row>
                  </>
                )}
                {item.type === 'Issue' && (
                  <Row label="Impact"><Val v={item.impact} /></Row>
                )}
                <Row label="Score"><Val v={item.score} /></Row>
                <Row label="Client Informed"><Val v={item.client_informed} /></Row>
              </div>

              {item.root_cause && <Row label="Root Cause"><Val v={item.root_cause} /></Row>}
              {item.response_strategy && <Row label="Response Strategy"><Val v={item.response_strategy} /></Row>}
              {item.action_plan && <Row label="Action Plan"><Val v={item.action_plan} /></Row>}
              {item.workaround && <Row label="Workaround"><Val v={item.workaround} /></Row>}
              {item.resolution && <Row label="Resolution"><Val v={item.resolution} /></Row>}
              {item.lessons_learned && <Row label="Lessons Learned"><Val v={item.lessons_learned} /></Row>}
              {item.reference_link && (
                <Row label="Reference">
                  <a href={item.reference_link} target="_blank" rel="noopener noreferrer"
                    className="text-sm text-[#29ABE0] hover:underline truncate block">
                    {item.reference_link}
                  </a>
                </Row>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 px-6 py-4 flex items-center justify-between gap-3">
          {editing ? (
            <>
              <div>
                {!isNew && (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">Sure?</span>
                      <button onClick={() => onDelete(item.id)} className="text-xs font-semibold text-red-600 hover:text-red-700">Yes, delete</button>
                      <button onClick={() => setConfirmDelete(false)} className="text-xs text-slate-400">Cancel</button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDelete(true)} className="text-sm text-red-500 hover:text-red-700">Delete</button>
                  )
                )}
              </div>
              <div className="flex gap-2">
                {!isNew && <button onClick={() => { setEditing(false); setForm({ ...item }) }} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Cancel</button>}
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="rounded-lg bg-[#00406C] px-5 py-2 text-sm font-medium text-white hover:bg-[#003055] disabled:opacity-60"
                >
                  {saving ? 'Saving…' : isNew ? 'Create' : 'Save Changes'}
                </button>
              </div>
            </>
          ) : (
            <button onClick={onClose} className="ml-auto rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Close</button>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Main page ─────────────────────────────────────────────────────────────
export default function RiskIssues() {
  const [items, setItems] = useState([])
  const [releases, setReleases] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showClosed, setShowClosed] = useState(false)
  const [selected, setSelected] = useState(null)   // item being viewed/edited
  const [newType, setNewType] = useState(null)      // 'Issue' | 'Risk' → creates new

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data: ri, error: riErr }, { data: rl }] = await Promise.all([
      fetchRiskIssues(),
      supabase.from('releases').select('id, version_name').order('id'),
    ])
    if (riErr) setError(riErr.message)
    else { setItems(ri ?? []); setError(null) }
    setReleases(rl ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const visible = showClosed
    ? items
    : items.filter((i) => ACTIVE_STATUSES.includes(i.status))

  const grouped = RATING_ORDER.reduce((acc, r) => {
    acc[r] = visible.filter((i) => i.rating === r)
    return acc
  }, {})

  const handleSave = async (form) => {
    const isNew = !form.id
    if (isNew) {
      const { data, error: e } = await insertRiskIssue(form)
      if (!e && data) { setItems((prev) => [data, ...prev]); setSelected(null); setNewType(null) }
      else if (e) alert(e.message)
    } else {
      const { data, error: e } = await updateRiskIssue(form.id, form)
      if (!e && data) {
        setItems((prev) => prev.map((i) => i.id === data.id ? data : i))
        setSelected(data)
      } else if (e) alert(e.message)
    }
  }

  const handleDelete = async (id) => {
    const { error: e } = await deleteRiskIssue(id)
    if (!e) {
      setItems((prev) => prev.filter((i) => i.id !== id))
      setSelected(null)
    } else alert(e.message)
  }

  const openNew = (type) => {
    setNewType(type)
    setSelected({ type, status: 'Open', title: '', date_raised: new Date().toISOString().slice(0, 10) })
  }

  const totalActive = items.filter((i) => ACTIVE_STATUSES.includes(i.status)).length
  const totalClosed = items.filter((i) => !ACTIVE_STATUSES.includes(i.status)).length

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-[#001828]">Risk & Issues</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {totalActive} active · {totalClosed} resolved/closed
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowClosed((v) => !v)}
            className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              showClosed ? 'bg-slate-700 text-white border-slate-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {showClosed ? 'Showing all' : 'Show resolved'}
          </button>
          <button
            onClick={() => openNew('Issue')}
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
          >
            + New Issue
          </button>
          <button
            onClick={() => openNew('Risk')}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
          >
            + New Risk
          </button>
        </div>
      </div>

      {/* Summary bar */}
      {!loading && <SummaryBar items={visible} />}

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center h-48 text-slate-400 text-sm">Loading…</div>
      ) : error ? (
        <div className="rounded-xl bg-red-50 border border-red-200 p-6 text-red-700 text-sm">{error}</div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-slate-400">
          <svg className="w-10 h-10 mb-3 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          <p className="text-sm font-medium">No active risks or issues</p>
          {!showClosed && totalClosed > 0 && (
            <button onClick={() => setShowClosed(true)} className="mt-2 text-xs text-[#29ABE0] hover:underline">
              Show {totalClosed} resolved item{totalClosed > 1 ? 's' : ''}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {RATING_ORDER.map((r) => (
            <RatingGroup key={r} rating={r} items={grouped[r]} onSelect={setSelected} />
          ))}
        </div>
      )}

      {/* Slide-over */}
      {selected && (
        <SlideOver
          item={selected}
          releases={releases}
          onClose={() => { setSelected(null); setNewType(null) }}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}
    </div>
  )
}
