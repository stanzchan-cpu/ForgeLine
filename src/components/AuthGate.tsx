import React, { useState } from 'react';
import { Factory, ArrowRight, ShieldCheck, Layers, Workflow } from 'lucide-react';
import { useErp } from '../context/ErpContext';

const HERO_IMG = '/src/assets/images/erp_factory_hero_1798508457776.jpg';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { authReady, user, profile, signInGoogle } = useErp();
  const [imgError, setImgError] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading workspace...</div>
      </div>
    );
  }

  if (user && profile) {
    return <>{children}</>;
  }

  const handleLogin = async () => {
    setBusy(true);
    try {
      await signInGoogle();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="w-full px-8 h-16 bg-white border-b border-slate-200 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          ForgeLine ERP
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-500">
          <span className="whitespace-nowrap shrink-0">CNC Machining</span>
          <span className="whitespace-nowrap shrink-0">Sheet Metal</span>
          <span className="whitespace-nowrap shrink-0">Automation</span>
          <span className="whitespace-nowrap shrink-0">Machine Assembly</span>
        </nav>
        <button
          type="button"
          onClick={handleLogin}
          disabled={busy}
          className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          {busy ? 'Signing in...' : 'Sign In'}
        </button>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 lg:px-10 py-10 lg:py-14 flex items-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch w-full">
          <div className="lg:col-span-5 flex flex-col justify-center bg-white border border-slate-200 rounded-xl p-8 lg:p-10">
            <p className="text-xs font-medium text-slate-500">
              Precision Manufacturing <span aria-hidden="true">·</span> Order-to-Cash <span aria-hidden="true">·</span> RBAC
            </p>
            <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 tracking-tight leading-tight mt-3 text-balance">
              Clear manufacturing control from quote to cash
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mt-4 max-w-md">
              Built for CNC Machining, Sheet Metal Fabrication, Automation, and Machine Assembly. Manage multi-level BOMs, raw material sourcing, work orders, shipments, and AR invoicing in one workspace.
            </p>

            <div className="mt-8 space-y-3 border-t border-slate-200 pt-6">
              <div className="flex items-start gap-3">
                <Workflow className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" />
                <p className="text-xs text-slate-700 leading-relaxed">
                  End-to-end linkage across Sales, Engineering, Planning, Purchasing, Production, Logistics, and Finance.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" />
                <p className="text-xs text-slate-700 leading-relaxed">
                  Strict department-level Role-Based Access Control enforced directly at the database rule layer.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Layers className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" />
                <p className="text-xs text-slate-700 leading-relaxed">
                  Dedicated master data ownership for Customers, Vendors, BOMs, Work Centers, Shifts, Inventory, and Terms.
                </p>
              </div>
            </div>

            <div className="mt-8">
              <button
                type="button"
                onClick={handleLogin}
                disabled={busy}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Opening Google Sign-In...' : 'Continue with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <p className="text-xs text-slate-500 mt-3">
                New accounts start with read-only access until assigned a department head role by an administrator.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 min-h-[380px] lg:min-h-[540px]">
            {!imgError ? (
              <img
                src={HERO_IMG}
                alt="Precision manufacturing floor with CNC machining center, laser-cut sheet metal enclosures, and automated robotic assembly cell"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover lg:h-full"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-slate-300 p-8">
                <Factory className="w-12 h-12 mb-3 text-slate-400" />
                <p className="text-sm font-medium">Precision Manufacturing Floor</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/20 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 p-8">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-white">
                <div>
                  <p className="text-xs text-slate-300">Divisions</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">4 Lines</p>
                </div>
                <div>
                  <p className="text-xs text-slate-300">Departments</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">7 Modules</p>
                </div>
                <div>
                  <p className="text-xs text-slate-300">Master Catalogs</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">7 Registries</p>
                </div>
                <div>
                  <p className="text-xs text-slate-300">Lifecycle</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">Order to Cash</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
