import { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  TrendingUp,
  Cpu,
  CalendarRange,
  ShoppingCart,
  Factory,
  Warehouse,
  Landmark,
  ShieldCheck,
  RefreshCw,
  LogOut,
  Menu,
  X,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Info,
  Building2,
  ChevronDown,
  PowerOff,
  FileSpreadsheet,
  ClipboardList,
  BarChart3,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ROLE_LABELS, type ModuleKey } from '../types/erp';
import { OverviewModule } from './OverviewModule';
import { SalesModule } from './SalesModule';
import { EngineeringModule } from './EngineeringModule';
import { PlanningModule } from './PlanningModule';
import { PurchasingModule } from './PurchasingModule';
import { ProductionModule } from './ProductionModule';
import { LogisticsModule } from './LogisticsModule';
import { KastamModule } from './KastamModule';
import { FinanceModule } from './FinanceModule';
import { AdminModule } from './AdminModule';
import { CompaniesModule } from './CompaniesModule';
import { CommandPalette } from './CommandPalette';
import { OnboardingGuideModal } from './OnboardingGuideModal';
import { PurchaseRequestsModule } from './PurchaseRequestsModule';
import { ReportsModule } from './ReportsModule';

const NAV_ITEMS: {
  key: ModuleKey;
  label: string;
  group: 'control' | 'departments' | 'system';
  icon: typeof LayoutDashboard;
}[] = [
  { key: 'overview', label: 'Dashboard', group: 'control', icon: LayoutDashboard },
  { key: 'requests', label: 'Purchase Requests', group: 'control', icon: ClipboardList },
  { key: 'reports', label: 'Reports', group: 'control', icon: BarChart3 },
  { key: 'sales', label: 'Sales', group: 'departments', icon: TrendingUp },
  { key: 'engineering', label: 'Engineering', group: 'departments', icon: Cpu },
  { key: 'planning', label: 'Planning', group: 'departments', icon: CalendarRange },
  { key: 'purchasing', label: 'Purchasing', group: 'departments', icon: ShoppingCart },
  { key: 'production', label: 'Production', group: 'departments', icon: Factory },
  { key: 'logistics', label: 'Logistics', group: 'departments', icon: Warehouse },
  { key: 'kastam', label: 'Kastam & LMW', group: 'departments', icon: FileSpreadsheet },
  { key: 'finance', label: 'Finance', group: 'departments', icon: Landmark },
  { key: 'companies', label: 'Companies', group: 'system', icon: Building2 },
  { key: 'admin', label: 'Settings & Users', group: 'system', icon: ShieldCheck },
];

const FALLBACK_AVATAR = '/src/assets/images/avatar_plant_director_1798508456388.jpg';

