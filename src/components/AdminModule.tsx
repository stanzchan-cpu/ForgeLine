import { useEffect, useMemo, useState } from 'react';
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
  ExternalLink,
  Building2,
  Lock,
  ShieldAlert,
  Clock,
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
  type CompanyAccessMode,
  type Department,
  type MasterPermissionKey,
  type MasterPermissions,
  type SecuritySettings,
  type UserInvite,
  type UserProfile,
  type UserRole,
  deriveIsDepartmentHead,
  emailToInviteId,
  formatApprovalLimitSummary,
  formatCompanyAccessSummary,
  formatUserRoleSummary,
  hasAnyMasterPermissionFlag,
  isLocalUsernameEmail,
  resolveLoginEmail,
  validatePasswordPolicy,
} from '../types/erp';
import { FIREBASE_PROJECT_ID } from '../firebase/config';
import { formatUserFriendlyError } from '../firebase/errors';
import { DocumentNumberingTab } from './DocumentNumberingTab';
import { DataImportPanel } from './DataImportPanel';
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
  approvalLevel: string;
  approvalLimit: string;
  unlimitedApproval: boolean;
  isActive: boolean;
  masterPermissions: MasterPermissions;
  companyAccessMode: CompanyAccessMode;
  allowedCompanyIds: string[];
  status: 'Pending Sign-In' | 'Accepted';
}

const DEFAULT_INVITE_FORM: InviteFormState = {
  displayName: '',
  email: '',
  department: 'Sales',
  isDepartmentHead: false,
  approvalLevel: '',
  approvalLimit: '',
  unlimitedApproval: true,
  isActive: true,
  masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
  companyAccessMode: 'restricted',
  allowedCompanyIds: [],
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
  approvalLevel: string;
  approvalLimit: string;
  unlimitedApproval: boolean;
  isActive: boolean;
  masterPermissions: MasterPermissions;
  companyAccessMode: CompanyAccessMode;
  allowedCompanyIds: string[];
}

const DEFAULT_LOCAL_USER_FORM: LocalUserFormState = {
  idMode: 'username',
  displayName: '',
  identifier: '',
  password: '',
  department: 'Production',
  isDepartmentHead: false,
  approvalLevel: '',
  approvalLimit: '',
  unlimitedApproval: true,
  isActive: true,
  masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
  companyAccessMode: 'restricted',
  allowedCompanyIds: [],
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
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const all = letters + digits + symbols;
  const targetLen = Math.max(8, length);
  const array = new Uint32Array(targetLen);
  window.crypto.getRandomValues(array);
  const chars = Array.from(array, (n) => all[n % all.length]);
  chars[0] = letters[array[0] % letters.length];
  chars[1] = digits[array[1] % digits.length];
  return chars.join('');
}

