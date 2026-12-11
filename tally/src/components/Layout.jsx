import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useState } from 'react'
import { signOut } from '../lib/auth'
import { useAuth } from './AuthGuard'

const ADMIN_EMAIL = 'maria.salinas@puzzle.tech'

const TOP_NAV = [
  { to: '/release-status', label: 'Release Status' },
  { to: '/dashboard',      label: 'Dashboard' },
  { to: '/delivery',       label: 'Timeline' },
  { to: '/budget',         label: 'Budget Tracker' },
]

const BACKLOG_GROUP = [
  { to: '/releases',    label: 'Release Register' },
  { to: '/milestones',  label: 'Milestones' },
  { to: '/epics',       label: 'Epics' },
  { to: '/backlog',     label: 'Backlog' },
  { to: '/analytics',   label: 'Cycle Time' },
  { to: '/risks',       label: 'Risk & Issues' },
  { to: '/op-costs',   label: 'Op Costs' },
  { to: '/dependencies', label: 'Dependencies',   adminOnly: true },
  { to: '/planning',    label: 'Planning Config',  adminOnly: true },
]

function NavItem({ to, label, collapsed }) {
  return (
    <NavLink
      to={to}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        [
          'rounded-md px-3 py-2 text-sm font-medium transition-colors flex items-center gap-2',
          isActive
            ? 'bg-[#29ABE0]/20 text-white border-l-2 border-[#29ABE0]'
            : 'text-white/70 hover:bg-white/8 hover:text-white border-l-2 border-transparent',
          collapsed ? 'justify-center' : '',
        ].join(' ')
      }
    >
      {collapsed ? label.charAt(0) : label}
    </NavLink>
  )
}

// Chevron-left / chevron-right icon
function ChevronIcon({ left }) {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d={left ? 'M15 19l-7-7 7-7' : 'M9 5l7 7-7 7'} />
    </svg>
  )
}

export default function Layout() {
  const { user } = useAuth()
  const email = user?.email ?? ''
  const avatarUrl = user?.user_metadata?.avatar_url
  const isAdmin = email.toLowerCase() === ADMIN_EMAIL
  const location = useLocation()

  const groupRoutes = BACKLOG_GROUP.map((i) => i.to)
  const groupActive = groupRoutes.some((r) => location.pathname.startsWith(r))
  const [groupOpen, setGroupOpen] = useState(groupActive)
  const [collapsed, setCollapsed] = useState(false)

  const visibleGroupItems = BACKLOG_GROUP.filter((i) => !i.adminOnly || isAdmin)

  const sideW = collapsed ? 56 : 240

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#FCFCFC' }}>
      <aside
        className="fixed left-0 top-0 flex h-screen flex-col bg-[#00406C] text-white transition-all duration-200"
        style={{ width: sideW }}
      >
        {/* Brand + collapse toggle */}
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-5" style={{ minHeight: 72 }}>
          {!collapsed && (
            <div className="pl-3">
              <p className="text-base font-semibold tracking-widest uppercase text-white">Tally</p>
              <p className="mt-0.5 text-[10px] font-medium tracking-wide text-[#29ABE0]">by Puzzle</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <ChevronIcon left={!collapsed} />
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 px-1.5 pt-3 overflow-y-auto overflow-x-hidden">
          {/* Top-level items */}
          {TOP_NAV.map((item) => (
            <NavItem key={item.to} to={item.to} label={item.label} collapsed={collapsed} />
          ))}

          {/* Backlog Management folder */}
          {!collapsed && (
            <div className="mt-1">
              <button
                type="button"
                onClick={() => setGroupOpen((o) => !o)}
                className={[
                  'w-full flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors border-l-2',
                  groupActive
                    ? 'bg-[#29ABE0]/20 text-white border-[#29ABE0]'
                    : 'text-white/70 hover:bg-white/8 hover:text-white border-transparent',
                ].join(' ')}
              >
                <span>Backlog Management</span>
                <svg
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${groupOpen ? 'rotate-180' : ''}`}
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {groupOpen && (
                <div className="mt-0.5 ml-3 flex flex-col gap-0.5 border-l border-white/20 pl-2">
                  {visibleGroupItems.map((item) => (
                    <NavItem key={item.to} to={item.to} label={item.label} collapsed={false} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Collapsed: show backlog items as single-letter icons */}
          {collapsed && visibleGroupItems.map((item) => (
            <NavItem key={item.to} to={item.to} label={item.label} collapsed={true} />
          ))}
        </nav>

        {/* Admin badge */}
        {isAdmin && !collapsed && (
          <div className="px-6 pb-5 pt-2">
            <span className="text-[9px] font-semibold uppercase tracking-widest text-[#29ABE0]/60">Admin</span>
          </div>
        )}
      </aside>

      <div className="flex min-h-screen flex-col transition-all duration-200" style={{ marginLeft: sideW }}>
        <header className="flex h-14 items-center justify-end gap-3 border-b border-slate-200/60 bg-white px-6">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#00406C] text-xs font-medium text-white">
              {email.charAt(0).toUpperCase() || '?'}
            </div>
          )}
          <span className="text-sm text-slate-600">{email}</span>
          <button
            type="button"
            onClick={signOut}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Sign Out
          </button>
        </header>
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