export function ErpShell() {
  const {
    profile,
    user,
    effectiveRole,
    previewRole,
    setPreviewRole,
    loadingData,
    refreshAll,
    signOutUser,
    toasts,
    dismissToast,
    salesOrders,
    workOrders,
    purchaseRequisitions,
    purchaseOrders,
    materialPrices,
    shipments,
    customsDeclarations,
    invoices,
    customers,
    vendors,
    accessibleCompanies,
    activeCompany,
    activeCompanyId,
    setActiveCompanyId,
    canAccessModule,
    notify,
    isRealAdmin,
  } = useErp();

  const [activeModule, setActiveModule] = useState<ModuleKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [companyMenuOpen, setCompanyMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const enabledCompanies = useMemo(
    () => accessibleCompanies.filter((c) => c.status === 'Enabled'),
    [accessibleCompanies],
  );

  // Redirect to dashboard if the active module is disabled or the user does not have access
  useEffect(() => {
    if (!canAccessModule(activeModule)) {
      setActiveModule('overview');
    }
  }, [activeModule, canAccessModule]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Quiet live actionable queue counts per department
  const navCounts = useMemo<Partial<Record<ModuleKey, number>>>(() => {
    const salesQuotes = salesOrders.filter((s) => s.status === 'Quote' || s.status === 'Confirmed').length;
    const planningOpen = workOrders.filter((w) => w.status === 'Draft' || w.status === 'Released').length;
    const purchasingPending =
      purchaseRequisitions.filter((pr) => pr.status === 'Pending PO').length +
      materialPrices.filter((m) => m.status === 'RFQ Open').length +
      purchaseOrders.filter((p) => p.status === 'Draft' || p.status === 'Pending Approval').length;
    const productionActive = workOrders.filter(
      (w) => w.status === 'In Production' || w.status === 'QA Inspection',
    ).length;
    const logisticsQueue =
      salesOrders.filter((s) => s.status === 'Ready to Ship').length +
      shipments.filter((s) => s.status === 'Pending Pick' || s.status === 'Packed').length;
    const pendingCustoms = customsDeclarations.filter((d) => d.status !== 'Cleared').length;
    const financeOpen = invoices.filter(
      (i) => i.status === 'Issued' || i.status === 'Partial' || i.status === 'Overdue',
    ).length;
    const adminApprovals = isRealAdmin
      ? customers.filter((c) => c.approvalStatus === 'Pending Approval').length +
        vendors.filter((v) => v.approvalStatus === 'Pending Approval').length
      : 0;

    const myPendingPrs = purchaseRequisitions.filter(
      (pr) => pr.status === 'Pending PO' && pr.ownerId && user?.uid && pr.ownerId === user.uid,
    ).length;

    return {
      requests: myPendingPrs || undefined,
      sales: canAccessModule('sales') ? salesQuotes || undefined : undefined,
      planning: canAccessModule('planning') ? planningOpen || undefined : undefined,
      purchasing: canAccessModule('purchasing') ? purchasingPending || undefined : undefined,
      production: canAccessModule('production') ? productionActive || undefined : undefined,
      logistics: canAccessModule('logistics') ? logisticsQueue || undefined : undefined,
      kastam: canAccessModule('kastam') ? pendingCustoms || undefined : undefined,
      finance: canAccessModule('finance') ? financeOpen || undefined : undefined,
      companies: canAccessModule('companies') ? enabledCompanies.length || undefined : undefined,
      admin: canAccessModule('admin') ? adminApprovals || undefined : undefined,
    };
  }, [salesOrders, workOrders, purchaseRequisitions, purchaseOrders, materialPrices, shipments, customsDeclarations, invoices, customers, vendors, enabledCompanies.length, isRealAdmin, user?.uid, canAccessModule]);

  const activeNav = NAV_ITEMS.find((n) => n.key === activeModule) || NAV_ITEMS[0];

  const handleSelectModule = (key: ModuleKey) => {
    setActiveModule(key);
    setMobileMenuOpen(false);
  };

  const avatarSrc = !avatarFailed
    ? user?.photoURL || FALLBACK_AVATAR
    : '';

  const renderNavGroup = (
    title: string,
    group: 'control' | 'departments' | 'system',
    isCompact: boolean,
  ) => {
    const items = NAV_ITEMS.filter((i) => {
      if (i.group !== group) return false;
      return canAccessModule(i.key);
    });
    if (items.length === 0) return null;
    return (
      <div>
        {!isCompact && (
          <p className="px-3 text-[11px] font-medium text-slate-400 mb-1.5">
            {title}
          </p>
        )}
        <div className="space-y-0.5">
          {items.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.key;
          const count = navCounts[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSelectModule(item.key)}
              title={isCompact ? item.label : undefined}
              className={`w-full flex items-center ${
                isCompact ? 'justify-center px-2' : 'justify-between px-3'
              } py-2 text-[13px] font-medium rounded-lg transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-50 text-[#1D4ED8]'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className={`flex items-center ${isCompact ? '' : 'gap-2.5'} min-w-0`}>
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#1D4ED8]' : 'text-slate-400'
                  }`}
                />
                {!isCompact && <span className="truncate">{item.label}</span>}
              </span>
              {!isCompact && typeof count === 'number' && count > 0 && (
                <span
                  className={`font-mono tabular-nums text-[11px] shrink-0 ml-2 ${
                    active ? 'text-[#1D4ED8] font-medium' : 'text-slate-400'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
          })}
        </div>
      </div>
    );
  };

  const renderSidebar = (isCompact: boolean, isMobile = false) => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 select-none">
      <div
        className={`h-15 ${
          isCompact ? 'px-3 justify-center' : 'px-4 justify-between'
        } flex items-center border-b border-slate-200 shrink-0`}
      >
        {!isCompact ? (
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 pl-1">
            ForgeLine ERP
          </span>
        ) : (
          <span
            className="font-display text-sm font-bold text-[#1D4ED8] whitespace-nowrap"
            title="ForgeLine ERP"
          >
            FL
          </span>
        )}

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          !isCompact && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 cursor-pointer"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {/* Active Company Switcher */}
      <div className={`${isCompact ? 'px-2 py-2.5' : 'px-3 py-2.5'} border-b border-slate-100 shrink-0 relative`}>
        {isCompact ? (
          <button
            type="button"
            onClick={() => {
              if (canAccessModule('companies')) handleSelectModule('companies');
            }}
            title={
              activeCompany
                ? `${activeCompany.code} — ${activeCompany.name}`
                : 'Manage Companies'
            }
            className="w-full h-9 flex items-center justify-center rounded-lg bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Building2 className="w-4 h-4 text-slate-500" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setCompanyMenuOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {activeCompany ? activeCompany.code : 'All Entities'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {activeCompany
                      ? `${activeCompany.name}${activeCompany.status === 'Disabled' ? ' (Disabled)' : ''}`
                      : 'Setup multi-company'}
                  </p>
                </div>
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                  companyMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {companyMenuOpen && (
              <div className="absolute left-3 right-3 top-full mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 overflow-hidden">
                {enabledCompanies.length > 0 ? (
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {enabledCompanies.map((c) => {
                      const selected = c.id === activeCompanyId;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setActiveCompanyId(c.id);
                            setCompanyMenuOpen(false);
                            notify('info', `Switched to ${c.name} (${c.code}).`);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer ${
                            selected ? 'bg-blue-50/60' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-mono font-semibold truncate ${
                                selected ? 'text-[#1D4ED8]' : 'text-slate-900'
                              }`}
                            >
                              {c.code}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {c.name}
                            </p>
                          </div>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {c.currency}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="px-3 py-2 text-[11px] text-slate-500">
                    No enabled companies yet.
                  </p>
                )}
                {canAccessModule('companies') && (
                  <div className="border-t border-slate-100 mt-1 pt-1 px-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCompanyMenuOpen(false);
                        handleSelectModule('companies');
                      }}
                      className="w-full px-2.5 py-1.5 text-left text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded-md cursor-pointer"
                    >
                      Manage companies...
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <nav className={`flex-1 overflow-y-auto py-4 ${isCompact ? 'px-2' : 'px-3'} space-y-5`}>
        {renderNavGroup('Home', 'control', isCompact)}
        {renderNavGroup('Departments', 'departments', isCompact)}
        {renderNavGroup('Settings & Admin', 'system', isCompact)}
      </nav>

      <div className={`${isCompact ? 'p-2' : 'p-3'} border-t border-slate-200 space-y-2 shrink-0`}>
        {!isMobile && isCompact && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="w-full flex items-center justify-center p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setGuideOpen(true);
            setMobileMenuOpen(false);
          }}
          title={isCompact ? 'Quick Guide' : undefined}
          className={`w-full flex items-center ${
            isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
          } py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer`}
        >
          <BookOpen className="w-4 h-4 text-slate-400 shrink-0" />
          {!isCompact && <span className="truncate">Quick Adoption Guide</span>}
        </button>

        <div
          className={`flex items-center ${
            isCompact ? 'justify-center pt-1' : 'gap-2.5 px-2 pt-2'
          } border-t border-slate-100`}
        >
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={profile?.displayName || 'User profile'}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] font-semibold text-slate-700 shrink-0">
              {(profile?.displayName || 'U').slice(0, 2).toUpperCase()}
            </div>
          )}
          {!isCompact && (
            <>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-900 truncate">
                  {profile?.displayName || 'User'}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {ROLE_LABELS[effectiveRole]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer shrink-0"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC]">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {renderSidebar(collapsed, false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 backdrop-blur-[1px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside className="w-[260px] h-full" onClick={(e) => e.stopPropagation()}>
            {renderSidebar(false, true)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-15 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-5 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav
              aria-label="Breadcrumb"
              className="text-xs text-slate-500 flex items-center gap-2 truncate"
            >
              {activeCompany && (
                <>
                  <span className="hidden md:inline font-mono font-medium text-slate-700 whitespace-nowrap">
                    {activeCompany.code}
                  </span>
                  <span className="hidden md:inline text-slate-300" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              <span className="hidden sm:inline whitespace-nowrap">
                {activeNav.group === 'departments'
                  ? 'Departments'
                  : activeNav.group === 'system'
                    ? 'Settings & Admin'
                    : 'Home'}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {activeNav.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {previewRole && (
              <button
                type="button"
                onClick={() => setPreviewRole(null)}
                className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Preview: {ROLE_LABELS[previewRole]} · Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg hover:bg-white hover:border-slate-300 hover:text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Quick search...</span>
              <kbd className="hidden sm:inline font-mono text-[10px] text-slate-400 border border-slate-200 bg-white rounded px-1 py-0.5 ml-1">
                ⌘K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loadingData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeCompany && activeCompany.status === 'Disabled' && activeModule !== 'companies' && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
              <div className="flex items-center gap-2.5">
                <PowerOff className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  <strong className="font-semibold">{activeCompany.name} ({activeCompany.code})</strong> is currently disabled. Enable a company in Companies &amp; Entities to resume active operations.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleSelectModule('companies')}
                className="font-medium text-amber-900 underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Companies
              </button>
            </div>
          )}
          {activeModule === 'overview' && <OverviewModule onNavigate={handleSelectModule} />}
          {activeModule === 'requests' && (
            <PurchaseRequestsModule
              onOpenEngineering={
                canAccessModule('engineering') ? () => handleSelectModule('engineering') : undefined
              }
            />
          )}
          {activeModule === 'reports' && <ReportsModule />}
          {activeModule === 'sales' && canAccessModule('sales') && <SalesModule />}
          {activeModule === 'engineering' && canAccessModule('engineering') && <EngineeringModule />}
          {activeModule === 'planning' && canAccessModule('planning') && (
            <PlanningModule
              onOpenEngineering={
                canAccessModule('engineering') ? () => handleSelectModule('engineering') : undefined
              }
            />
          )}
          {activeModule === 'purchasing' && canAccessModule('purchasing') && (
            <PurchasingModule
              onOpenEngineering={
                canAccessModule('engineering') ? () => handleSelectModule('engineering') : undefined
              }
            />
          )}
          {activeModule === 'production' && canAccessModule('production') && <ProductionModule />}
          {activeModule === 'logistics' && canAccessModule('logistics') && <LogisticsModule />}
          {activeModule === 'kastam' && canAccessModule('kastam') && <KastamModule />}
          {activeModule === 'finance' && canAccessModule('finance') && <FinanceModule />}
          {activeModule === 'companies' && canAccessModule('companies') && <CompaniesModule />}
          {activeModule === 'admin' && canAccessModule('admin') && <AdminModule />}
        </main>
      </div>

      {/* Command Palette & Adoption Guide */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleSelectModule}
      />
      <OnboardingGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onNavigate={handleSelectModule}
      />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 space-y-2 max-w-sm w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              onClick={() => dismissToast(t.id)}
              className={`pointer-events-auto cursor-pointer flex items-start gap-2.5 px-4 py-3 rounded-lg border text-xs font-medium shadow-md ${
                t.tone === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : t.tone === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-white border-slate-200 text-slate-800'
              }`}
            >
              {t.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : t.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#1D4ED8]" />
              )}
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
