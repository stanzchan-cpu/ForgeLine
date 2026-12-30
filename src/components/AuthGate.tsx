import React, { useState } from 'react';
import { Factory, ArrowRight, ShieldCheck, Layers, Workflow, Eye, EyeOff, LogOut } from 'lucide-react';
import { useErp } from '../context/ErpContext';

const HERO_IMG = '/src/assets/images/erp_factory_hero_1798508457776.jpg';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { authReady, user, profile, hasNoAssignedCompanies, signInGoogle, signInLocal, signOutUser } = useErp();
  const [imgError, setImgError] = useState(false);
  const [busyGoogle, setBusyGoogle] = useState(false);
  const [busyLocal, setBusyLocal] = useState(false);
  const [authMode, setAuthMode] = useState<'local' | 'google'>('local');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading workspace...</div>
      </div>
    );
  }

  if (user && profile) {
    if (!profile.isActive) {
      const isPendingApproval = profile.department === 'General' && profile.role === 'viewer';
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
            <h1 className="text-lg font-semibold text-slate-900">
              {isPendingApproval ? 'Pending Admin Approval' : 'Account Deactivated'}
            </h1>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              {isPendingApproval
                ? `Welcome, ${profile.displayName}. Your account has been created and is waiting for an administrator to activate it and assign your company access.`
                : `Your account (${profile.displayName}) has been deactivated by an administrator. Please contact your system admin to restore access.`}
            </p>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="mt-6 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    if (hasNoAssignedCompanies) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
            <h1 className="text-lg font-semibold text-slate-900">No Company Assigned</h1>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Your account ({profile.displayName}) is active, but no enabled company has been assigned to you yet. Please ask your administrator to grant company access in Settings &amp; Users.
            </p>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="mt-6 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    return <>{children}</>;
  }

  const handleGoogleLogin = async () => {
    setLoginError(null);
    setBusyGoogle(true);
    try {
      await signInGoogle();
    } finally {
      setBusyGoogle(false);
    }
  };

  const handleLocalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setBusyLocal(true);
    try {
      await signInLocal(identifier, password);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setBusyLocal(false);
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
          onClick={handleGoogleLogin}
          disabled={busyGoogle || busyLocal}
          className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          {busyGoogle ? 'Opening...' : 'Google Sign-In'}
        </button>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 lg:px-10 py-10 lg:py-14 flex items-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch w-full">
          <div className="lg:col-span-5 flex flex-col justify-center bg-white border border-slate-200 rounded-xl p-8 lg:p-10">
            <p className="text-xs font-medium text-slate-500">
              Precision Manufacturing <span aria-hidden="true">·</span> Order-to-Cash <span aria-hidden="true">·</span> RBAC
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight leading-tight mt-2.5 text-balance">
              Sign in to ForgeLine ERP
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed mt-2.5 max-w-md">
              Built for CNC Machining, Sheet Metal Fabrication, Automation, and Machine Assembly. Use your company account or Google login.
            </p>

            {/* Sign-in method switch */}
            <div className="mt-6 inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-full">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('local');
                  setLoginError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  authMode === 'local'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Username / Email
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('google');
                  setLoginError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  authMode === 'google'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Google Account
              </button>
            </div>

            {authMode === 'local' ? (
              <form onSubmit={(e) => void handleLocalLogin(e)} className="mt-5 space-y-3.5">
                {loginError && (
                  <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 leading-relaxed">
                    {loginError}
                  </div>
                )}
                <label className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1.5">
                    Username or Email
                  </span>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. op_cnc01 or staff@company.com"
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1.5">
                    Password
                  </span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3 py-2 pr-10 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>
                <button
                  type="submit"
                  disabled={busyLocal || busyGoogle}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busyLocal ? 'Signing in...' : 'Sign In'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Local accounts are created by your Administrator in Access Control. No Google email is required.
                </p>
              </form>
            ) : (
              <div className="mt-5 space-y-3">
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={busyGoogle || busyLocal}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busyGoogle ? 'Opening Google Sign-In...' : 'Continue with Google'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Recommended for Administrators and invited staff using a Google account.
                </p>
              </div>
            )}

            <div className="mt-7 space-y-2.5 border-t border-slate-200 pt-5">
              <div className="flex items-start gap-2.5">
                <Workflow className="w-3.5 h-3.5 text-[#1D4ED8] mt-0.5 shrink-0" />
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  7 integrated departments with multi-level BOMs, raw material sourcing, and order-to-cash tracking.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1D4ED8] mt-0.5 shrink-0" />
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Strict role and master-data permissions enforced directly by database security rules.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <Layers className="w-3.5 h-3.5 text-[#1D4ED8] mt-0.5 shrink-0" />
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Multi-company workspace with per-company module enable/disable controls.
                </p>
              </div>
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
