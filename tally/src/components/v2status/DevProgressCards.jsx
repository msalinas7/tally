import { useState } from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { BUCKET_COLORS, PIPELINE_SUB_STATUSES } from '../../lib/v2status/aggregations'

// ── shared bucket order & labels ─────────────────────────────────────────────
const BUCKET_ORDER  = ['Complete', 'In QA', 'In development', 'Needs attention', 'Not started']
const BUCKET_LABELS = {
  Complete:          'Done',
  'In QA':           'In QA review',
  'In development':  'In progress',
  'Needs attention': 'Blocked',
  'Not started':     'Not started',
}

const AVATAR_COLORS = ['#00406C', '#29ABE0', '#8CC63F', '#7C3AED', '#DB2777', '#D97706']
function avatarColor(name) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

// ── Tooltip ───────────────────────────────────────────────────────────────────
function PieTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const { name, value, total } = payload[0].payload
  const pct = total ? Math.round((value / total) * 100) : 0
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
      <p className="font-semibold text-slate-700 mb-0.5">{BUCKET_LABELS[name] ?? name}</p>
      <p className="text-slate-500">{value} task{value !== 1 ? 's' : ''} · <span className="font-medium text-slate-700">{pct}%</span></p>
    </div>
  )
}

// ── Shared stacked bar ────────────────────────────────────────────────────────
function StackedBar({ buckets, total }) {
  const segments = BUCKET_ORDER.map((k) => ({ k, count: buckets[k] ?? 0 })).filter((s) => s.count > 0)
  if (!segments.length) return null
  return (
    <div className="h-2 rounded-full overflow-hidden flex gap-px">
      {segments.map(({ k, count }) => (
        <div
          key={k}
          style={{ width: `${(count / (total || 1)) * 100}%`, backgroundColor: BUCKET_COLORS[k] }}
          className="h-full"
          title={`${BUCKET_LABELS[k]}: ${count}`}
        />
      ))}
    </div>
  )
}

