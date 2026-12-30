import { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Search,
  Eye,
  EyeOff,
  Check,
  X,
  UserPlus,
  Copy,
  Pencil,
  Trash2,
  Mail,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  ALL_DEPARTMENTS,
  ALL_MASTER_PERMISSIONS,
  ALL_ROLES,
  DEPARTMENT_MASTER_KEY,
  EMPTY_MASTER_PERMISSIONS,
  MASTER_PERMISSION_KEYS,
  MASTER_PERMISSION_LABELS,
  PERMISSION_MATRIX,
  ROLE_DEFAULT_MASTER_PERMISSIONS,
  ROLE_LABELS,
  USER_ASSIGNABLE_DEPARTMENTS,
  type AuditLogEntry,
  type Department,
  type MasterPermissionKey,
  type MasterPermissions,
  type UserInvite,
  type UserRole,
  deriveIsDepartmentHead,
  emailToInviteId,
  formatUserRoleSummary,
  hasAnyMasterPermissionFlag,
  isLocalUsernameEmail,
  resolveLoginEmail,
  resolveRoleFromDepartment,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { DocumentNumberingTab } from './DocumentNumberingTab';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  Field,
  formatTimestamp,
  inputCls,
  Modal,
  ModuleTabs,
  StatusText,
} from './ui/Primitives';

interface InviteFormState {
  displayName: string;
  email: string;
  department: Department;
  isDepartmentHead: boolean;
  isActive: boolean;
  masterPermissions: MasterPermissions;
  status: 'Pending Sign-In' | 'Accepted';
}

const DEFAULT_INVITE_FORM: InviteFormState = {
  displayName: '',
  email: '',
  department: 'Sales',
  isDepartmentHead: false,
  isActive: true,
  masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
  status: 'Pending Sign-In',
};

type AssignableDepartment = Exclude<Department, 'Executive'>;

interface LocalUserFormState {
  idMode: 'username' | 'email';
  displayName: string;
  identifier: string;
  password: string;
  department: AssignableDepartment;
  isDepartmentHead: boolean;
  isActive: boolean;
  masterPermissions: MasterPermissions;
}

const DEFAULT_LOCAL_USER_FORM: LocalUserFormState = {
  idMode: 'username',
  displayName: '',
  identifier: '',
  password: '',
  department: 'Production',
  isDepartmentHead: false,
  isActive: true,
  masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
};

function defaultMasterPermsForDept(dept: Department, enabled: boolean): MasterPermissions {
  if (!enabled) return { ...EMPTY_MASTER_PERMISSIONS };
  if (dept === 'Executive') return { ...ALL_MASTER_PERMISSIONS };
  const key = DEPARTMENT_MASTER_KEY[dept];
  if (key) {
    return { ...EMPTY_MASTER_PERMISSIONS, [key]: true };
  }
  return { ...EMPTY_MASTER_PERMISSIONS };
}

function generateTempPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  const array = new Uint32Array(length);
  window.crypto.getRandomValues(array);
  return Array.from(array, (n) => chars[n % chars.length]).join('');
}

