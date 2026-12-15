import {
  Activity,
  AlertTriangle,
  BarChart3,
  FileImage,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Search,
  Settings,
  Store,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { ActivityLog } from '../../types/domain';
import { BrandLogo } from '../ui/BrandLogo';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
  end?: boolean;
}

export function AppShell() {
  const { member, counts, can, isOwner, isDevPreview, signOut, exitDevPreview } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [activityOpen, setActivityOpen] = useState(false);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const navItems: NavItem[] = [
    {
      to: '/',
      label: 'Overview',
      icon: LayoutDashboard,
      visible: true,
      end: true,
    },
    {
      to: '/sellers',
      label: 'Sellers',
      icon: Store,
      visible: can('perm_manage_sellers') || can('perm_generate_qr') || can('perm_generate_posters') || can('perm_view_analytics'),
    },
    {
      to: '/qr-codes',
      label: 'QR Codes',
      icon: QrCode,
      visible: can('perm_generate_qr') || can('perm_manage_sellers') || can('perm_view_analytics'),
    },
    {
      to: '/poster-studio',
      label: 'Poster Studio',
      icon: FileImage,
      visible: can('perm_generate_posters'),
    },
    {
      to: '/analytics',
      label: 'Analytics',
      icon: BarChart3,
      visible: can('perm_view_analytics'),
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: Settings,
      visible: isOwner || can('perm_manage_settings') || can('perm_manage_team'),
    },
  ].filter((item) => item.visible);

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = quickSearch.trim();
    if (!q) return;
    navigate(`/sellers?search=${encodeURIComponent(q)}`);
    setMobileOpen(false);
  }

  async function toggleActivity() {
    const next = !activityOpen;
    setActivityOpen(next);
    if (next) {
      setLoadingActivity(true);
      try {
        const res = await apiRequest<{ recent_activity: ActivityLog[] }>('/api/overview?days=7');
        setActivities(res.recent_activity || []);
      } catch {
        setActivities([]);
      } finally {
        setLoadingActivity(false);
      }
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#E5E0D5]">
      <div className="flex h-16 items-center justify-between border-b border-[#EFECE4] px-5">
        <BrandLogo compact />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1.5 text-[#5B6862] hover:bg-[#F3F0E8] lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#143D2B] text-white'
                    : 'text-[#394741] hover:bg-[#F3F0E8] hover:text-[#17211C]'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-[#EFECE4] px-4 py-4 space-y-3">
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#FAF8F3] px-3 py-2.5 border border-[#ECE7DC]">
          <div>
            <p className="text-[11px] text-[#717F78]">Sellers</p>
            <p className="font-mono text-sm font-semibold text-[#17211C] tabular-nums">
              {counts.sellers}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#717F78]">Active QRs</p>
            <p className="font-mono text-sm font-semibold text-[#143D2B] tabular-nums">
              {counts.active_qrs}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#17211C]">
              {member?.full_name || member?.email}
            </p>
            <p className="truncate text-[11px] text-[#717F78]">
              {member?.role} · {member?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-2 text-[#5B6862] hover:bg-[#F3F0E8] hover:text-[#17211C] shrink-0"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#17211C]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#17211C]/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-h-screen flex-col lg:pl-60">
        {isDevPreview && (
          <div
            role="status"
            className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[#D99B26] bg-[#FEF3C7] px-4 py-2 text-xs font-semibold text-[#78350F] sm:px-6"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" />
              <span>DEVELOPMENT PREVIEW — NOT AUTHENTICATED — CHANGES ARE NOT SAVED</span>
            </div>
            <button
              type="button"
              onClick={() => {
                exitDevPreview();
                navigate('/login', { replace: true });
              }}
              className="rounded-md border border-[#B45309]/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#78350F] hover:bg-[#FFFBEB] transition-colors whitespace-nowrap"
            >
              Exit Preview
            </button>
          </div>
        )}
        <header
          className={`sticky ${isDevPreview ? 'top-[37px]' : 'top-0'} z-20 flex h-16 items-center justify-between gap-4 border-b border-[#E5E0D5] bg-white/95 px-4 backdrop-blur-sm sm:px-6`}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-[#394741] hover:bg-[#F3F0E8] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <form onSubmit={handleQuickSearch} className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#717F78]" />
              <input
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Quick search seller, code, phone, or area…"
                className="h-9 w-full rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] pl-9 pr-3 text-sm text-[#17211C] placeholder:text-[#84908A] focus:border-[#143D2B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              />
            </form>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => void toggleActivity()}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E5E0D5] bg-white px-3 text-xs font-medium text-[#394741] hover:bg-[#F3F0E8] whitespace-nowrap"
              >
                <Activity className="h-3.5 w-3.5 text-[#143D2B]" />
                <span className="hidden sm:inline">Recent Activity</span>
              </button>

              {activityOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[#E5E0D5] bg-white shadow-lg">
                  <div className="flex items-center justify-between border-b border-[#EFECE4] px-4 py-3">
                    <span className="text-xs font-semibold text-[#17211C]">Recent Workspace Activity</span>
                    <button
                      type="button"
                      onClick={() => setActivityOpen(false)}
                      className="text-xs text-[#717F78] hover:text-[#17211C]"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F3F0E8]">
                    {loadingActivity ? (
                      <p className="px-4 py-6 text-center text-xs text-[#717F78]">Loading activity…</p>
                    ) : activities.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-[#717F78]">
                        No activity recorded yet.
                      </p>
                    ) : (
                      activities.map((item) => (
                        <div key={item.id} className="px-4 py-2.5">
                          <p className="text-xs font-medium text-[#17211C]">
                            {item.action.replace(/_/g, ' ')}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#717F78]">
                            {item.actor_email || 'System'} · {formatDateTime(item.created_at)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 border-l border-[#E5E0D5] pl-3">
              <div className="text-right">
                <p className="text-xs font-medium text-[#17211C] leading-tight">
                  {member?.full_name || member?.email}
                </p>
                <p className="text-[11px] text-[#717F78] leading-tight">{member?.role}</p>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
