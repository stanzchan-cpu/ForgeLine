import { useMemo, useState } from 'react';
import { ShieldCheck, Search, Eye, Check, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  ALL_ROLES,
  MASTER_PERMISSION_KEYS,
  MASTER_PERMISSION_LABELS,
  PERMISSION_MATRIX,
  ROLE_DEFAULT_MASTER_PERMISSIONS,
  ROLE_LABELS,
  type AuditLogEntry,
  type MasterPermissionKey,
  type UserRole,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import {
  AuditDiffModal,
  formatTimestamp,
  ModuleTabs,
  StatusText,
} from './ui/Primitives';

export function AdminModule() {
  const {
    usersList,
    auditLogs,
    isRealAdmin,
    profile,
    effectiveRole,
    previewRole,
    setPreviewRole,
    hasAnyMasterAccess,
    canManageMaster,
    updateUserRole,
    updateUserMasterPermission,
    notify,
  } = useErp();

  const [tab, setTab] = useState<'permissions' | 'audit' | 'matrix'>(
    isRealAdmin ? 'permissions' : 'audit',
  );
  const [auditSearch, setAuditSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (entityFilter !== 'all' && entry.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        entry.recordLabel.toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, entityFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Access Control & Audit Log
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Grant per-user static master data permissions, approve changes, and review before-and-after audit history.
          </p>
        </div>
        {isRealAdmin && (
          <div className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-lg px-3 py-2">
            <span className="text-xs text-slate-500 whitespace-nowrap">Preview UI as:</span>
            <select
              value={previewRole || 'admin'}
              onChange={(e) => {
                const val = e.target.value as UserRole;
                setPreviewRole(val === 'admin' ? null : val);
              }}
              className="text-xs font-medium text-slate-900 bg-transparent focus:outline-none cursor-pointer"
            >
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Current Session Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[#1D4ED8] shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {profile?.displayName}
            </p>
            <p className="text-xs text-slate-500">
              {profile?.email} · Real Role: {profile ? ROLE_LABELS[profile.role] : '—'}
              {previewRole && ` · Previewing: ${ROLE_LABELS[previewRole]}`}
            </p>
          </div>
        </div>
        <div className="text-xs text-slate-600">
          Firestore rules validate every static data write against the user&apos;s explicit permission flags.
        </div>
      </div>

      <ModuleTabs
        tabs={[
          ...(isRealAdmin
            ? [{ key: 'permissions', label: 'Per-User Master Permissions', count: usersList.length }]
            : []),
          { key: 'audit', label: 'Audit Log', count: auditLogs.length },
          { key: 'matrix', label: 'Ownership Matrix' },
        ]}
        active={tab}
        onChange={(k) => setTab(k as 'permissions' | 'audit' | 'matrix')}
      />

      {/* Per-User Static Data Permission Toggles */}
      {tab === 'permissions' && isRealAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Authorized Static Data Editors
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Toggle exact create/edit/delete permissions per person for each static master registry. All changes are logged automatically.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Role Preset</th>
                  {MASTER_PERMISSION_KEYS.map((key) => (
                    <th key={key} className="py-2.5 px-2.5 text-center whitespace-nowrap">
                      {MASTER_PERMISSION_LABELS[key].dept}
                    </th>
                  ))}
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {usersList.map((u) => {
                  const isTargetAdmin = u.role === 'admin';
                  const perms = u.masterPermissions || ROLE_DEFAULT_MASTER_PERMISSIONS[u.role];
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{u.displayName}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <select
                          value={u.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            void updateUserRole(u.uid, nextRole, u.isActive).catch((err) =>
                              notify('error', formatUserFriendlyError(err)),
                            );
                          }}
                          className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                      {MASTER_PERMISSION_KEYS.map((key: MasterPermissionKey) => {
                        const checked = isTargetAdmin ? true : Boolean(perms[key]);
                        return (
                          <td key={key} className="py-3 px-2.5 text-center">
                            <button
                              type="button"
                              disabled={isTargetAdmin}
                              title={`${checked ? 'Revoke' : 'Grant'} ${MASTER_PERMISSION_LABELS[key].label} edit access`}
                              onClick={() =>
                                void updateUserMasterPermission(u.uid, key, !checked).catch((err) =>
                                  notify('error', formatUserFriendlyError(err)),
                                )
                              }
                              className={`inline-flex items-center justify-center w-7 h-7 rounded-md border transition-colors ${
                                checked
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                                  : 'bg-white border-slate-200 text-slate-300 hover:border-slate-400 hover:text-slate-500'
                              } ${isTargetAdmin ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                              aria-label={`${u.displayName} ${key} permission: ${checked ? 'allowed' : 'blocked'}`}
                            >
                              {checked ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={u.isActive ? 'Active' : 'Inactive'} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
            Admin accounts always retain full access. Switching a user&apos;s Role Preset resets their toggles to that role&apos;s defaults; individual cells can then be granted or revoked at any time.
          </div>
        </div>
      )}

      {/* Immutable Audit Log */}
      {tab === 'audit' && (
        <div className="space-y-4">
          {!hasAnyMasterAccess && !isRealAdmin ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Audit logs are visible only to Admins and users authorized to maintain static master data.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Immutable Master Data Audit Trail
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every create, update, delete, approval, and permission toggle is stored with before-and-after snapshots.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Search actor or record..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-48"
                    />
                  </div>
                  <select
                    value={entityFilter}
                    onChange={(e) => setEntityFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  >
                    <option value="all">All Registries</option>
                    <option value="customers">Customers</option>
                    <option value="vendors">Vendors</option>
                    <option value="materialPrices">Material Prices</option>
                    <option value="boms">Engineering BOMs</option>
                    <option value="workCenters">Work Centers</option>
                    <option value="shifts">Shifts</option>
                    <option value="inventory">Inventory</option>
                    <option value="financeTerms">Finance Terms</option>
                    <option value="companies">Companies</option>
                    <option value="users">User Permissions</option>
                  </select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Action</th>
                      <th className="py-2.5 px-4">Registry</th>
                      <th className="py-2.5 px-4">Record / Summary</th>
                      <th className="py-2.5 px-4">Actor</th>
                      <th className="py-2.5 px-4 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 px-4 text-center text-slate-500">
                          No audit entries match the current filter. Edit any customer, vendor, or permission to record an event.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {formatTimestamp(entry.createdAt)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusText status={entry.action} />
                          </td>
                          <td className="py-3 px-4 text-slate-700 whitespace-nowrap capitalize">
                            {entry.entityType}
                          </td>
                          <td className="py-3 px-4 max-w-[340px]">
                            <div className="font-medium text-slate-900 truncate">{entry.recordLabel}</div>
                            <div className="text-[11px] text-slate-500 truncate">{entry.summary}</div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="text-slate-900">{entry.actorName}</div>
                            <div className="text-[11px] text-slate-500">{entry.actorRole}</div>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedLog(entry)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View Diff
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ownership Matrix */}
      {tab === 'matrix' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Department Static Data & Transaction Ownership Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Static master registries use per-user Admin permission toggles; Customers and Vendors also require Admin approval.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Department</th>
                  <th className="py-2.5 px-4">Module / Static Registry</th>
                  <th className="py-2.5 px-4">Default Owner</th>
                  <th className="py-2.5 px-4">Your Effective Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {PERMISSION_MATRIX.map((row) => {
                  const canWrite = row.masterKey
                    ? canManageMaster(row.masterKey)
                    : effectiveRole === 'admin' || effectiveRole === row.ownerRole;
                  return (
                    <tr key={row.key} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{row.dept}</td>
                      <td className="py-3 px-4 font-medium text-slate-900">{row.label}</td>
                      <td className="py-3 px-4 text-slate-700">{ROLE_LABELS[row.ownerRole]}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-medium ${
                            canWrite ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {canWrite
                            ? row.masterKey
                              ? 'Authorized Editor (Audited)'
                              : 'Full Transaction Access'
                            : 'Read Only'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AuditDiffModal
        open={Boolean(selectedLog)}
        title={selectedLog ? `Change Detail — ${selectedLog.recordLabel}` : ''}
        logs={selectedLog ? [selectedLog] : []}
        onClose={() => setSelectedLog(null)}
      />
    </div>
  );
}