export function AdminModule() {
  const {
    usersList,
    userInvites,
    auditLogs,
    companies,
    activeCompany,
    activeCompanyId,
    securitySettings,
    isRealAdmin,
    profile,
    effectiveRole,
    previewRole,
    setPreviewRole,
    hasAnyMasterAccess,
    canManageMaster,
    updateUserAccess,
    updateUserApprovalSettings,
    updateUserCompanyAccess,
    updateUserMasterPermission,
    updateUserMasterPermissionsBatch,
    updateSecuritySettings,
    createUserInvite,
    updateUserInvite,
    deleteUserInvite,
    createLocalUser,
    sendUserPasswordReset,
    notify,
  } = useErp();

  const currencyLabel = activeCompany?.currency || 'USD';

  const showAdminTabs = isRealAdmin && !previewRole;
  const showAuditTab = showAdminTabs || (hasAnyMasterAccess && !securitySettings.restrictAuditLogsToAdmins);
  const [tab, setTab] = useState<'permissions' | 'security' | 'numbering' | 'import' | 'audit' | 'matrix'>(
    showAdminTabs ? 'permissions' : 'import',
  );
  useEffect(() => {
    if (!showAdminTabs && (tab === 'permissions' || tab === 'security' || tab === 'numbering')) {
      setTab(hasAnyMasterAccess ? 'import' : 'matrix');
    } else if (tab === 'audit' && !showAuditTab) {
      setTab(hasAnyMasterAccess ? 'import' : 'matrix');
    }
  }, [showAdminTabs, showAuditTab, hasAnyMasterAccess, tab]);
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

  const [companyAccessTarget, setCompanyAccessTarget] = useState<UserProfile | null>(null);
  const [editCompanyMode, setEditCompanyMode] = useState<CompanyAccessMode>('all');
  const [editAllowedCompanyIds, setEditAllowedCompanyIds] = useState<string[]>([]);
  const [savingCompanyAccess, setSavingCompanyAccess] = useState(false);

  const [approvalTarget, setApprovalTarget] = useState<UserProfile | null>(null);
  const [editApprovalLevel, setEditApprovalLevel] = useState('');
  const [editApprovalLimit, setEditApprovalLimit] = useState('');
  const [editUnlimitedApproval, setEditUnlimitedApproval] = useState(true);
  const [savingApproval, setSavingApproval] = useState(false);

  const [securityDraft, setSecurityDraft] = useState<SecuritySettings>(securitySettings);
  const [savingSecurity, setSavingSecurity] = useState(false);

  useEffect(() => {
    setSecurityDraft(securitySettings);
  }, [securitySettings]);

  const defaultNewCompanyAccess = (): { mode: CompanyAccessMode; ids: string[] } => {
    if (companies.length === 0) {
      return { mode: 'all', ids: [] };
    }
    const defaultId = activeCompanyId || companies[0]?.id;
    return { mode: 'restricted', ids: defaultId ? [defaultId] : [] };
  };

  const openEditCompanyAccess = (u: UserProfile) => {
    setCompanyAccessTarget(u);
    setEditCompanyMode(u.companyAccessMode || 'all');
    setEditAllowedCompanyIds([...(u.allowedCompanyIds || [])]);
  };

  const handleSaveCompanyAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyAccessTarget) return;
    if (editCompanyMode === 'restricted' && editAllowedCompanyIds.length === 0) {
      notify('error', 'Select at least one company or switch to All Companies.');
      return;
    }
    setSavingCompanyAccess(true);
    try {
      await updateUserCompanyAccess(
        companyAccessTarget.uid,
        editCompanyMode,
        editCompanyMode === 'all' ? [] : editAllowedCompanyIds,
      );
      setCompanyAccessTarget(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSavingCompanyAccess(false);
    }
  };

  const openEditApproval = (u: UserProfile) => {
    setApprovalTarget(u);
    setEditApprovalLevel(u.approvalLevel || '');
    setEditApprovalLimit(
      typeof u.approvalLimit === 'number' && u.approvalLimit > 0 ? String(u.approvalLimit) : '',
    );
    setEditUnlimitedApproval(
      u.unlimitedApproval !== undefined ? Boolean(u.unlimitedApproval) : typeof u.approvalLimit !== 'number',
    );
  };

  const handleSaveApprovalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalTarget) return;
    const numericLimit = Math.max(0, Number(editApprovalLimit) || 0);
    if (!editUnlimitedApproval && numericLimit <= 0) {
      notify('error', 'Enter a positive maximum approval value or check Unlimited.');
      return;
    }
    setSavingApproval(true);
    try {
      await updateUserApprovalSettings(approvalTarget.uid, {
        approvalLevel: editApprovalLevel.trim(),
        approvalLimit: editUnlimitedApproval ? 0 : numericLimit,
        unlimitedApproval: editUnlimitedApproval,
      });
      setApprovalTarget(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSavingApproval(false);
    }
  };

  const handleSaveSecuritySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSecurity(true);
    try {
      await updateSecuritySettings(securityDraft);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSavingSecurity(false);
    }
  };

  const openCreateLocalUser = () => {
    setLocalError(null);
    setCreatedCreds(null);
    setShowLocalPw(true);
    const defaults = defaultNewCompanyAccess();
    setLocalForm({
      idMode: 'username',
      displayName: '',
      identifier: '',
      password: generateTempPassword(Math.max(12, securitySettings.minPasswordLength)),
      department: 'Production',
      isDepartmentHead: false,
      approvalLevel: '',
      approvalLimit: '',
      unlimitedApproval: true,
      isActive: true,
      masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
      companyAccessMode: defaults.mode,
      allowedCompanyIds: defaults.ids,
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
    const pwError = validatePasswordPolicy(localForm.password, securitySettings);
    if (pwError) {
      setLocalError(pwError);
      return;
    }
    if (
      localForm.companyAccessMode === 'restricted' &&
      localForm.allowedCompanyIds.length === 0
    ) {
      setLocalError('Select at least one company or switch Company Access to All Companies.');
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
        approvalLevel: isHead ? localForm.approvalLevel.trim() : '',
        approvalLimit:
          isHead && !localForm.unlimitedApproval
            ? Math.max(0, Number(localForm.approvalLimit) || 0)
            : 0,
        unlimitedApproval: isHead ? localForm.unlimitedApproval : false,
        isActive: localForm.isActive,
        masterPermissions: localForm.masterPermissions,
        companyAccessMode: localForm.companyAccessMode,
        allowedCompanyIds:
          localForm.companyAccessMode === 'all' ? [] : localForm.allowedCompanyIds,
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

  const pendingApprovalUsers = useMemo(
    () =>
      usersList.filter(
        (u) => !u.isActive && u.department === 'General' && u.role === 'viewer',
      ),
    [usersList],
  );

  const openCreateInvite = () => {
    setEditingInvite(null);
    const defaults = defaultNewCompanyAccess();
    setInviteForm({
      displayName: '',
      email: '',
      department: 'Sales',
      isDepartmentHead: false,
      approvalLevel: '',
      approvalLimit: '',
      unlimitedApproval: true,
      isActive: true,
      masterPermissions: { ...EMPTY_MASTER_PERMISSIONS },
      companyAccessMode: defaults.mode,
      allowedCompanyIds: defaults.ids,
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
      approvalLevel: inv.approvalLevel || '',
      approvalLimit:
        typeof inv.approvalLimit === 'number' && inv.approvalLimit > 0
          ? String(inv.approvalLimit)
          : '',
      unlimitedApproval:
        inv.unlimitedApproval !== undefined
          ? Boolean(inv.unlimitedApproval)
          : typeof inv.approvalLimit !== 'number',
      isActive: inv.isActive,
      masterPermissions: { ...inv.masterPermissions },
      companyAccessMode: inv.companyAccessMode || 'all',
      allowedCompanyIds: [...(inv.allowedCompanyIds || [])],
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

    const isAdminInvite = inviteForm.department === 'Executive';
    const nextCompanyMode: CompanyAccessMode = isAdminInvite
      ? 'all'
      : inviteForm.companyAccessMode;
    const nextAllowedCompanyIds =
      nextCompanyMode === 'all' ? [] : inviteForm.allowedCompanyIds;

    if (nextCompanyMode === 'restricted' && nextAllowedCompanyIds.length === 0) {
      notify('error', 'Select at least one company or choose All Companies.');
      return;
    }

    const isHead =
      isAdminInvite
        ? true
        : inviteForm.department === 'General'
          ? false
          : inviteForm.isDepartmentHead;
    const perms = isAdminInvite
      ? { ...ALL_MASTER_PERMISSIONS }
      : inviteForm.masterPermissions;

    setSavingInvite(true);
    try {
      if (editingInvite) {
        await updateUserInvite(editingInvite.id, {
          displayName: cleanName,
          department: inviteForm.department,
          isDepartmentHead: isHead,
          approvalLevel: isHead ? inviteForm.approvalLevel.trim() : '',
          approvalLimit:
            isHead && !inviteForm.unlimitedApproval
              ? Math.max(0, Number(inviteForm.approvalLimit) || 0)
              : 0,
          unlimitedApproval: isHead ? inviteForm.unlimitedApproval : false,
          masterPermissions: perms,
          companyAccessMode: nextCompanyMode,
          allowedCompanyIds: nextAllowedCompanyIds,
          isActive: inviteForm.isActive,
          status: inviteForm.status,
        });
      } else {
        await createUserInvite({
          displayName: cleanName,
          email: cleanEmail,
          department: inviteForm.department,
          isDepartmentHead: isHead,
          approvalLevel: isHead ? inviteForm.approvalLevel.trim() : '',
          approvalLimit:
            isHead && !inviteForm.unlimitedApproval
              ? Math.max(0, Number(inviteForm.approvalLimit) || 0)
              : 0,
          unlimitedApproval: isHead ? inviteForm.unlimitedApproval : false,
          isActive: inviteForm.isActive,
          masterPermissions: perms,
          companyAccessMode: nextCompanyMode,
          allowedCompanyIds: nextAllowedCompanyIds,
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
          ...(showAdminTabs
            ? [
                {
                  key: 'permissions',
                  label: 'Users & Permissions',
                  count: usersList.length + pendingInvitesCount,
                },
                {
                  key: 'security',
                  label: 'Security Settings',
                },
                {
                  key: 'numbering',
                  label: 'Document Numbering',
                },
              ]
            : []),
          ...(showAdminTabs || hasAnyMasterAccess
            ? [{ key: 'import', label: 'Data Import' }]
            : []),
          ...(showAuditTab
            ? [{ key: 'audit', label: 'Audit Log', count: auditLogs.length }]
            : []),
          { key: 'matrix', label: 'Ownership Matrix' },
        ]}
        active={tab}
        onChange={(k) =>
          setTab(k as 'permissions' | 'security' | 'numbering' | 'import' | 'audit' | 'matrix')
        }
      />

      {/* Per-User Static Data Permission Toggles + Pre-Authorized Invitations */}
      {tab === 'permissions' && isRealAdmin && (
        <div className="space-y-6">
          {pendingApprovalUsers.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex items-start gap-3">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 leading-relaxed">
                <strong className="font-semibold">
                  {pendingApprovalUsers.length}{' '}
                  {pendingApprovalUsers.length === 1 ? 'account is' : 'accounts are'} waiting for approval.
                </strong>{' '}
                Assign a department, click their <strong className="font-medium">Company Access</strong> button to pick which companies they can open, then click <strong className="font-medium">Inactive</strong> to activate them.
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Authorized Users &amp; Company Access
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Restrict which companies each user can access, assign departments, and toggle per-registry master data editing.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                {usersList.length} {usersList.length === 1 ? 'account' : 'accounts'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">User</th>
                    <th className="py-2.5 px-3">Department</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Company Access</th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Dept. Head</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Approval Limit</th>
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
                    const accessSummary = formatCompanyAccessSummary(
                      u.companyAccessMode,
                      u.allowedCompanyIds,
                      companies,
                      isTargetAdmin,
                    );
                    const isUnassigned =
                      !isTargetAdmin &&
                      u.companyAccessMode === 'restricted' &&
                      (!u.allowedCompanyIds || u.allowedCompanyIds.length === 0);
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
                        <td className="py-3 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isTargetAdmin}
                            onClick={() => openEditCompanyAccess(u)}
                            title={
                              isTargetAdmin
                                ? 'System Admins always have access to all companies'
                                : 'Click to restrict or change allowed companies'
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors ${
                              isTargetAdmin
                                ? 'bg-slate-50 border-slate-200 text-slate-500 cursor-not-allowed'
                                : isUnassigned
                                  ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100 cursor-pointer'
                                  : u.companyAccessMode === 'restricted'
                                    ? 'bg-blue-50 border-blue-200 text-[#1D4ED8] hover:bg-blue-100 cursor-pointer'
                                    : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400 hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <Building2 className="w-3 h-3 shrink-0" />
                            <span className="max-w-[140px] truncate">{accessSummary}</span>
                          </button>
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
                        <td className="py-3 px-3 whitespace-nowrap">
                          {isTargetAdmin ? (
                            <span className="text-[11px] font-medium text-emerald-700">
                              Unlimited (Admin)
                            </span>
                          ) : isHead ? (
                            <button
                              type="button"
                              onClick={() => openEditApproval(u)}
                              title="Click to configure approval level and value limit"
                              className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium bg-blue-50 border border-blue-200 text-[#1D4ED8] rounded-md hover:bg-blue-100 cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3 h-3 shrink-0" />
                              <span className="max-w-[140px] truncate">
                                {formatApprovalLimitSummary(
                                  true,
                                  u.approvalLevel,
                                  u.approvalLimit,
                                  u.unlimitedApproval,
                                  currencyLabel,
                                  false,
                                )}
                              </span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Staff only</span>
                          )}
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
              Department staff can create &amp; edit <strong className="text-slate-700">transactions</strong> in their own department (such as SO/SQ, WO, PR, PO Draft). Tick <strong className="text-slate-700">Dept. Head</strong> to grant approval authority and click <strong className="text-slate-700">Approval Limit</strong> to cap value (e.g., PO approval). Keep <strong className="text-slate-700">Edit Master Data</strong> unchecked to lock static master registries.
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
                      <th className="py-2.5 px-4">Company Access</th>
                      <th className="py-2.5 px-4">Master Data Edit</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Invited By</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {userInvites.map((inv) => {
                      const isHead = deriveIsDepartmentHead(inv.role, inv.isDepartmentHead);
                      const isAdminInvite = inv.role === 'admin' || inv.department === 'Executive';
                      const enabledCount = isAdminInvite
                        ? MASTER_PERMISSION_KEYS.length
                        : MASTER_PERMISSION_KEYS.filter((k) => Boolean(inv.masterPermissions?.[k])).length;
                      const accessSummary = formatCompanyAccessSummary(
                        inv.companyAccessMode,
                        inv.allowedCompanyIds,
                        companies,
                        isAdminInvite,
                      );
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-medium text-slate-900">{inv.displayName}</div>
                            <div className="text-[11px] text-slate-500">{inv.email}</div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-800">
                            {formatUserRoleSummary(inv.department, isHead, inv.role)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                            <span className="inline-flex items-center gap-1.5">
                              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              {accessSummary}
                            </span>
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

      {/* Security Settings (Admin Only) */}
      {tab === 'security' && isRealAdmin && (
        <form
          onSubmit={(e) => void handleSaveSecuritySettings(e)}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1D4ED8]" />
                Workspace Security Settings
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Controls enforced across login, company isolation, session timeout, audit visibility, and data exports.
              </p>
            </div>
            <button type="submit" disabled={savingSecurity} className={btnPrimary}>
              {savingSecurity ? 'Saving...' : 'Save Security Settings'}
            </button>
          </div>

          <div className="p-6 space-y-6">
            {/* Access & Sign-In Policies */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">Sign-In &amp; Onboarding</h3>
              <label className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Require Admin Approval for New Google Sign-Ins
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    Uninvited users who sign in with Google start deactivated with zero company access until an Administrator assigns their department and allowed companies.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft.requirePreApproval}
                  onChange={(e) =>
                    setSecurityDraft((prev) => ({ ...prev, requirePreApproval: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
              </label>

              <label className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Allow Local Username / Password Login
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    Disable this if your organization requires Google sign-in only. Active local sessions are signed out automatically on refresh.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft.allowLocalLogin}
                  onChange={(e) =>
                    setSecurityDraft((prev) => ({ ...prev, allowLocalLogin: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
              </label>
            </div>

            {/* Password & Session Policies */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                Passwords &amp; Session Timeout
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Minimum Password Length (Local Accounts)">
                  <select
                    value={securityDraft.minPasswordLength}
                    onChange={(e) =>
                      setSecurityDraft((prev) => ({
                        ...prev,
                        minPasswordLength: Number(e.target.value),
                      }))
                    }
                    className={inputCls}
                  >
                    <option value={6}>6 characters</option>
                    <option value={8}>8 characters (Recommended)</option>
                    <option value={10}>10 characters</option>
                    <option value={12}>12 characters</option>
                  </select>
                </Field>
                <Field label="Auto Sign-Out After Inactivity">
                  <select
                    value={securityDraft.sessionIdleTimeoutMinutes}
                    onChange={(e) =>
                      setSecurityDraft((prev) => ({
                        ...prev,
                        sessionIdleTimeoutMinutes: Number(e.target.value),
                      }))
                    }
                    className={inputCls}
                  >
                    <option value={0}>Off (stay signed in)</option>
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>1 hour (Recommended)</option>
                    <option value={120}>2 hours</option>
                    <option value={240}>4 hours</option>
                  </select>
                </Field>
              </div>
              <label className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Require Letters &amp; Numbers in Passwords
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Requires newly created local account passwords to include at least one letter and one digit.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft.requireStrongPassword}
                  onChange={(e) =>
                    setSecurityDraft((prev) => ({
                      ...prev,
                      requireStrongPassword: e.target.checked,
                    }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
              </label>
            </div>

            {/* Data Governance Policies */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <h3 className="text-xs font-semibold text-slate-900">Audit &amp; Data Protection</h3>
              <label className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Restrict Audit Log to Administrators Only
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    When enabled, only System Admins can view the workspace audit trail (enforced directly in database security rules).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft.restrictAuditLogsToAdmins}
                  onChange={(e) =>
                    setSecurityDraft((prev) => ({
                      ...prev,
                      restrictAuditLogsToAdmins: e.target.checked,
                    }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
              </label>

              <label className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Allow Non-Admin Users to Export CSV Files
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    Turn off to hide CSV download buttons for non-admin staff while still allowing Administrators to export reports.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft.allowCsvExport}
                  onChange={(e) =>
                    setSecurityDraft((prev) => ({ ...prev, allowCsvExport: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
              </label>
            </div>

            {/* Purchasing Approval & Email Dispatch */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <h3 className="text-xs font-semibold text-slate-900">
                Purchasing Approval &amp; Email Dispatch
              </h3>
              <label className="flex items-start justify-between gap-4 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Require Dept. Head Approval on Purchase Orders
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    When enabled, Purchasing staff submit POs for approval by a Purchasing Manager (Dept. Head) within their configured value limit before issuing to suppliers.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft.poApprovalRequired}
                  onChange={(e) =>
                    setSecurityDraft((prev) => ({
                      ...prev,
                      poApprovalRequired: e.target.checked,
                    }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8] shrink-0"
                />
              </label>

              <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                <Field label="Default Internal CC Email for Approved POs">
                  <input
                    type="email"
                    value={securityDraft.poInternalCcEmail}
                    onChange={(e) =>
                      setSecurityDraft((prev) => ({
                        ...prev,
                        poInternalCcEmail: e.target.value,
                      }))
                    }
                    placeholder={activeCompany?.contactEmail || 'procurement@company.com'}
                    className={inputCls}
                  />
                </Field>
                <p className="text-[11px] text-slate-500">
                  Pre-filled as the CC recipient whenever an approved Purchase Order is dispatched to a supplier. Leaves blank to fall back to the active company contact email.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-[11px] text-slate-600 leading-relaxed">
              Always-on database safeguards: per-user company isolation on every record query and write, cross-company document link validation, immutable audit trail (no edits or deletes), and self-lockout protection preventing Admins from removing their own access.
            </div>
          </div>
        </form>
      )}

      {/* Auto-Running Document Numbering */}
      {tab === 'numbering' && isRealAdmin && <DocumentNumberingTab />}

      {/* Bulk Data Import */}
      {tab === 'import' && (isRealAdmin || hasAnyMasterAccess) && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-5">
            <h2 className="text-sm font-semibold text-slate-900">Bulk Data Import</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Import Materials, Finished Goods, All Items, Vendors, Customers, Inventory Stock, Work Centers, or Finance Terms from Excel (.xlsx / .xls) or CSV files.
            </p>
          </div>
          <DataImportPanel defaultDataset="materials" />
        </div>
      )}

      {/* Immutable Audit Log */}
      {tab === 'audit' && (
        <div className="space-y-4">
          {!isRealAdmin && (securitySettings.restrictAuditLogsToAdmins || !hasAnyMasterAccess) ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              {securitySettings.restrictAuditLogsToAdmins
                ? 'Audit logs are restricted to Administrators by your workspace Security Settings.'
                : 'Audit logs are visible only to Admins and users authorized to maintain static master data.'}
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
                    <option value="purchaseRequisitions">Purchase Requisitions</option>
                    <option value="purchaseOrders">Purchase Orders</option>
                    <option value="companies">Companies</option>
                    <option value="documentSequences">Document Numbering</option>
                    <option value="customsDeclarations">Kastam &amp; LMW</option>
                    <option value="users">User Permissions</option>
                    <option value="securitySettings">Security Settings</option>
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

          {inviteForm.department !== 'Executive' &&
            inviteForm.department !== 'General' &&
            inviteForm.isDepartmentHead && (
              <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-lg space-y-3">
                <p className="text-[11px] font-semibold text-blue-900">
                  Approval Authority &amp; Value Limit
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Approval Level Label">
                    <input
                      type="text"
                      value={inviteForm.approvalLevel}
                      onChange={(e) =>
                        setInviteForm((prev) => ({ ...prev, approvalLevel: e.target.value }))
                      }
                      placeholder="e.g. Level 1 Manager"
                      className={inputCls}
                      maxLength={40}
                    />
                  </Field>
                  <Field label={`Max Approval Value (${currencyLabel})`}>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      disabled={inviteForm.unlimitedApproval}
                      value={inviteForm.unlimitedApproval ? '' : inviteForm.approvalLimit}
                      onChange={(e) =>
                        setInviteForm((prev) => ({ ...prev, approvalLimit: e.target.value }))
                      }
                      placeholder={inviteForm.unlimitedApproval ? 'Unlimited' : 'e.g. 50000'}
                      className={`${inputCls} disabled:bg-slate-100 disabled:text-slate-400`}
                    />
                  </Field>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteForm.unlimitedApproval}
                    onChange={(e) =>
                      setInviteForm((prev) => ({ ...prev, unlimitedApproval: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  Unlimited approval value
                </label>
              </div>
            )}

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

          {/* Company Access Control */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Company Access
              </span>
              {inviteForm.department === 'Executive' && (
                <span className="text-[11px] text-slate-500">
                  Admins always access all companies
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                className={`flex items-center gap-2.5 px-3 py-2 border rounded-lg text-xs ${
                  inviteForm.department === 'Executive'
                    ? 'border-blue-200 bg-blue-50/40 text-slate-600 cursor-not-allowed'
                    : inviteForm.companyAccessMode === 'all'
                      ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900 cursor-pointer'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="invite-company-access"
                  disabled={inviteForm.department === 'Executive'}
                  checked={
                    inviteForm.department === 'Executive' ||
                    inviteForm.companyAccessMode === 'all'
                  }
                  onChange={() =>
                    setInviteForm((prev) => ({
                      ...prev,
                      companyAccessMode: 'all',
                      allowedCompanyIds: [],
                    }))
                  }
                  className="text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                <span>All Companies</span>
              </label>
              <label
                className={`flex items-center gap-2.5 px-3 py-2 border rounded-lg text-xs ${
                  inviteForm.department === 'Executive'
                    ? 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                    : inviteForm.companyAccessMode === 'restricted'
                      ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900 cursor-pointer'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="invite-company-access"
                  disabled={inviteForm.department === 'Executive'}
                  checked={
                    inviteForm.department !== 'Executive' &&
                    inviteForm.companyAccessMode === 'restricted'
                  }
                  onChange={() =>
                    setInviteForm((prev) => ({
                      ...prev,
                      companyAccessMode: 'restricted',
                      allowedCompanyIds:
                        prev.allowedCompanyIds.length > 0
                          ? prev.allowedCompanyIds
                          : activeCompanyId
                            ? [activeCompanyId]
                            : companies[0]
                              ? [companies[0].id]
                              : [],
                    }))
                  }
                  className="text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                <span>Selected Companies Only</span>
              </label>
            </div>
            {inviteForm.department !== 'Executive' &&
              inviteForm.companyAccessMode === 'restricted' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {companies.length === 0 ? (
                    <p className="text-[11px] text-amber-700 col-span-2">
                      No companies created yet. Choose All Companies or create a company first.
                    </p>
                  ) : (
                    companies.map((c) => {
                      const checked = inviteForm.allowedCompanyIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#1D4ED8]/50 bg-blue-50/40 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setInviteForm((prev) => ({
                                ...prev,
                                allowedCompanyIds: e.target.checked
                                  ? [...prev.allowedCompanyIds, c.id]
                                  : prev.allowedCompanyIds.filter((id) => id !== c.id),
                              }))
                            }
                            className="w-3.5 h-3.5 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                          />
                          <span className="truncate">
                            <span className="font-mono font-medium">{c.code}</span>
                            <span className="text-slate-500"> · {c.name}</span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              )}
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
              <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 leading-relaxed space-y-2">
                <p className="font-medium">{localError}</p>
                {localError.includes('Email/Password sign-in is not enabled') && (
                  <div className="pt-1.5 border-t border-red-200/80 text-red-800 space-y-1.5">
                    <ol className="list-decimal list-inside space-y-0.5 text-[11px]">
                      <li>
                        Open Firebase Console for project{' '}
                        <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span>.
                      </li>
                      <li>Go to Authentication → Sign-in method → Email/Password.</li>
                      <li>Turn on Enable (leave Email link off) and click Save.</li>
                      <li>Return here and click Create User again.</li>
                    </ol>
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-900 underline hover:text-red-700"
                    >
                      Open Firebase Sign-in Providers
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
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

            <Field
              label={`Initial Password (min ${securitySettings.minPasswordLength} chars${securitySettings.requireStrongPassword ? ', letters & numbers' : ''})`}
              required
            >
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showLocalPw ? 'text' : 'password'}
                    required
                    minLength={securitySettings.minPasswordLength}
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
                    setLocalForm((prev) => ({
                      ...prev,
                      password: generateTempPassword(
                        Math.max(12, securitySettings.minPasswordLength),
                      ),
                    }))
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

            {localForm.department !== 'General' && localForm.isDepartmentHead && (
              <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-lg space-y-3">
                <p className="text-[11px] font-semibold text-blue-900">
                  Approval Authority &amp; Value Limit
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Approval Level Label">
                    <input
                      type="text"
                      value={localForm.approvalLevel}
                      onChange={(e) =>
                        setLocalForm((prev) => ({ ...prev, approvalLevel: e.target.value }))
                      }
                      placeholder="e.g. Level 1 Manager"
                      className={inputCls}
                      maxLength={40}
                    />
                  </Field>
                  <Field label={`Max Approval Value (${currencyLabel})`}>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      disabled={localForm.unlimitedApproval}
                      value={localForm.unlimitedApproval ? '' : localForm.approvalLimit}
                      onChange={(e) =>
                        setLocalForm((prev) => ({ ...prev, approvalLimit: e.target.value }))
                      }
                      placeholder={localForm.unlimitedApproval ? 'Unlimited' : 'e.g. 50000'}
                      className={`${inputCls} disabled:bg-slate-100 disabled:text-slate-400`}
                    />
                  </Field>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={localForm.unlimitedApproval}
                    onChange={(e) =>
                      setLocalForm((prev) => ({ ...prev, unlimitedApproval: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  Unlimited approval value
                </label>
              </div>
            )}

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

            {/* Company Access Control */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Company Access
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label
                  className={`flex items-center gap-2.5 px-3 py-2 border rounded-lg text-xs cursor-pointer ${
                    localForm.companyAccessMode === 'all'
                      ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="local-company-access"
                    checked={localForm.companyAccessMode === 'all'}
                    onChange={() =>
                      setLocalForm((prev) => ({
                        ...prev,
                        companyAccessMode: 'all',
                        allowedCompanyIds: [],
                      }))
                    }
                    className="text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  <span>All Companies</span>
                </label>
                <label
                  className={`flex items-center gap-2.5 px-3 py-2 border rounded-lg text-xs cursor-pointer ${
                    localForm.companyAccessMode === 'restricted'
                      ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="local-company-access"
                    checked={localForm.companyAccessMode === 'restricted'}
                    onChange={() =>
                      setLocalForm((prev) => ({
                        ...prev,
                        companyAccessMode: 'restricted',
                        allowedCompanyIds:
                          prev.allowedCompanyIds.length > 0
                            ? prev.allowedCompanyIds
                            : activeCompanyId
                              ? [activeCompanyId]
                              : companies[0]
                                ? [companies[0].id]
                                : [],
                      }))
                    }
                    className="text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  <span>Selected Companies Only</span>
                </label>
              </div>
              {localForm.companyAccessMode === 'restricted' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {companies.length === 0 ? (
                    <p className="text-[11px] text-amber-700 col-span-2">
                      No companies created yet. Choose All Companies or create a company first.
                    </p>
                  ) : (
                    companies.map((c) => {
                      const checked = localForm.allowedCompanyIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#1D4ED8]/50 bg-blue-50/40 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setLocalForm((prev) => ({
                                ...prev,
                                allowedCompanyIds: e.target.checked
                                  ? [...prev.allowedCompanyIds, c.id]
                                  : prev.allowedCompanyIds.filter((id) => id !== c.id),
                              }))
                            }
                            className="w-3.5 h-3.5 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                          />
                          <span className="truncate">
                            <span className="font-mono font-medium">{c.code}</span>
                            <span className="text-slate-500"> · {c.name}</span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              )}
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

      {/* Edit User Company Access Modal */}
      <Modal
        open={Boolean(companyAccessTarget)}
        title={
          companyAccessTarget
            ? `Company Access — ${companyAccessTarget.displayName}`
            : 'Company Access'
        }
        subtitle="Control which companies this user can view, switch to, and edit. Enforced directly in database security rules."
        onClose={() => setCompanyAccessTarget(null)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveCompanyAccess(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label
              className={`flex items-start gap-2.5 p-3 border rounded-lg text-xs cursor-pointer transition-colors ${
                editCompanyMode === 'all'
                  ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="edit-company-mode"
                checked={editCompanyMode === 'all'}
                onChange={() => {
                  setEditCompanyMode('all');
                  setEditAllowedCompanyIds([]);
                }}
                className="mt-0.5 text-[#1D4ED8] focus:ring-[#1D4ED8]"
              />
              <div>
                <p className="font-semibold">All Companies</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Can access current and future companies.
                </p>
              </div>
            </label>
            <label
              className={`flex items-start gap-2.5 p-3 border rounded-lg text-xs cursor-pointer transition-colors ${
                editCompanyMode === 'restricted'
                  ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="edit-company-mode"
                checked={editCompanyMode === 'restricted'}
                onChange={() => setEditCompanyMode('restricted')}
                className="mt-0.5 text-[#1D4ED8] focus:ring-[#1D4ED8]"
              />
              <div>
                <p className="font-semibold">Selected Companies</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Strictly isolated to checked companies only.
                </p>
              </div>
            </label>
          </div>

          {editCompanyMode === 'restricted' && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-700">Allowed Companies</p>
              {companies.length === 0 ? (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  No companies available yet. Create a company first or select All Companies.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {companies.map((c) => {
                    const checked = editAllowedCompanyIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 border rounded-lg text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#1D4ED8]/50 bg-blue-50/40 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setEditAllowedCompanyIds((prev) =>
                                e.target.checked
                                  ? [...prev, c.id]
                                  : prev.filter((id) => id !== c.id),
                              )
                            }
                            className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                          />
                          <span className="truncate">
                            <span className="font-mono font-semibold">{c.code}</span>
                            <span className="text-slate-500"> · {c.name}</span>
                          </span>
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {c.status}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCompanyAccessTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={savingCompanyAccess} className={btnPrimary}>
              {savingCompanyAccess ? 'Saving...' : 'Save Company Access'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit User Approval Authority & Value Limit Modal */}
      <Modal
        open={Boolean(approvalTarget)}
        title={
          approvalTarget
            ? `Approval Limit — ${approvalTarget.displayName}`
            : 'Approval Limit'
        }
        onClose={() => setApprovalTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveApprovalSettings} className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-600">
            Configure the approval level label and maximum document value (such as Purchase Order total in <strong className="font-semibold">{currencyLabel}</strong>) that{' '}
            <span className="font-medium text-slate-900">{approvalTarget?.displayName}</span>{' '}
            is authorized to approve.
          </div>

          <Field label="Approval Level Label">
            <input
              type="text"
              value={editApprovalLevel}
              onChange={(e) => setEditApprovalLevel(e.target.value)}
              placeholder="e.g. Level 1 Manager, Level 2 Director"
              className={inputCls}
              maxLength={40}
            />
          </Field>

          <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
            <input
              type="checkbox"
              checked={editUnlimitedApproval}
              onChange={(e) => setEditUnlimitedApproval(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
            />
            <div>
              <p className="text-xs font-semibold text-slate-900">Unlimited approval value</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Allow this Department Head to approve any document amount regardless of value.
              </p>
            </div>
          </label>

          {!editUnlimitedApproval && (
            <Field label={`Maximum Approval Value (${currencyLabel})`} required>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={editApprovalLimit}
                onChange={(e) => setEditApprovalLimit(e.target.value)}
                placeholder="e.g. 25000"
                className={inputCls}
              />
            </Field>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setApprovalTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={savingApproval} className={btnPrimary}>
              {savingApproval ? 'Saving...' : 'Save Approval Limit'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