export function AdminModule() {
  const {
    usersList,
    userInvites,
    auditLogs,
    isRealAdmin,
    profile,
    effectiveRole,
    previewRole,
    setPreviewRole,
    hasAnyMasterAccess,
    canManageMaster,
    updateUserAccess,
    updateUserMasterPermission,
    updateUserMasterPermissionsBatch,
    createUserInvite,
    updateUserInvite,
    deleteUserInvite,
    createLocalUser,
    sendUserPasswordReset,
    notify,
  } = useErp();

  const [tab, setTab] = useState<'permissions' | 'numbering' | 'audit' | 'matrix'>(
    isRealAdmin ? 'permissions' : 'audit',
  );
  const [auditSearch, setAuditSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [editingInvite, setEditingInvite] = useState<UserInvite | null>(null);
  const [inviteForm, setInviteForm] = useState<InviteFormState>(DEFAULT_INVITE_FORM);
  const [savingInvite, setSavingInvite] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<UserInvite | null>(null);
  const [revoking, setRevoking] = useState(false);

  const [localModalOpen, setLocalModalOpen] = useState(false);
  const [localForm, setLocalForm] = useState<LocalUserFormState>(DEFAULT_LOCAL_USER_FORM);
  const [showLocalPw, setShowLocalPw] = useState(true);
  const [savingLocal, setSavingLocal] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{
    displayName: string;
    loginId: string;
    password: string;
    roleSummary: string;
    canEditMaster: boolean;
  } | null>(null);

  const openCreateLocalUser = () => {
    setLocalError(null);
    setCreatedCreds(null);
    setShowLocalPw(true);
    setLocalForm({
      idMode: 'username',
      displayName: '',
      identifier: '',
      password: generateTempPassword(12),
      department: 'Production',
      isDepartmentHead: false,
      isActive: true,
      masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
    });
    setLocalModalOpen(true);
  };

  const handleCreateLocalUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleanName = localForm.displayName.trim();
    const rawId = localForm.identifier.trim().toLowerCase();
    if (!cleanName || !rawId) {
      setLocalError('Please enter a full name and a username or email address.');
      return;
    }
    if (localForm.idMode === 'email' && !rawId.includes('@')) {
      setLocalError('Please enter a valid email address (for example: staff@company.com).');
      return;
    }
    if (localForm.idMode === 'username' && !/^[a-z0-9._-]{3,32}$/.test(rawId)) {
      setLocalError('Username must be 3–32 characters using letters, numbers, dot, dash, or underscore.');
      return;
    }
    if (localForm.password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    const email = resolveLoginEmail(rawId);
    const username = localForm.idMode === 'username' ? rawId : undefined;
    if (usersList.some((u) => u.email.trim().toLowerCase() === email)) {
      setLocalError(`An account already exists for ${username || email}.`);
      return;
    }

    const isHead =
      localForm.department === 'General' ? false : localForm.isDepartmentHead;
    setSavingLocal(true);
    try {
      await createLocalUser({
        displayName: cleanName,
        username,
        email,
        password: localForm.password,
        department: localForm.department,
        isDepartmentHead: isHead,
        isActive: localForm.isActive,
        masterPermissions: localForm.masterPermissions,
      });
      setCreatedCreds({
        displayName: cleanName,
        loginId: username || email,
        password: localForm.password,
        roleSummary: formatUserRoleSummary(localForm.department, isHead),
        canEditMaster: hasAnyMasterPermissionFlag(localForm.masterPermissions),
      });
      setTab('permissions');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to create local user.');
    } finally {
      setSavingLocal(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdCreds) return;
    const text = `ForgeLine ERP Account\nApp: ${window.location.origin}\nName: ${createdCreds.displayName}\nUsername / Email: ${createdCreds.loginId}\nPassword: ${createdCreds.password}\nDepartment / Role: ${createdCreds.roleSummary}\nStatic Master Data Edit: ${createdCreds.canEditMaster ? 'Allowed' : 'Read Only'}`;
    try {
      await navigator.clipboard.writeText(text);
      notify('success', `Login details copied for ${createdCreds.displayName}.`);
    } catch {
      notify('info', 'Select and copy the login details from the box above.');
    }
  };

  const pendingInvitesCount = useMemo(
    () => userInvites.filter((inv) => inv.status === 'Pending Sign-In').length,
    [userInvites],
  );

  const normalizedFormEmail = inviteForm.email.trim().toLowerCase();
  const existingUserWithEmail = useMemo(() => {
    if (editingInvite || !normalizedFormEmail) return null;
    return usersList.find((u) => u.email.trim().toLowerCase() === normalizedFormEmail) || null;
  }, [editingInvite, normalizedFormEmail, usersList]);

  const existingInviteWithEmail = useMemo(() => {
    if (editingInvite || !normalizedFormEmail) return null;
    const id = emailToInviteId(normalizedFormEmail);
    return userInvites.find((inv) => inv.id === id) || null;
  }, [editingInvite, normalizedFormEmail, userInvites]);

  const openCreateInvite = () => {
    setEditingInvite(null);
    setInviteForm({
      displayName: '',
      email: '',
      department: 'Sales',
      isDepartmentHead: false,
      isActive: true,
      masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
      status: 'Pending Sign-In',
    });
    setInviteModalOpen(true);
  };

  const openEditInvite = (inv: UserInvite) => {
    setEditingInvite(inv);
    setInviteForm({
      displayName: inv.displayName,
      email: inv.email,
      department: inv.department,
      isDepartmentHead: deriveIsDepartmentHead(inv.role, inv.isDepartmentHead),
      isActive: inv.isActive,
      masterPermissions: { ...inv.masterPermissions },
      status: inv.status,
    });
    setInviteModalOpen(true);
  };

  const handleSaveInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = inviteForm.displayName.trim();
    const cleanEmail = inviteForm.email.trim().toLowerCase();
    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      notify('error', 'Please enter a full name and a valid Google email address.');
      return;
    }
    if (!editingInvite && existingUserWithEmail) {
      notify('error', `${cleanEmail} already has an account. Edit their permissions in the table above.`);
      return;
    }
    if (!editingInvite && existingInviteWithEmail) {
      notify('error', `An invitation already exists for ${cleanEmail}. Click Edit to update it.`);
      return;
    }

    const isHead =
      inviteForm.department === 'Executive'
        ? true
        : inviteForm.department === 'General'
          ? false
          : inviteForm.isDepartmentHead;
    const perms =
      inviteForm.department === 'Executive'
        ? { ...ALL_MASTER_PERMISSIONS }
        : inviteForm.masterPermissions;

    setSavingInvite(true);
    try {
      if (editingInvite) {
        await updateUserInvite(editingInvite.id, {
          displayName: cleanName,
          department: inviteForm.department,
          isDepartmentHead: isHead,
          masterPermissions: perms,
          isActive: inviteForm.isActive,
          status: inviteForm.status,
        });
      } else {
        await createUserInvite({
          displayName: cleanName,
          email: cleanEmail,
          department: inviteForm.department,
          isDepartmentHead: isHead,
          isActive: inviteForm.isActive,
          masterPermissions: perms,
        });
      }
      setInviteModalOpen(false);
      setTab('permissions');
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSavingInvite(false);
    }
  };

  const handleCopyInviteLink = async (inv: UserInvite) => {
    const appUrl = window.location.origin;
    const roleSummary = formatUserRoleSummary(
      inv.department,
      deriveIsDepartmentHead(inv.role, inv.isDepartmentHead),
      inv.role,
    );
    const message = `You've been pre-authorized on ForgeLine ERP (${roleSummary}). Open ${appUrl} and sign in with Google using ${inv.email}.`;
    try {
      await navigator.clipboard.writeText(message);
      notify('success', `Invite link & instructions copied for ${inv.email}.`);
    } catch {
      notify('info', `Share ${appUrl} with ${inv.email} to complete sign-in.`);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await deleteUserInvite(revokeTarget.id);
      setRevokeTarget(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setRevoking(false);
    }
  };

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
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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
            {!previewRole && (
              <>
                <button type="button" onClick={openCreateInvite} className={btnSecondary}>
                  <Mail className="w-4 h-4" />
                  Invite Google User
                </button>
                <button type="button" onClick={openCreateLocalUser} className={btnPrimary}>
                  <UserPlus className="w-4 h-4" />
                  Create Local User
                </button>
              </>
            )}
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
              {profile?.email} ·{' '}
              {profile
                ? formatUserRoleSummary(
                    profile.department,
                    deriveIsDepartmentHead(profile.role, profile.isDepartmentHead),
                    profile.role,
                  )
                : '—'}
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
            ? [
                {
                  key: 'permissions',
                  label: 'Users & Permissions',
                  count: usersList.length + pendingInvitesCount,
                },
                {
                  key: 'numbering',
                  label: 'Document Numbering',
                },
              ]
            : []),
          { key: 'audit', label: 'Audit Log', count: auditLogs.length },
          { key: 'matrix', label: 'Ownership Matrix' },
        ]}
        active={tab}
        onChange={(k) => setTab(k as 'permissions' | 'numbering' | 'audit' | 'matrix')}
      />

      {/* Per-User Static Data Permission Toggles + Pre-Authorized Invitations */}
      {tab === 'permissions' && isRealAdmin && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Authorized Static Data Editors
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Toggle exact create/edit/delete permissions per person for each static master registry. All changes are logged automatically.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                {usersList.length} active {usersList.length === 1 ? 'account' : 'accounts'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">User</th>
                    <th className="py-2.5 px-3">Department</th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Dept. Head</th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Edit Master Data</th>
                    {MASTER_PERMISSION_KEYS.map((key) => (
                      <th key={key} className="py-2.5 px-2 text-center whitespace-nowrap">
                        {MASTER_PERMISSION_LABELS[key].dept}
                      </th>
                    ))}
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {usersList.map((u) => {
                    const isTargetAdmin = u.role === 'admin' || u.department === 'Executive';
                    const isLocal = u.authProvider === 'password';
                    const isSelf = u.uid === profile?.uid;
                    const isHead = deriveIsDepartmentHead(u.role, u.isDepartmentHead);
                    const perms = u.masterPermissions || ROLE_DEFAULT_MASTER_PERMISSIONS[u.role];
                    const canEditAnyMaster = isTargetAdmin || hasAnyMasterPermissionFlag(perms);
                    const deptOptions = isLocal ? USER_ASSIGNABLE_DEPARTMENTS : ALL_DEPARTMENTS;
                    const canBeHead = !isTargetAdmin && u.department !== 'General';
                    return (
                      <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{u.displayName}</div>
                          <div className="text-[11px] text-slate-500">
                            {u.username ? `@${u.username}` : u.email}
                            {' · '}
                            <span className="text-slate-400">
                              {isLocal ? 'Local Account' : 'Google'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <select
                            value={u.department}
                            disabled={isSelf && isTargetAdmin}
                            onChange={(e) => {
                              const nextDept = e.target.value as Department;
                              const nextHead =
                                nextDept === 'Executive'
                                  ? true
                                  : nextDept === 'General'
                                    ? false
                                    : isHead;
                              const nextPerms =
                                nextDept === 'Executive'
                                  ? { ...ALL_MASTER_PERMISSIONS }
                                  : canEditAnyMaster && DEPARTMENT_MASTER_KEY[nextDept]
                                    ? defaultMasterPermsForDept(nextDept, true)
                                    : perms;
                              void updateUserAccess(u.uid, {
                                department: nextDept,
                                isDepartmentHead: nextHead,
                                isActive: u.isActive,
                                masterPermissions: nextPerms,
                              }).catch((err) => notify('error', formatUserFriendlyError(err)));
                            }}
                            className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1D4ED8] disabled:opacity-60"
                          >
                            {deptOptions.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isHead}
                            disabled={!canBeHead}
                            title={
                              isTargetAdmin
                                ? 'System Admin always has full access'
                                : u.department === 'General'
                                  ? 'Select a department to assign a Department Head'
                                  : `Toggle ${u.displayName} as ${u.department} Department Head`
                            }
                            onChange={(e) => {
                              const nextHead = e.target.checked;
                              void updateUserAccess(u.uid, {
                                department: u.department,
                                isDepartmentHead: nextHead,
                                isActive: u.isActive,
                              }).catch((err) => notify('error', formatUserFriendlyError(err)));
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                            aria-label={`${u.displayName} Department Head`}
                          />
                        </td>
                        <td className="py-3 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={canEditAnyMaster}
                            disabled={isTargetAdmin}
                            title={
                              isTargetAdmin
                                ? 'System Admin always has static master data access'
                                : canEditAnyMaster
                                  ? 'Uncheck to revoke all static master data edit access'
                                  : 'Check to allow editing static master data'
                            }
                            onChange={(e) => {
                              const enable = e.target.checked;
                              const nextPerms = enable
                                ? defaultMasterPermsForDept(
                                    u.department === 'General' ? 'Sales' : u.department,
                                    true,
                                  )
                                : { ...EMPTY_MASTER_PERMISSIONS };
                              void updateUserMasterPermissionsBatch(
                                u.uid,
                                nextPerms,
                                enable
                                  ? `Enabled static master data editing for ${u.displayName}`
                                  : `Disabled static master data editing for ${u.displayName}`,
                              ).catch((err) => notify('error', formatUserFriendlyError(err)));
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                            aria-label={`Allow ${u.displayName} to edit static master data`}
                          />
                        </td>
                        {MASTER_PERMISSION_KEYS.map((key: MasterPermissionKey) => {
                          const checked = isTargetAdmin ? true : Boolean(perms[key]);
                          return (
                            <td key={key} className="py-3 px-2 text-center">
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
                          <div className="flex items-center gap-2">
                            {isSelf ? (
                              <StatusText status={u.isActive ? 'Active' : 'Inactive'} />
                            ) : (
                              <button
                                type="button"
                                title={u.isActive ? 'Click to deactivate account' : 'Click to reactivate account'}
                                onClick={() =>
                                  void updateUserAccess(u.uid, {
                                    department: u.department,
                                    isDepartmentHead: isHead,
                                    isActive: !u.isActive,
                                  }).catch((err) => notify('error', formatUserFriendlyError(err)))
                                }
                                className="hover:underline cursor-pointer"
                              >
                                <StatusText status={u.isActive ? 'Active' : 'Inactive'} />
                              </button>
                            )}
                            {isLocal && !isLocalUsernameEmail(u.email) && (
                              <button
                                type="button"
                                title="Send password reset email"
                                onClick={() => void sendUserPasswordReset(u.email)}
                                className="p-1 text-slate-400 hover:text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                                aria-label={`Send password reset to ${u.email}`}
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
              Assign a user&apos;s <strong className="text-slate-700">Department</strong>, tick <strong className="text-slate-700">Dept. Head</strong> to grant department transaction/approval rights, and tick <strong className="text-slate-700">Edit Master Data</strong> (or individual registry cells) to allow editing static master records.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Pre-Authorized & Pending Invitations
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pre-assign a department, Department Head status, and static data permissions before a colleague signs in with Google.
                </p>
              </div>
              {!previewRole && (
                <button type="button" onClick={openCreateInvite} className={btnSecondary}>
                  <Mail className="w-3.5 h-3.5" />
                  Invite Google User
                </button>
              )}
            </div>
            {userInvites.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                No pre-authorized invitations yet. Use <span className="font-medium text-slate-800">Create Local User</span> for non-Google staff or <span className="font-medium text-slate-800">Invite Google User</span> for Google accounts.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Invited User</th>
                      <th className="py-2.5 px-4">Department & Head</th>
                      <th className="py-2.5 px-4">Master Data Edit</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Invited By</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {userInvites.map((inv) => {
                      const isHead = deriveIsDepartmentHead(inv.role, inv.isDepartmentHead);
                      const enabledCount =
                        inv.role === 'admin'
                          ? MASTER_PERMISSION_KEYS.length
                          : MASTER_PERMISSION_KEYS.filter((k) => Boolean(inv.masterPermissions?.[k])).length;
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-medium text-slate-900">{inv.displayName}</div>
                            <div className="text-[11px] text-slate-500">{inv.email}</div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-800">
                            {formatUserRoleSummary(inv.department, isHead, inv.role)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-slate-600">
                            {inv.role === 'admin'
                              ? '7/7 (Admin)'
                              : enabledCount === 0
                                ? 'Read Only'
                                : `${enabledCount}/${MASTER_PERMISSION_KEYS.length} registries`}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusText status={inv.status} />
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                            {inv.invitedBy}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleCopyInviteLink(inv)}
                                title="Copy invite link and instructions"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                Copy Link
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditInvite(inv)}
                                title="Edit invitation"
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                aria-label={`Edit invitation for ${inv.email}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRevokeTarget(inv)}
                                title="Revoke invitation"
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                aria-label={`Revoke invitation for ${inv.email}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Auto-Running Document Numbering */}
      {tab === 'numbering' && isRealAdmin && <DocumentNumberingTab />}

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
                    <option value="documentSequences">Document Numbering</option>
                    <option value="customsDeclarations">Kastam &amp; LMW</option>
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

      {/* Add / Edit Pre-Authorized User Modal */}
      <Modal
        open={inviteModalOpen}
        title={editingInvite ? `Edit Invitation — ${editingInvite.displayName}` : 'Add / Invite New User'}
        subtitle="Pre-authorize a colleague by Google email with their department role and static master data permissions."
        onClose={() => setInviteModalOpen(false)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={(e) => void handleSaveInvite(e)} className="space-y-4">
          <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 leading-relaxed">
            The user signs in with their Google account using this exact email. Their assigned role and static data permissions activate automatically on first login.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name" required>
              <input
                type="text"
                required
                value={inviteForm.displayName}
                onChange={(e) =>
                  setInviteForm((prev) => ({ ...prev, displayName: e.target.value }))
                }
                placeholder="e.g. Daniel Tan"
                className={inputCls}
              />
            </Field>
            <Field label="Google Email Address" required>
              <input
                type="email"
                required
                disabled={Boolean(editingInvite)}
                value={inviteForm.email}
                onChange={(e) =>
                  setInviteForm((prev) => ({ ...prev, email: e.target.value }))
                }
                placeholder="daniel@company.com"
                className={`${inputCls} ${editingInvite ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
              />
            </Field>
          </div>

          {!editingInvite && existingUserWithEmail && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
              <strong>{existingUserWithEmail.displayName}</strong> already has an active account with this email. Close this dialog and edit their role or permissions directly in the table above.
            </div>
          )}

          {!editingInvite && !existingUserWithEmail && existingInviteWithEmail && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between gap-2">
              <span>An invitation already exists for this email.</span>
              <button
                type="button"
                onClick={() => openEditInvite(existingInviteWithEmail)}
                className="font-medium underline cursor-pointer shrink-0"
              >
                Edit existing
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Department" required>
              <select
                value={inviteForm.department}
                onChange={(e) => {
                  const nextDept = e.target.value as Department;
                  const nextHead =
                    nextDept === 'Executive'
                      ? true
                      : nextDept === 'General'
                        ? false
                        : inviteForm.isDepartmentHead;
                  const currentlyEditingMaster = hasAnyMasterPermissionFlag(inviteForm.masterPermissions);
                  setInviteForm((prev) => ({
                    ...prev,
                    department: nextDept,
                    isDepartmentHead: nextHead,
                    masterPermissions:
                      nextDept === 'Executive'
                        ? { ...ALL_MASTER_PERMISSIONS }
                        : currentlyEditingMaster
                          ? defaultMasterPermsForDept(nextDept, true)
                          : prev.masterPermissions,
                  }));
                }}
                className={inputCls}
              >
                {ALL_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d === 'Executive' ? 'Executive (System Admin)' : d}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label
                className={`inline-flex items-center gap-2 text-xs font-medium text-slate-700 ${
                  inviteForm.department === 'Executive' || inviteForm.department === 'General'
                    ? 'opacity-60 cursor-not-allowed'
                    : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={
                    inviteForm.department === 'Executive' || inviteForm.department === 'General'
                  }
                  checked={
                    inviteForm.department === 'Executive'
                      ? true
                      : inviteForm.department === 'General'
                        ? false
                        : inviteForm.isDepartmentHead
                  }
                  onChange={(e) =>
                    setInviteForm((prev) => ({ ...prev, isDepartmentHead: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                Department Head (can manage & approve)
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inviteForm.isActive}
                  onChange={(e) =>
                    setInviteForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                Account active on first sign-in
              </label>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 border rounded-lg text-xs transition-colors ${
                inviteForm.department === 'Executive' ||
                hasAnyMasterPermissionFlag(inviteForm.masterPermissions)
                  ? 'border-emerald-300 bg-emerald-50/50 text-slate-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              } ${inviteForm.department === 'Executive' ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  disabled={inviteForm.department === 'Executive'}
                  checked={
                    inviteForm.department === 'Executive' ||
                    hasAnyMasterPermissionFlag(inviteForm.masterPermissions)
                  }
                  onChange={(e) => {
                    const allow = e.target.checked;
                    setInviteForm((prev) => ({
                      ...prev,
                      masterPermissions: allow
                        ? defaultMasterPermsForDept(
                            prev.department === 'General' ? 'Sales' : prev.department,
                            true,
                          )
                        : { ...EMPTY_MASTER_PERMISSIONS },
                    }));
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span className="font-medium">Allow Static Master Data Edit</span>
              </div>
              <span className="text-[11px] text-slate-500">
                {inviteForm.department === 'Executive'
                  ? 'All 7 registries'
                  : hasAnyMasterPermissionFlag(inviteForm.masterPermissions)
                    ? 'Select registries below'
                    : 'Read-only on master data'}
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MASTER_PERMISSION_KEYS.map((key) => {
                const isAdminDept = inviteForm.department === 'Executive';
                const checked = isAdminDept ? true : Boolean(inviteForm.masterPermissions[key]);
                return (
                  <label
                    key={key}
                    className={`flex items-center gap-2.5 px-3 py-2 border rounded-lg text-xs transition-colors ${
                      checked
                        ? 'border-emerald-300 bg-emerald-50/50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    } ${isAdminDept ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      disabled={isAdminDept}
                      checked={checked}
                      onChange={(e) =>
                        setInviteForm((prev) => ({
                          ...prev,
                          masterPermissions: {
                            ...prev.masterPermissions,
                            [key]: e.target.checked,
                          },
                        }))
                      }
                      className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span className="truncate">
                      <span className="font-medium">{MASTER_PERMISSION_LABELS[key].dept}</span>
                      <span className="text-slate-500"> · {MASTER_PERMISSION_LABELS[key].label}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setInviteModalOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                savingInvite ||
                (!editingInvite && Boolean(existingUserWithEmail || existingInviteWithEmail))
              }
              className={btnPrimary}
            >
              {savingInvite
                ? 'Saving...'
                : editingInvite
                  ? 'Save Changes'
                  : 'Create Invitation'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Revoke Invitation Confirmation Modal */}
      <Modal
        open={Boolean(revokeTarget)}
        title="Revoke Invitation"
        subtitle="Remove this pre-authorized email before or after sign-in."
        onClose={() => setRevokeTarget(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Remove the invitation for{' '}
            <strong className="text-slate-900">{revokeTarget?.displayName}</strong> ({revokeTarget?.email})?
            {revokeTarget?.status === 'Pending Sign-In'
              ? ' If they sign in later without a new invite, they will receive read-only Viewer access.'
              : ' Their existing user account in the table above will not be deleted.'}
          </p>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={revoking}
              onClick={() => void handleConfirmRevoke()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {revoking ? 'Removing...' : 'Revoke Invitation'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Create Local User (No Google Account Needed) Modal */}
      <Modal
        open={localModalOpen}
        title={createdCreds ? 'Local Account Created' : 'Create Local User Account'}
        subtitle={
          createdCreds
            ? 'Share these login details with your colleague now — passwords are not saved in the ERP database.'
            : 'Create a username/email and password login for staff without a Google email.'
        }
        onClose={() => {
          setLocalModalOpen(false);
          setCreatedCreds(null);
          setLocalError(null);
        }}
        maxWidth="max-w-xl"
      >
        {createdCreds ? (
          <div className="space-y-4">
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 space-y-2 text-xs text-slate-800">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Full Name</span>
                <span className="font-medium text-slate-900">{createdCreds.displayName}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Username / Email</span>
                <span className="font-mono font-medium text-slate-900">{createdCreds.loginId}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Temporary Password</span>
                <span className="font-mono font-medium text-slate-900 select-all">
                  {createdCreds.password}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Department / Role</span>
                <span className="font-medium text-slate-900">{createdCreds.roleSummary}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Static Master Data Edit</span>
                <span className="font-medium text-slate-900">
                  {createdCreds.canEditMaster ? 'Allowed' : 'Read Only'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              This password is securely managed by Firebase Authentication and cannot be viewed again after you close this dialog.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => void handleCopyCredentials()} className={btnSecondary}>
                <Copy className="w-3.5 h-3.5" />
                Copy Credentials
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalModalOpen(false);
                  setCreatedCreds(null);
                }}
                className={btnPrimary}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleCreateLocalUser(e)} className="space-y-4">
            {localError && (
              <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 leading-relaxed">
                {localError}
              </div>
            )}

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-full">
              <button
                type="button"
                onClick={() => {
                  setLocalForm((prev) => ({ ...prev, idMode: 'username', identifier: '' }));
                  setLocalError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  localForm.idMode === 'username'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Username Only (No Email)
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalForm((prev) => ({ ...prev, idMode: 'email', identifier: '' }));
                  setLocalError(null);
                }}
                className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  localForm.idMode === 'email'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Non-Google Email
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full Name" required>
                <input
                  type="text"
                  required
                  value={localForm.displayName}
                  onChange={(e) =>
                    setLocalForm((prev) => ({ ...prev, displayName: e.target.value }))
                  }
                  placeholder="e.g. Ahmad Razak"
                  className={inputCls}
                />
              </Field>
              <Field
                label={localForm.idMode === 'username' ? 'Username' : 'Email Address'}
                required
              >
                <input
                  type={localForm.idMode === 'email' ? 'email' : 'text'}
                  required
                  value={localForm.identifier}
                  onChange={(e) =>
                    setLocalForm((prev) => ({ ...prev, identifier: e.target.value }))
                  }
                  placeholder={
                    localForm.idMode === 'username' ? 'e.g. op_cnc01' : 'staff@company.com'
                  }
                  className={inputCls}
                />
              </Field>
            </div>

            <Field label="Initial Password (min 6 characters)" required>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showLocalPw ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={localForm.password}
                    onChange={(e) =>
                      setLocalForm((prev) => ({ ...prev, password: e.target.value }))
                    }
                    className={`${inputCls} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLocalPw((v) => !v)}
                    aria-label={showLocalPw ? 'Hide password' : 'Show password'}
                    className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    {showLocalPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setLocalForm((prev) => ({ ...prev, password: generateTempPassword(12) }))
                  }
                  className={btnSecondary}
                  title="Generate strong random password"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Generate
                </button>
              </div>
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Department" required>
                <select
                  value={localForm.department}
                  onChange={(e) => {
                    const nextDept = e.target.value as AssignableDepartment;
                    const currentlyEditingMaster = hasAnyMasterPermissionFlag(
                      localForm.masterPermissions,
                    );
                    setLocalForm((prev) => ({
                      ...prev,
                      department: nextDept,
                      isDepartmentHead:
                        nextDept === 'General' ? false : prev.isDepartmentHead,
                      masterPermissions: currentlyEditingMaster
                        ? defaultMasterPermsForDept(nextDept, true)
                        : prev.masterPermissions,
                    }));
                  }}
                  className={inputCls}
                >
                  {USER_ASSIGNABLE_DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex flex-col justify-end gap-2 pb-1">
                <label
                  className={`inline-flex items-center gap-2 text-xs font-medium text-slate-700 ${
                    localForm.department === 'General'
                      ? 'opacity-60 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={localForm.department === 'General'}
                    checked={
                      localForm.department === 'General'
                        ? false
                        : localForm.isDepartmentHead
                    }
                    onChange={(e) =>
                      setLocalForm((prev) => ({ ...prev, isDepartmentHead: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  Department Head (can manage & approve)
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={localForm.isActive}
                    onChange={(e) =>
                      setLocalForm((prev) => ({ ...prev, isActive: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  Account active immediately
                </label>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <label
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 border rounded-lg text-xs transition-colors cursor-pointer ${
                  hasAnyMasterPermissionFlag(localForm.masterPermissions)
                    ? 'border-emerald-300 bg-emerald-50/50 text-slate-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={hasAnyMasterPermissionFlag(localForm.masterPermissions)}
                    onChange={(e) => {
                      const allow = e.target.checked;
                      setLocalForm((prev) => ({
                        ...prev,
                        masterPermissions: allow
                          ? defaultMasterPermsForDept(
                              prev.department === 'General' ? 'Sales' : prev.department,
                              true,
                            )
                          : { ...EMPTY_MASTER_PERMISSIONS },
                      }));
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span className="font-medium">Allow Static Master Data Edit</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  {hasAnyMasterPermissionFlag(localForm.masterPermissions)
                    ? 'Select registries below'
                    : 'Read-only on master data'}
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {MASTER_PERMISSION_KEYS.map((key) => {
                  const checked = Boolean(localForm.masterPermissions[key]);
                  return (
                    <label
                      key={key}
                      className={`flex items-center gap-2.5 px-3 py-2 border rounded-lg text-xs transition-colors cursor-pointer ${
                        checked
                          ? 'border-emerald-300 bg-emerald-50/50 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setLocalForm((prev) => ({
                            ...prev,
                            masterPermissions: {
                              ...prev.masterPermissions,
                              [key]: e.target.checked,
                            },
                          }))
                        }
                        className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                      />
                      <span className="truncate">
                        <span className="font-medium">{MASTER_PERMISSION_LABELS[key].dept}</span>
                        <span className="text-slate-500"> · {MASTER_PERMISSION_LABELS[key].label}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Administrator role stays restricted to verified Google accounts. Passwords are stored securely in Firebase Authentication (never in Firestore).
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setLocalModalOpen(false)}
                className={btnSecondary}
              >
                Cancel
              </button>
              <button type="submit" disabled={savingLocal} className={btnPrimary}>
                {savingLocal ? 'Creating...' : 'Create Local User'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