// ── Bucket breakdown rows (same style as OverallProgressCard) ─────────────────
function BucketRows({ buckets, total, subStatuses = {}, showSubs = false, onToggleSubs }) {
  return (
    <div className="space-y-2">
      {BUCKET_ORDER.map((key) => {
        const count = buckets[key] ?? 0
        if (count === 0) return null
        const segPct = total ? Math.round((count / total) * 100) : 0
        const isInDev = key === 'In development'
        const subRows = isInDev ? PIPELINE_SUB_STATUSES.filter((s) => (subStatuses[s.key] ?? 0) > 0) : []

        return (
          <div key={key}>
            <div
              className={`flex items-center gap-3 ${isInDev && subRows.length > 0 ? 'cursor-pointer select-none' : ''}`}
              onClick={isInDev && subRows.length > 0 ? onToggleSubs : undefined}
            >
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: BUCKET_COLORS[key] }} />
              <span className="text-xs text-slate-600 flex-1 leading-none flex items-center gap-1">
                {BUCKET_LABELS[key]}
                {isInDev && subRows.length > 0 && (
                  <svg className="w-3 h-3 text-slate-400 transition-transform" style={{ transform: showSubs ? 'rotate(180deg)' : 'rotate(0deg)' }}
                    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                )}
              </span>
              <div className="w-20 h-1.5 rounded-full bg-slate-100 overflow-hidden shrink-0">
                <div className="h-full rounded-full" style={{ width: `${segPct}%`, background: BUCKET_COLORS[key] }} />
              </div>
              <span className="text-xs tabular-nums text-slate-400 w-5 text-right shrink-0">{count}</span>
              <span className="text-xs tabular-nums font-medium text-slate-600 w-8 text-right shrink-0">{segPct}%</span>
            </div>

            {isInDev && subRows.length > 0 && showSubs && (
              <div className="mt-1 ml-5 space-y-1">
                {subRows.map(({ key: sKey, label }) => {
                  const sCount = subStatuses[sKey] ?? 0
                  const sPct = total ? Math.round((sCount / total) * 100) : 0
                  return (
                    <div key={sKey} className="flex items-center gap-3">
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                      <span className="text-[11px] text-slate-400 flex-1 leading-none">{label}</span>
                      <div className="w-20 h-1 rounded-full bg-slate-100 overflow-hidden shrink-0">
                        <div className="h-full rounded-full bg-slate-300" style={{ width: `${sPct}%` }} />
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-400 w-5 text-right shrink-0">{sCount}</span>
                      <span className="text-[11px] tabular-nums text-slate-400 w-8 text-right shrink-0">{sPct}%</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Slide 0: Overall ──────────────────────────────────────────────────────────
function OverallSlide({ pct, complete, total, buckets, subStatuses }) {
  const [subOpen, setSubOpen] = useState(false)

  const segments = BUCKET_ORDER
    .map((key) => ({ name: key, value: buckets[key] ?? 0, total }))
    .filter((s) => s.value > 0)
  const chartData = segments.length > 0 ? segments : [{ name: 'Not started', value: 1, total: 0 }]

  return (
    <div className="flex items-stretch min-h-[160px]">
      {/* Donut */}
      <div className="flex items-center justify-center px-6 border-r border-slate-100">
        <div className="relative" style={{ width: 110, height: 110 }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={chartData} cx="50%" cy="50%" innerRadius="58%" outerRadius="78%"
                startAngle={90} endAngle={-270} dataKey="value" strokeWidth={0}
                paddingAngle={segments.length > 1 ? 1.5 : 0}>
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={BUCKET_COLORS[entry.name] ?? '#E1EAF0'} />
                ))}
              </Pie>
              <Tooltip content={<PieTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-2xl font-bold text-slate-900 leading-none">{pct}%</span>
            <span className="text-[9px] font-medium text-slate-400 mt-0.5 uppercase tracking-wide">done</span>
          </div>
        </div>
      </div>

      {/* Breakdown */}
      <div className="flex-1 p-5 flex flex-col justify-between min-w-0">
        <BucketRows
          buckets={buckets}
          total={total}
          subStatuses={subStatuses}
          showSubs={subOpen}
          onToggleSubs={() => setSubOpen((o) => !o)}
        />
        <div className="mt-4">
          <StackedBar buckets={buckets} total={total} />
        </div>
      </div>
    </div>
  )
}

// ── Slide 1..N: Per developer ─────────────────────────────────────────────────
function DevSlide({ engineer, engineerFirst, pct, complete, total, buckets, subStatuses, isSelected, onToggleFilter }) {
  const [subOpen, setSubOpen] = useState(false)
  const initials = engineer === '(Unassigned)'
    ? '?'
    : engineer.split(' ').map((w) => w[0]).slice(0, 2).join('')
  const color = avatarColor(engineer)

  return (
    <div className="flex items-stretch min-h-[160px]">
      {/* Avatar + % */}
      <div className="flex flex-col items-center justify-center gap-2 px-6 border-r border-slate-100">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold text-white"
          style={{ backgroundColor: color }}
        >
          {initials}
        </div>
        <span className={`text-2xl font-bold leading-none ${pct === 100 ? 'text-[#8CC63F]' : 'text-slate-900'}`}>
          {pct}%
        </span>
        <span className="text-[10px] font-medium text-slate-400 uppercase tracking-wide">done</span>
      </div>

      {/* Breakdown */}
      <div className="flex-1 p-5 flex flex-col justify-between min-w-0">
        <BucketRows
          buckets={buckets}
          total={total}
          subStatuses={subStatuses}
          showSubs={subOpen}
          onToggleSubs={() => setSubOpen((o) => !o)}
        />
        <div className="mt-4 flex items-center gap-3">
          <div className="flex-1">
            <StackedBar buckets={buckets} total={total} />
          </div>
          <button
            type="button"
            onClick={onToggleFilter}
            className={[
              'shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors border',
              isSelected
                ? 'bg-[#00406C] text-white border-[#00406C]'
                : 'bg-white text-[#00406C] border-[#00406C]/40 hover:border-[#00406C]',
            ].join(' ')}
          >
            {isSelected ? 'Filtering ✓' : 'Filter page'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main carousel export ──────────────────────────────────────────────────────
export default function DevProgressCards({ overall, groups, selectedEngineer, onSelect }) {
  const [idx, setIdx] = useState(0)
  // slides: index 0 = overall, 1..N = engineers
  const slides = [null, ...groups]   // null = overall slide
  const total = slides.length

  const prev = () => setIdx((i) => (i - 1 + total) % total)
  const next = () => setIdx((i) => (i + 1) % total)

  const isOverall = idx === 0
  const devEntry  = isOverall ? null : slides[idx]

  const slideLabel = isOverall
    ? 'Overall Progress'
    : (devEntry?.engineerFirst ?? devEntry?.engineer ?? '')

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
        <div>
          <p className="text-sm font-semibold text-slate-800">{slideLabel}</p>
          <p className="text-xs text-slate-400 mt-0.5">
            {isOverall
              ? `${overall.total} tasks total`
              : `${devEntry?.total ?? 0} tasks · ${devEntry?.complete ?? 0} complete`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={prev} className="rounded-md border border-slate-200 px-2.5 py-1 text-slate-500 hover:bg-slate-50 text-sm">‹</button>
          <span className="text-xs text-slate-400 tabular-nums">{idx + 1} / {total}</span>
          <button onClick={next} className="rounded-md border border-slate-200 px-2.5 py-1 text-slate-500 hover:bg-slate-50 text-sm">›</button>
        </div>
      </div>

      {/* Slide body */}
      {isOverall ? (
        <OverallSlide {...overall} />
      ) : (
        <DevSlide
          {...devEntry}
          isSelected={
            selectedEngineer
              ? (devEntry?.engineerFirst ?? '').toLowerCase() === selectedEngineer.toLowerCase()
              : false
          }
          onToggleFilter={() => {
            const isActive = selectedEngineer &&
              (devEntry?.engineerFirst ?? '').toLowerCase() === selectedEngineer.toLowerCase()
            onSelect(isActive ? '' : devEntry?.engineerFirst ?? '')
          }}
        />
      )}

      {/* Dot indicators */}
      <div className="flex justify-center gap-1.5 py-3 border-t border-slate-50">
        {slides.map((_, i) => (
          <button
            key={i}
            onClick={() => setIdx(i)}
            className={`rounded-full transition-all ${
              i === idx ? 'bg-[#00406C] w-3 h-1.5' : 'bg-slate-200 w-1.5 h-1.5'
            }`}
          />
        ))}
      </div>
    </div>
  )
}
