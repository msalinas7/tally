import { useState, useEffect, useCallback } from 'react'
import { fetchOpCosts, insertOpCost, updateOpCost, deleteOpCost } from '../lib/queries/opCosts'
import { fetchReleases } from '../lib/queries/budget'

// ── Constants ──────────────────────────────────────────────────────────────────
const CATEGORIES = ['Infrastructure', 'Developer Accounts', 'Communication', 'Tooling', 'Design', 'Other']

const BILLING_TYPE = {
  monthly:  { label: 'Monthly',   cls: 'bg-blue-100 text-blue-700' },
  annual:   { label: 'Annual',    cls: 'bg-purple-100 text-purple-700' },
  one_time: { label: 'One-time',  cls: 'bg-slate-100 text-slate-600' },
}

const EMPTY_FORM = {
  name: '', category: 'Infrastructure', billing_type: 'monthly',
  amount: '', currency: 'USD', billing_date: '', release_id: '', notes: '',
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function fmtCurrency(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)
}

function fmtDate(d) {
  if (!d) return '—'
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function monthKey(dateStr) {
  if (!dateStr) return ''
  return dateStr.slice(0, 7) // "YYYY-MM"
}

function currentMonthKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function currentYearKey() {
  return String(new Date().getFullYear())
}

// ── Summary cards ──────────────────────────────────────────────────────────────
function SummaryCards({ rows }) {
  const thisMonth = currentMonthKey()
  const thisYear  = currentYearKey()

  const monthlyTotal = rows
    .filter((r) => monthKey(r.billing_date) === thisMonth)
    .reduce((s, r) => s + Number(r.amount), 0)

  const yearlyTotal = rows
    .filter((r) => r.billing_date?.startsWith(thisYear))
    .reduce((s, r) => s + Number(r.amount), 0)

  const recurringMonthly = rows
    .filter((r) => r.billing_type === 'monthly')
    .reduce((acc, r) => {
      // sum unique services by most recent entry
      if (!acc.seen.has(r.name)) { acc.seen.add(r.name); acc.total += Number(r.amount) }
      return acc
    }, { seen: new Set(), total: 0 }).total

  const annualTotal = rows
    .filter((r) => r.billing_type === 'annual')
    .reduce((s, r) => s + Number(r.amount), 0)

  const cards = [
    { label: 'This Month',           value: fmtCurrency(monthlyTotal),    sub: new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' }), color: '#00406C' },
    { label: 'This Year',            value: fmtCurrency(yearlyTotal),     sub: currentYearKey() + ' total',                                            color: '#29ABE0' },
    { label: 'Monthly Recurring',    value: fmtCurrency(recurringMonthly),sub: 'per month (active services)',                                          color: '#8CC63F' },
    { label: 'Annual Subscriptions', value: fmtCurrency(annualTotal),     sub: 'all annual entries',                                                   color: '#6366f1' },
  ]

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
      {cards.map((c) => (
        <div key={c.label} className="bg-white rounded-xl border border-slate-200 shadow-sm px-5 py-4">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 mb-1">{c.label}</p>
          <p className="text-2xl font-bold" style={{ color: c.color }}>{c.value}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{c.sub}</p>
        </div>
      ))}
    </div>
  )
}

// ── Add / Edit modal ───────────────────────────────────────────────────────────
function CostModal({ item, releases, onClose, onSave }) {
  const [form, setForm] = useState(item ? { ...item, release_id: item.release_id ?? '' } : { ...EMPTY_FORM })
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState(null)

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const handleSave = async () => {
    if (!form.name.trim())    { setError('Name is required.');         return }
    if (!form.amount)         { setError('Amount is required.');        return }
    if (!form.billing_date)   { setError('Billing date is required.');  return }
    setSaving(true); setError(null)
    const payload = {
      ...form,
      amount:     Number(form.amount),
      release_id: form.release_id ? Number(form.release_id) : null,
    }
    const { data, error: err } = item?.id
      ? await updateOpCost(item.id, payload)
      : await insertOpCost(payload)
    setSaving(false)
    if (err) { setError(err.message); return }
    onSave(data)
  }

  const inputCls = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#29ABE0]/40 focus:border-[#29ABE0]'
  const labelCls = 'block text-xs font-semibold text-slate-500 mb-1 uppercase tracking-wide'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">{item?.id ? 'Edit Cost' : 'Add Cost'}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-6 py-5 flex flex-col gap-4">
          {/* Name + Category */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Service name *</label>
              <input className={inputCls} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. AWS" />
            </div>
            <div>
              <label className={labelCls}>Category</label>
              <select className={inputCls} value={form.category} onChange={(e) => set('category', e.target.value)}>
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>

          {/* Billing type + Amount + Currency */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Billing type *</label>
              <select className={inputCls} value={form.billing_type} onChange={(e) => set('billing_type', e.target.value)}>
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
                <option value="one_time">One-time</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Amount *</label>
              <input className={inputCls} type="number" min="0" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <label className={labelCls}>Currency</label>
              <input className={inputCls} value={form.currency} onChange={(e) => set('currency', e.target.value)} placeholder="USD" />
            </div>
          </div>

          {/* Billing date + Release */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Billing date *</label>
              <input className={inputCls} type="date" value={form.billing_date} onChange={(e) => set('billing_date', e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Release (optional)</label>
              <select className={inputCls} value={form.release_id} onChange={(e) => set('release_id', e.target.value)}>
                <option value="">— none —</option>
                {releases.map((r) => <option key={r.id} value={r.id}>{r.version_name}</option>)}
              </select>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className={labelCls}>Notes</label>
            <textarea className={inputCls} rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional details…" />
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-100">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-5 py-2 rounded-lg text-sm font-semibold text-white bg-[#00406C] hover:bg-[#005a96] disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function OpCosts() {
  const [rows,       setRows]       = useState([])
  const [releases,   setReleases]   = useState([])
  const [loading,    setLoading]    = useState(true)
  const [modal,      setModal]      = useState(null) // null | 'add' | item object
  const [filterType, setFilterType] = useState('all')
  const [filterCat,  setFilterCat]  = useState('all')
  const [search,     setSearch]     = useState('')
  const [deleting,   setDeleting]   = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data: costs }, { data: rels }] = await Promise.all([
      fetchOpCosts(),
      fetchReleases(),
    ])
    setRows(costs ?? [])
    setReleases(rels ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const handleSave = (saved) => {
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === saved.id)
      return idx >= 0 ? prev.map((r) => r.id === saved.id ? saved : r) : [saved, ...prev]
    })
    setModal(null)
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this cost entry?')) return
    setDeleting(id)
    await deleteOpCost(id)
    setRows((prev) => prev.filter((r) => r.id !== id))
    setDeleting(null)
  }

  // Filtering
  const filtered = rows.filter((r) => {
    if (filterType !== 'all' && r.billing_type !== filterType) return false
    if (filterCat  !== 'all' && r.category !== filterCat)       return false
    if (search && !r.name.toLowerCase().includes(search.toLowerCase()) &&
                  !(r.notes ?? '').toLowerCase().includes(search.toLowerCase())) return false
    return true
  })

  const categories = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort()

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Operational Costs</h1>
          <p className="mt-0.5 text-sm text-slate-500">Track monthly, annual, and one-time service costs</p>
        </div>
        <button
          onClick={() => setModal('add')}
          className="flex items-center gap-2 rounded-lg bg-[#00406C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005a96] shadow-sm"
        >
          <span className="text-lg leading-none">+</span> Add Cost
        </button>
      </div>

      {/* Summary */}
      {!loading && <SummaryCards rows={rows} />}

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <input
          type="search"
          placeholder="Search…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 w-48 focus:outline-none focus:ring-1 focus:ring-[#29ABE0]"
        />
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#29ABE0]"
        >
          <option value="all">All types</option>
          <option value="monthly">Monthly</option>
          <option value="annual">Annual</option>
          <option value="one_time">One-time</option>
        </select>
        <select
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#29ABE0]"
        >
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <span className="text-xs text-slate-400 ml-auto">{filtered.length} entries</span>
      </div>

      {/* Table */}
      {loading ? (
        <p className="text-sm text-slate-400">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-16 text-center text-slate-400 text-sm">
          {rows.length === 0 ? 'No cost entries yet. Click "Add Cost" to get started.' : 'No entries match your filters.'}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-left">
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide">Service</th>
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide">Category</th>
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide">Type</th>
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide text-right">Amount</th>
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide">Date</th>
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide">Release</th>
                <th className="px-4 py-3 font-semibold text-slate-500 text-xs uppercase tracking-wide">Notes</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((row) => {
                const bt = BILLING_TYPE[row.billing_type] ?? { label: row.billing_type, cls: 'bg-slate-100 text-slate-600' }
                return (
                  <tr key={row.id} className="hover:bg-slate-50 transition-colors group">
                    <td className="px-4 py-3 font-medium text-slate-800">{row.name}</td>
                    <td className="px-4 py-3 text-slate-500">{row.category}</td>
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${bt.cls}`}>{bt.label}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-800">
                      {fmtCurrency(row.amount, row.currency)}
                    </td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtDate(row.billing_date)}</td>
                    <td className="px-4 py-3 text-slate-400 text-xs">{row.releases?.version_name ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-400 text-xs max-w-[180px] truncate" title={row.notes}>{row.notes || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity justify-end">
                        <button
                          onClick={() => setModal(row)}
                          className="text-xs text-slate-500 hover:text-[#00406C] font-medium"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDelete(row.id)}
                          disabled={deleting === row.id}
                          className="text-xs text-red-400 hover:text-red-600 font-medium"
                        >
                          {deleting === row.id ? '…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modal && (
        <CostModal
          item={modal === 'add' ? null : modal}
          releases={releases}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  )
}
