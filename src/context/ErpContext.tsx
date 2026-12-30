import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  getSecondaryAuth,
  googleProvider,
} from '../firebase/config';
import {
  formatUserFriendlyError,
  handleFirestoreError,
  OperationType,
} from '../firebase/errors';
import {
  ALL_MASTER_PERMISSIONS,
  EMPTY_MASTER_PERMISSIONS,
  MASTER_PERMISSION_KEYS,
  type ApprovalStatus,
  type AuditAction,
  type AuditEntityType,
  type AuditLogEntry,
  type BOMItem,
  type Company,
  type CompanyEnabledModules,
  type CompanyModuleKey,
  type CompanyStatus,
  type Customer,
  type CustomsDeclaration,
  type Department,
  type DocumentDateFormat,
  type DocumentResetPolicy,
  type DocumentSeparator,
  type DocumentSequence,
  type DocumentSequenceType,
  type FinanceTerm,
  type InventoryItem,
  type Invoice,
  type MasterPermissionKey,
  type MasterPermissions,
  type MaterialPriceQuote,
  type PurchaseOrder,
  ROLE_DEFAULT_MASTER_PERMISSIONS,
  ROLE_DEPARTMENT,
  type SalesOrder,
  type Shift,
  type Shipment,
  type UserInvite,
  type UserProfile,
  type UserRole,
  type Vendor,
  type WorkCenter,
  type WorkOrder,
  deriveIsDepartmentHead,
  emailToInviteId,
  isLocalUsernameEmail,
  resolveLoginEmail,
  resolveRoleFromDepartment,
} from '../types/erp';
import {
  buildDefaultSequenceConfig,
  computeFallbackNextNumber,
  DOCUMENT_SEQUENCE_DEFS,
  DOCUMENT_SEQUENCE_MAP,
  formatDocumentNumber,
  getSequenceDocId,
  resolveEffectiveCounter,
  sanitizeCodeToken,
} from '../utils/documentNumbering';
import { seedSampleErpData } from '../utils/seedData';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

const AUDITED_COLLECTIONS = new Set<string>([...MASTER_PERMISSION_KEYS, 'materialPrices', 'companies', 'customsDeclarations']);
const ACTIVE_COMPANY_STORAGE_KEY = 'forgeline_active_company_id';
const COMPANY_SCOPED_COLLECTIONS = new Set<string>([
  'customers',
  'vendors',
  'materialPrices',
  'boms',
  'workCenters',
  'shifts',
  'inventory',
  'financeTerms',
  'salesOrders',
  'workOrders',
  'purchaseOrders',
  'shipments',
  'invoices',
  'customsDeclarations',
]);

function sanitizeAuditSnapshot(obj: Record<string, unknown> | undefined | null): Record<string, unknown> {
  if (!obj) return {};
  const clean: Record<string, unknown> = {};
  const skip = new Set(['id', 'ownerId', 'createdAt', 'updatedAt']);
  let count = 0;
  for (const [k, v] of Object.entries(obj)) {
    if (skip.has(k)) continue;
    if (count >= 25) break;
    if (v === undefined) continue;
    if (typeof v === 'string') {
      clean[k] = v.slice(0, 240);
      count++;
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      clean[k] = v;
      count++;
    } else if (Array.isArray(v)) {
      if (v.length === 0) {
        clean[k] = '0 items';
      } else {
        const preview = v
          .slice(0, 6)
          .map((item) => {
            if (typeof item === 'object' && item !== null) {
              const rec = item as Record<string, unknown>;
              if (rec.itemCode) return `${String(rec.itemCode)}×${String(rec.qtyPer ?? 1)}`;
              if (rec.operation) return `${String(rec.seq ?? '')}:${String(rec.operation)}`;
            }
            return String(item);
          })
          .join(', ');
        clean[k] = `${v.length} items (${preview}${v.length > 6 ? ', …' : ''})`.slice(0, 240);
      }
      count++;
    } else if (typeof v === 'object') {
      // Flat nested booleans (e.g., masterPermissions)
      const nested: Record<string, unknown> = {};
      for (const [nk, nv] of Object.entries(v as Record<string, unknown>)) {
        if (typeof nv === 'boolean' || typeof nv === 'string' || typeof nv === 'number') {
          nested[nk] = nv;
        }
      }
      clean[k] = nested;
      count++;
    }
  }
  return clean;
}

function getRecordLabel(collectionName: string, data: Record<string, unknown>, fallbackId: string): string {
  if (collectionName === 'customers' || collectionName === 'vendors') {
    const code = String(data.code || '');
    const name = String(data.companyName || '');
    return `${code} ${name}`.trim().slice(0, 180) || fallbackId;
  }
  if (collectionName === 'boms') {
    return `${String(data.itemCode || '')} ${String(data.partName || '')}`.trim().slice(0, 180) || fallbackId;
  }
  if (collectionName === 'materialPrices') {
    return `${String(data.materialCode || '')} — ${String(data.vendorName || '')}`.trim().slice(0, 180) || fallbackId;
  }
  if (collectionName === 'inventory') {
    return `${String(data.sku || '')} ${String(data.itemName || '')}`.trim().slice(0, 180) || fallbackId;
  }
  if (collectionName === 'users') {
    return `${String(data.displayName || '')} (${String(data.email || '')})`.trim().slice(0, 180) || fallbackId;
  }
  if (collectionName === 'companies') {
    return `${String(data.code || '')} ${String(data.name || '')}`.trim().slice(0, 180) || fallbackId;
  }
  if (collectionName === 'customsDeclarations') {
    return `${String(data.formType || '')} ${String(data.formNo || '')}`.trim().slice(0, 180) || fallbackId;
  }
  return `${String(data.code || '')} ${String(data.name || '')}`.trim().slice(0, 180) || fallbackId;
}

function computeDiffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changed.push(key);
    }
  }
  return changed.slice(0, 20);
}

interface ErpContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isRealAdmin: boolean;
  effectiveRole: UserRole;
  previewRole: UserRole | null;
  setPreviewRole: (role: UserRole | null) => void;
  loadingData: boolean;
  isSeeded: boolean;
  seeding: boolean;
  customers: Customer[];
  vendors: Vendor[];
  materialPrices: MaterialPriceQuote[];
  boms: BOMItem[];
  workCenters: WorkCenter[];
  shifts: Shift[];
  inventory: InventoryItem[];
  financeTerms: FinanceTerm[];
  salesOrders: SalesOrder[];
  workOrders: WorkOrder[];
  purchaseOrders: PurchaseOrder[];
  shipments: Shipment[];
  invoices: Invoice[];
  customsDeclarations: CustomsDeclaration[];
  companies: Company[];
  activeCompany: Company | null;
  activeCompanyId: string | null;
  setActiveCompanyId: (companyId: string) => void;
  companyRecordCounts: Record<string, number>;
  documentSequences: DocumentSequence[];
  isModuleEnabled: (key: CompanyModuleKey) => boolean;
  usersList: UserProfile[];
  userInvites: UserInvite[];
  auditLogs: AuditLogEntry[];
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  notify: (tone: ToastNotice['tone'], message: string) => void;
  signInGoogle: () => Promise<void>;
  signInLocal: (identifier: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshAll: () => Promise<void>;
  runSampleSeed: () => Promise<void>;
  canManage: (ownerRole: UserRole) => boolean;
  canManageMaster: (key: MasterPermissionKey) => boolean;
  hasAnyMasterAccess: boolean;
  createRecord: <T extends Record<string, unknown>>(
    collectionName: string,
    id: string,
    data: T,
  ) => Promise<void>;
  updateRecord: (
    collectionName: string,
    id: string,
    data: Record<string, unknown>,
  ) => Promise<void>;
  deleteRecord: (collectionName: string, id: string) => Promise<void>;
  approvePartyRecord: (
    collectionName: 'customers' | 'vendors',
    id: string,
    decision: Exclude<ApprovalStatus, 'Pending Approval'>,
  ) => Promise<void>;
  updateUserRole: (
    targetUid: string,
    role: UserRole,
    isActive: boolean,
  ) => Promise<void>;
  updateUserAccess: (
    targetUid: string,
    input: {
      department: Department;
      isDepartmentHead: boolean;
      isActive: boolean;
      masterPermissions?: MasterPermissions;
    },
  ) => Promise<void>;
  updateUserMasterPermission: (
    targetUid: string,
    key: MasterPermissionKey,
    enabled: boolean,
  ) => Promise<void>;
  updateUserMasterPermissionsBatch: (
    targetUid: string,
    nextPerms: MasterPermissions,
    summaryText: string,
  ) => Promise<void>;
  createUserInvite: (input: {
    email: string;
    displayName: string;
    department: Department;
    isDepartmentHead: boolean;
    isActive: boolean;
    masterPermissions: MasterPermissions;
  }) => Promise<void>;
  updateUserInvite: (
    inviteId: string,
    patch: {
      displayName: string;
      department: Department;
      isDepartmentHead: boolean;
      masterPermissions: MasterPermissions;
      isActive: boolean;
      status: 'Pending Sign-In' | 'Accepted';
    },
  ) => Promise<void>;
  deleteUserInvite: (inviteId: string) => Promise<void>;
  createLocalUser: (input: {
    displayName: string;
    username?: string;
    email: string;
    password: string;
    department: Exclude<Department, 'Executive'>;
    isDepartmentHead: boolean;
    isActive: boolean;
    masterPermissions: MasterPermissions;
  }) => Promise<void>;
  sendUserPasswordReset: (email: string) => Promise<void>;
  toggleCompanyStatus: (companyId: string, nextStatus: CompanyStatus) => Promise<void>;
  toggleCompanyModule: (
    companyId: string,
    key: CompanyModuleKey,
    enabled: boolean,
  ) => Promise<void>;
  setDefaultCompany: (companyId: string) => Promise<void>;
  saveDocumentSequence: (input: {
    docType: DocumentSequenceType;
    alphaPrefix: string;
    prefix: string;
    separator: DocumentSeparator;
    dateFormat: DocumentDateFormat;
    padding: number;
    nextNumber: number;
    suffix: string;
    resetPolicy: DocumentResetPolicy;
    enabled: boolean;
  }) => Promise<void>;
  initializeDefaultSequences: () => Promise<void>;
  previewNextDocumentNumber: (docType: DocumentSequenceType) => {
    number: string;
    isAuto: boolean;
    isConfigured: boolean;
  };
  consumeDocumentNumber: (
    docType: DocumentSequenceType,
    submittedNumber: string,
  ) => Promise<string>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function generateDocId(prefix: string): string {
  return makeId(prefix);
}

export function ErpProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [previewRole, setPreviewRole] = useState<UserRole | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [isSeeded, setIsSeeded] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [rawCustomers, setRawCustomers] = useState<Customer[]>([]);
  const [rawVendors, setRawVendors] = useState<Vendor[]>([]);
  const [rawMaterialPrices, setRawMaterialPrices] = useState<MaterialPriceQuote[]>([]);
  const [rawBoms, setRawBoms] = useState<BOMItem[]>([]);
  const [rawWorkCenters, setRawWorkCenters] = useState<WorkCenter[]>([]);
  const [rawShifts, setRawShifts] = useState<Shift[]>([]);
  const [rawInventory, setRawInventory] = useState<InventoryItem[]>([]);
  const [rawFinanceTerms, setRawFinanceTerms] = useState<FinanceTerm[]>([]);
  const [rawSalesOrders, setRawSalesOrders] = useState<SalesOrder[]>([]);
  const [rawWorkOrders, setRawWorkOrders] = useState<WorkOrder[]>([]);
  const [rawPurchaseOrders, setRawPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [rawShipments, setRawShipments] = useState<Shipment[]>([]);
  const [rawInvoices, setRawInvoices] = useState<Invoice[]>([]);
  const [rawCustomsDeclarations, setRawCustomsDeclarations] = useState<CustomsDeclaration[]>([]);
  const [rawDocumentSequences, setRawDocumentSequences] = useState<DocumentSequence[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyIdState, setActiveCompanyIdState] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [userInvites, setUserInvites] = useState<UserInvite[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const setActiveCompanyId = useCallback((companyId: string) => {
    setActiveCompanyIdState(companyId);
    try {
      window.localStorage.setItem(ACTIVE_COMPANY_STORAGE_KEY, companyId);
    } catch {
      // Ignore storage errors inside restricted frames
    }
  }, []);

  const defaultCompany = useMemo<Company | null>(() => {
    if (companies.length === 0) return null;
    return companies.find((c) => c.isDefault) || companies[0];
  }, [companies]);

  const activeCompany = useMemo<Company | null>(() => {
    if (companies.length === 0) return null;
    if (activeCompanyIdState) {
      const exact = companies.find((c) => c.id === activeCompanyIdState);
      if (exact && exact.status === 'Enabled') return exact;
    }
    const firstEnabled = companies.find((c) => c.status === 'Enabled');
    if (firstEnabled) return firstEnabled;
    if (activeCompanyIdState) {
      const fallbackExact = companies.find((c) => c.id === activeCompanyIdState);
      if (fallbackExact) return fallbackExact;
    }
    return defaultCompany;
  }, [companies, activeCompanyIdState, defaultCompany]);

  const activeCompanyId = activeCompany?.id ?? null;

  const isModuleEnabled = useCallback(
    (key: CompanyModuleKey): boolean => {
      if (!activeCompany) return true;
      return Boolean(activeCompany.enabledModules?.[key] ?? true);
    },
    [activeCompany],
  );

  const scopeList = useCallback(
    <T extends { companyId?: string }>(items: T[]): T[] => {
      if (!activeCompany) return items;
      const isDefaultActive = activeCompany.id === defaultCompany?.id;
      return items.filter(
        (item) =>
          item.companyId === activeCompany.id ||
          (!item.companyId && isDefaultActive),
      );
    },
    [activeCompany, defaultCompany],
  );

  const customers = useMemo(() => scopeList(rawCustomers), [rawCustomers, scopeList]);
  const vendors = useMemo(() => scopeList(rawVendors), [rawVendors, scopeList]);
  const materialPrices = useMemo(() => scopeList(rawMaterialPrices), [rawMaterialPrices, scopeList]);
  const boms = useMemo(() => scopeList(rawBoms), [rawBoms, scopeList]);
  const workCenters = useMemo(() => scopeList(rawWorkCenters), [rawWorkCenters, scopeList]);
  const shifts = useMemo(() => scopeList(rawShifts), [rawShifts, scopeList]);
  const inventory = useMemo(() => scopeList(rawInventory), [rawInventory, scopeList]);
  const financeTerms = useMemo(() => scopeList(rawFinanceTerms), [rawFinanceTerms, scopeList]);
  const salesOrders = useMemo(() => scopeList(rawSalesOrders), [rawSalesOrders, scopeList]);
  const workOrders = useMemo(() => scopeList(rawWorkOrders), [rawWorkOrders, scopeList]);
  const purchaseOrders = useMemo(() => scopeList(rawPurchaseOrders), [rawPurchaseOrders, scopeList]);
  const shipments = useMemo(() => scopeList(rawShipments), [rawShipments, scopeList]);
  const invoices = useMemo(() => scopeList(rawInvoices), [rawInvoices, scopeList]);
  const customsDeclarations = useMemo(
    () => scopeList(rawCustomsDeclarations),
    [rawCustomsDeclarations, scopeList],
  );
  const seqCompanyKey = activeCompany?.id || defaultCompany?.id || 'default';
  const documentSequences = useMemo(
    () => rawDocumentSequences.filter((s) => s.companyId === seqCompanyKey),
    [rawDocumentSequences, seqCompanyKey],
  );

  const companyRecordCounts = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = {};
    const defaultId = defaultCompany?.id;
    const allLists: { companyId?: string }[][] = [
      rawCustomers,
      rawVendors,
      rawMaterialPrices,
      rawBoms,
      rawWorkCenters,
      rawShifts,
      rawInventory,
      rawFinanceTerms,
      rawSalesOrders,
      rawWorkOrders,
      rawPurchaseOrders,
      rawShipments,
      rawInvoices,
    ];
    for (const list of allLists) {
      for (const rec of list) {
        const key = rec.companyId || defaultId;
        if (!key) continue;
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return counts;
  }, [
    defaultCompany,
    rawCustomers,
    rawVendors,
    rawMaterialPrices,
    rawBoms,
    rawWorkCenters,
    rawShifts,
    rawInventory,
    rawFinanceTerms,
    rawSalesOrders,
    rawWorkOrders,
    rawPurchaseOrders,
    rawShipments,
    rawInvoices,
  ]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (tone: ToastNotice['tone'], message: string) => {
      const id = makeId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  const isRealAdmin = useMemo(() => {
    if (!user) return false;
    if (user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified) return true;
    return profile?.role === 'admin';
  }, [user, profile]);

  const effectiveRole: UserRole = useMemo(() => {
    if (isRealAdmin && previewRole) return previewRole;
    if (isRealAdmin) return 'admin';
    return profile?.role ?? 'viewer';
  }, [isRealAdmin, previewRole, profile]);

  const canManage = useCallback(
    (ownerRole: UserRole) => {
      return effectiveRole === 'admin' || effectiveRole === ownerRole;
    },
    [effectiveRole],
  );

  const canManageMaster = useCallback(
    (key: MasterPermissionKey) => {
      if (isRealAdmin && previewRole) {
        return ROLE_DEFAULT_MASTER_PERMISSIONS[previewRole][key];
      }
      if (isRealAdmin) return true;
      if (!profile || !profile.isActive) return false;
      if (profile.masterPermissions) {
        return Boolean(profile.masterPermissions[key]);
      }
      return Boolean(ROLE_DEFAULT_MASTER_PERMISSIONS[profile.role][key]);
    },
    [isRealAdmin, previewRole, profile],
  );

  const hasAnyRealMasterAccess = useMemo(() => {
    if (isRealAdmin) return true;
    if (!profile || !profile.isActive) return false;
    if (profile.masterPermissions) {
      return MASTER_PERMISSION_KEYS.some((k) => Boolean(profile.masterPermissions?.[k]));
    }
    return MASTER_PERMISSION_KEYS.some((k) => ROLE_DEFAULT_MASTER_PERMISSIONS[profile.role][k]);
  }, [isRealAdmin, profile]);

  const hasAnyMasterAccess = useMemo(() => {
    if (isRealAdmin && previewRole) {
      return MASTER_PERMISSION_KEYS.some((k) => ROLE_DEFAULT_MASTER_PERMISSIONS[previewRole][k]);
    }
    return hasAnyRealMasterAccess;
  }, [isRealAdmin, previewRole, hasAnyRealMasterAccess]);

  const writeAuditLog = useCallback(
    async (
      entityType: AuditEntityType,
      recordId: string,
      recordLabel: string,
      action: AuditAction,
      summary: string,
      beforeRaw: Record<string, unknown> | null,
      afterRaw: Record<string, unknown> | null,
    ) => {
      if (!user || !profile) return;
      const beforeData = sanitizeAuditSnapshot(beforeRaw);
      const afterData = sanitizeAuditSnapshot(afterRaw);
      const changedFields =
        action === 'CREATE'
          ? Object.keys(afterData).slice(0, 20)
          : action === 'DELETE'
            ? Object.keys(beforeData).slice(0, 20)
            : computeDiffFields(beforeData, afterData);

      const logId = makeId('aud');
      try {
        await setDoc(doc(db, 'auditLogs', logId), {
          entityType,
          recordId: recordId.slice(0, 128),
          recordLabel: recordLabel.slice(0, 180) || recordId,
          action,
          actorUid: user.uid,
          actorName: (profile.displayName || user.email || 'User').slice(0, 120),
          actorRole: (isRealAdmin ? 'admin' : profile.role).slice(0, 40),
          summary: summary.slice(0, 300),
          changedFields,
          beforeData,
          afterData,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `auditLogs/${logId}`);
      }
    },
    [user, profile, isRealAdmin],
  );

  const getLocalRecord = useCallback(
    (collectionName: string, id: string): Record<string, unknown> | null => {
      const lookup = (list: { id: string }[]) =>
        (list.find((item) => item.id === id) as unknown as Record<string, unknown>) || null;
      switch (collectionName) {
        case 'customers':
          return lookup(rawCustomers);
        case 'vendors':
          return lookup(rawVendors);
        case 'materialPrices':
          return lookup(rawMaterialPrices);
        case 'boms':
          return lookup(rawBoms);
        case 'workCenters':
          return lookup(rawWorkCenters);
        case 'shifts':
          return lookup(rawShifts);
        case 'inventory':
          return lookup(rawInventory);
        case 'financeTerms':
          return lookup(rawFinanceTerms);
        case 'companies':
          return lookup(companies);
        case 'customsDeclarations':
          return lookup(rawCustomsDeclarations);
        case 'users':
          return lookup(usersList);
        default:
          return null;
      }
    },
    [rawCustomers, rawVendors, rawMaterialPrices, rawBoms, rawWorkCenters, rawShifts, rawInventory, rawFinanceTerms, companies, rawCustomsDeclarations, usersList],
  );

  const fetchCollection = useCallback(async <T,>(colName: string): Promise<T[]> => {
    try {
      const q = query(collection(db, colName), limit(100));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colName);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    try {
      const [
        custData,
        vendData,
        mpData,
        bomData,
        wcData,
        shiftData,
        invData,
        termData,
        soData,
        woData,
        poData,
        shipData,
        invoiceData,
        customsData,
        companyData,
        seqData,
        metaSnap,
      ] = await Promise.all([
        fetchCollection<Customer>('customers'),
        fetchCollection<Vendor>('vendors'),
        fetchCollection<MaterialPriceQuote>('materialPrices'),
        fetchCollection<BOMItem>('boms'),
        fetchCollection<WorkCenter>('workCenters'),
        fetchCollection<Shift>('shifts'),
        fetchCollection<InventoryItem>('inventory'),
        fetchCollection<FinanceTerm>('financeTerms'),
        fetchCollection<SalesOrder>('salesOrders'),
        fetchCollection<WorkOrder>('workOrders'),
        fetchCollection<PurchaseOrder>('purchaseOrders'),
        fetchCollection<Shipment>('shipments'),
        fetchCollection<Invoice>('invoices'),
        fetchCollection<CustomsDeclaration>('customsDeclarations'),
        fetchCollection<Company>('companies'),
        fetchCollection<DocumentSequence>('documentSequences'),
        getDoc(doc(db, 'meta', 'seedStatus')),
      ]);

      setRawCustomers(custData);
      setRawVendors(vendData);
      setRawMaterialPrices(mpData);
      setRawBoms(bomData);
      setRawWorkCenters(wcData);
      setRawShifts(shiftData);
      setRawInventory(invData);
      setRawFinanceTerms(termData);
      setRawSalesOrders(soData);
      setRawWorkOrders(woData);
      setRawPurchaseOrders(poData);
      setRawShipments(shipData);
      setRawInvoices(invoiceData);
      setRawCustomsDeclarations(customsData);
      setRawDocumentSequences(seqData);
      setCompanies(
        [...companyData].sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return a.code.localeCompare(b.code);
        }),
      );
      setIsSeeded(metaSnap.exists() && Boolean(metaSnap.data()?.seeded));

      if (hasAnyRealMasterAccess) {
        try {
          const audQuery = query(
            collection(db, 'auditLogs'),
            orderBy('createdAt', 'desc'),
            limit(100),
          );
          const audSnap = await getDocs(audQuery);
          setAuditLogs(
            audSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogEntry),
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'auditLogs');
        }
      } else {
        setAuditLogs([]);
      }

      if (isRealAdmin) {
        const [usersData, invitesData] = await Promise.all([
          fetchCollection<UserProfile>('users'),
          fetchCollection<UserInvite>('userInvites'),
        ]);
        setUsersList(usersData);
        setUserInvites(
          [...invitesData].sort((a, b) => {
            if (a.status !== b.status) return a.status === 'Pending Sign-In' ? -1 : 1;
            return a.displayName.localeCompare(b.displayName);
          }),
        );
      } else {
        setUsersList([]);
        setUserInvites([]);
      }
    } catch (error) {
      notify('error', formatUserFriendlyError(error));
    } finally {
      setLoadingData(false);
    }
  }, [user, isRealAdmin, hasAnyRealMasterAccess, fetchCollection, notify]);

  const ensureUserProfile = useCallback(async (firebaseUser: User): Promise<UserProfile | null> => {
    const ref = doc(db, 'users', firebaseUser.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as UserProfile;
      }
      const isBootstrap =
        firebaseUser.email === BOOTSTRAP_ADMIN_EMAIL && firebaseUser.emailVerified;

      // Prevent unprovisioned unverified email/password self-signups from entering the ERP
      if (!isBootstrap && !firebaseUser.emailVerified) {
        await signOut(auth);
        throw new Error(
          'This account has not been provisioned by an administrator yet. Ask an Admin to create your local user in Access Control.',
        );
      }

      // Attempt to claim an Admin pre-authorized invite matching this verified email
      let claimedInvite: { id: string; data: UserInvite } | null = null;
      if (!isBootstrap && firebaseUser.email && firebaseUser.emailVerified) {
        const normalizedEmail = firebaseUser.email.trim().toLowerCase();
        const inviteId = emailToInviteId(normalizedEmail);
        try {
          const inviteSnap = await getDoc(doc(db, 'userInvites', inviteId));
          if (inviteSnap.exists()) {
            const inviteData = inviteSnap.data() as UserInvite;
            if (
              inviteData.status === 'Pending Sign-In' &&
              inviteData.email?.toLowerCase() === normalizedEmail
            ) {
              claimedInvite = { id: inviteSnap.id, data: inviteData };
            }
          }
        } catch {
          // Safely fall back to standard viewer profile creation if invite lookup is unavailable
          claimedInvite = null;
        }
      }

      const fallbackName = (
        firebaseUser.displayName ||
        firebaseUser.email?.split('@')[0] ||
        'ERP User'
      ).slice(0, 120);

      const newProfile = claimedInvite
        ? {
            uid: firebaseUser.uid,
            displayName: (claimedInvite.data.displayName || fallbackName).slice(0, 120),
            email: (firebaseUser.email || '').trim().toLowerCase().slice(0, 180),
            role: claimedInvite.data.role,
            department: claimedInvite.data.department,
            isDepartmentHead: deriveIsDepartmentHead(
              claimedInvite.data.role,
              claimedInvite.data.isDepartmentHead,
            ),
            isActive: Boolean(claimedInvite.data.isActive),
            authProvider: 'google' as const,
            masterPermissions: claimedInvite.data.masterPermissions,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
        : {
            uid: firebaseUser.uid,
            displayName: fallbackName,
            email: (firebaseUser.email || '').slice(0, 180),
            role: isBootstrap ? 'admin' : 'viewer',
            department: isBootstrap ? 'Executive' : 'General',
            isDepartmentHead: isBootstrap,
            isActive: true,
            authProvider: 'google' as const,
            masterPermissions: isBootstrap
              ? { ...ALL_MASTER_PERMISSIONS }
              : { ...EMPTY_MASTER_PERMISSIONS },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

      await setDoc(ref, newProfile);

      if (claimedInvite) {
        try {
          await updateDoc(doc(db, 'userInvites', claimedInvite.id), {
            status: 'Accepted',
            acceptedUid: firebaseUser.uid,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Profile is already provisioned; leave invite update silent if network blips
        }
      }

      const saved = await getDoc(ref);
      return saved.exists() ? ({ id: saved.id, ...saved.data() } as UserProfile) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setPreviewRole(null);
      if (firebaseUser) {
        try {
          const userProf = await ensureUserProfile(firebaseUser);
          setProfile(userProf);
        } catch (error) {
          notify('error', formatUserFriendlyError(error));
          setProfile(null);
        }
      } else {
        setProfile(null);
        setRawCustomers([]);
        setRawVendors([]);
        setRawMaterialPrices([]);
        setRawBoms([]);
        setRawWorkCenters([]);
        setRawShifts([]);
        setRawInventory([]);
        setRawFinanceTerms([]);
        setRawSalesOrders([]);
        setRawWorkOrders([]);
        setRawPurchaseOrders([]);
        setRawShipments([]);
        setRawInvoices([]);
        setRawCustomsDeclarations([]);
        setRawDocumentSequences([]);
        setCompanies([]);
        setUsersList([]);
        setUserInvites([]);
        setAuditLogs([]);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [ensureUserProfile, notify]);

  useEffect(() => {
    if (authReady && user && profile) {
      void refreshAll();
    }
  }, [authReady, user, profile, refreshAll]);

  const signInGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      notify('error', formatUserFriendlyError(error));
    }
  }, [notify]);

  const mapAuthErrorMessage = (error: unknown): string => {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    switch (code) {
      case 'auth/operation-not-allowed':
        return 'Email/Password sign-in is not enabled yet. Enable it in Firebase Console → Authentication → Sign-in method.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Invalid email/username or password. Please check with your administrator.';
      case 'auth/user-disabled':
        return 'This account has been disabled by an administrator.';
      case 'auth/email-already-in-use':
        return 'An account with this email or username already exists.';
      case 'auth/weak-password':
        return 'Password must be at least 6 characters long.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address or alphanumeric username.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      default:
        return formatUserFriendlyError(error);
    }
  };

  const signInLocal = useCallback(
    async (identifier: string, password: string) => {
      const loginEmail = resolveLoginEmail(identifier);
      if (!loginEmail || !password) {
        throw new Error('Please enter your email or username and password.');
      }
      try {
        await signInWithEmailAndPassword(auth, loginEmail, password);
      } catch (error) {
        throw new Error(mapAuthErrorMessage(error));
      }
    },
    [],
  );

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
      setPreviewRole(null);
    } catch (error) {
      notify('error', formatUserFriendlyError(error));
    }
  }, [notify]);

  const runSampleSeed = useCallback(async () => {
    if (!user) return;
    setSeeding(true);
    try {
      await seedSampleErpData(db, user.uid);
      notify('success', 'Sample manufacturing records loaded across all departments.');
      await refreshAll();
    } catch (error) {
      notify('error', formatUserFriendlyError(error));
    } finally {
      setSeeding(false);
    }
  }, [user, notify, refreshAll]);

  const createRecord = useCallback(
    async <T extends Record<string, unknown>>(
      collectionName: string,
      id: string,
      data: T,
    ) => {
      if (!user) throw new Error('You must be signed in.');
      const path = `${collectionName}/${id}`;
      try {
        const companyStamp =
          activeCompanyId &&
          COMPANY_SCOPED_COLLECTIONS.has(collectionName) &&
          !('companyId' in data)
            ? { companyId: activeCompanyId }
            : {};
        await setDoc(doc(db, collectionName, id), {
          ...data,
          ...companyStamp,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (AUDITED_COLLECTIONS.has(collectionName)) {
          const label = getRecordLabel(collectionName, data, id);
          await writeAuditLog(
            collectionName as AuditEntityType,
            id,
            label,
            'CREATE',
            `Created ${label}`,
            null,
            data,
          );
        }
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeCompanyId, writeAuditLog, refreshAll],
  );

  const updateRecord = useCallback(
    async (
      collectionName: string,
      id: string,
      data: Record<string, unknown>,
    ) => {
      const path = `${collectionName}/${id}`;
      const before = AUDITED_COLLECTIONS.has(collectionName)
        ? getLocalRecord(collectionName, id)
        : null;
      try {
        await updateDoc(doc(db, collectionName, id), {
          ...data,
          updatedAt: serverTimestamp(),
        });
        if (AUDITED_COLLECTIONS.has(collectionName)) {
          const afterMerged = { ...(before || {}), ...data };
          const label = getRecordLabel(collectionName, afterMerged, id);
          const changed = computeDiffFields(
            sanitizeAuditSnapshot(before),
            sanitizeAuditSnapshot(afterMerged),
          );
          await writeAuditLog(
            collectionName as AuditEntityType,
            id,
            label,
            'UPDATE',
            changed.length > 0
              ? `Updated ${changed.join(', ')} on ${label}`
              : `Updated ${label}`,
            before,
            afterMerged,
          );
        }
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [getLocalRecord, writeAuditLog, refreshAll],
  );

  const deleteRecord = useCallback(
    async (collectionName: string, id: string) => {
      const path = `${collectionName}/${id}`;
      const before = AUDITED_COLLECTIONS.has(collectionName)
        ? getLocalRecord(collectionName, id)
        : null;
      try {
        await deleteDoc(doc(db, collectionName, id));
        if (AUDITED_COLLECTIONS.has(collectionName)) {
          const label = getRecordLabel(collectionName, before || {}, id);
          await writeAuditLog(
            collectionName as AuditEntityType,
            id,
            label,
            'DELETE',
            `Deleted ${label}`,
            before,
            null,
          );
        }
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [getLocalRecord, writeAuditLog, refreshAll],
  );

  const approvePartyRecord = useCallback(
    async (
      collectionName: 'customers' | 'vendors',
      id: string,
      decision: Exclude<ApprovalStatus, 'Pending Approval'>,
    ) => {
      const path = `${collectionName}/${id}`;
      const before = getLocalRecord(collectionName, id);
      const approverName = (profile?.displayName || user?.email || 'Admin').slice(0, 120);
      const patch = {
        approvalStatus: decision,
        approvedBy: decision === 'Approved' ? approverName : '',
      };
      try {
        await updateDoc(doc(db, collectionName, id), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        const afterMerged = { ...(before || {}), ...patch };
        const label = getRecordLabel(collectionName, afterMerged, id);
        await writeAuditLog(
          collectionName,
          id,
          label,
          decision === 'Approved' ? 'APPROVE' : 'REJECT',
          `${decision} ${label}`,
          before,
          afterMerged,
        );
        notify('success', `${label} marked ${decision}.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [getLocalRecord, profile, user, writeAuditLog, notify, refreshAll],
  );

  const updateUserAccess = useCallback(
    async (
      targetUid: string,
      input: {
        department: Department;
        isDepartmentHead: boolean;
        isActive: boolean;
        masterPermissions?: MasterPermissions;
      },
    ) => {
      const path = `users/${targetUid}`;
      const before = getLocalRecord('users', targetUid);
      const nextIsHead =
        input.department === 'Executive'
          ? true
          : input.department === 'General'
            ? false
            : Boolean(input.isDepartmentHead);
      const nextRole = resolveRoleFromDepartment(input.department, nextIsHead);
      const patch: Record<string, unknown> = {
        role: nextRole,
        department: input.department,
        isDepartmentHead: nextIsHead,
        isActive: Boolean(input.isActive),
      };
      if (input.masterPermissions) {
        patch.masterPermissions =
          nextRole === 'admin'
            ? { ...ALL_MASTER_PERMISSIONS }
            : {
                customers: Boolean(input.masterPermissions.customers),
                vendors: Boolean(input.masterPermissions.vendors),
                boms: Boolean(input.masterPermissions.boms),
                workCenters: Boolean(input.masterPermissions.workCenters),
                shifts: Boolean(input.masterPermissions.shifts),
                inventory: Boolean(input.masterPermissions.inventory),
                financeTerms: Boolean(input.masterPermissions.financeTerms),
              };
      }
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        const afterMerged = { ...(before || {}), ...patch };
        const label = getRecordLabel('users', afterMerged, targetUid);
        await writeAuditLog(
          'users',
          targetUid,
          label,
          'PERMISSION_CHANGE',
          `Updated access: ${input.department} (${nextIsHead ? 'Dept. Head' : 'Staff'}, ${input.isActive ? 'Active' : 'Inactive'}) for ${label}`,
          before,
          afterMerged,
        );
        notify('success', `Updated access for ${String(afterMerged.displayName || label)}.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [getLocalRecord, writeAuditLog, notify, refreshAll],
  );

  const updateUserRole = useCallback(
    async (targetUid: string, role: UserRole, isActive: boolean) => {
      const path = `users/${targetUid}`;
      const before = getLocalRecord('users', targetUid);
      const nextPerms = ROLE_DEFAULT_MASTER_PERMISSIONS[role];
      const patch = {
        role,
        department: ROLE_DEPARTMENT[role],
        isDepartmentHead: role !== 'viewer',
        isActive,
        masterPermissions: nextPerms,
      };
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        const afterMerged = { ...(before || {}), ...patch };
        const label = getRecordLabel('users', afterMerged, targetUid);
        await writeAuditLog(
          'users',
          targetUid,
          label,
          'PERMISSION_CHANGE',
          `Changed role to ${role} for ${label}`,
          before,
          afterMerged,
        );
        notify('success', 'User role and default static data permissions updated.');
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [getLocalRecord, writeAuditLog, notify, refreshAll],
  );

  const updateUserMasterPermission = useCallback(
    async (targetUid: string, key: MasterPermissionKey, enabled: boolean) => {
      const path = `users/${targetUid}`;
      const targetUser = usersList.find((u) => u.uid === targetUid || u.id === targetUid);
      if (!targetUser) return;
      const basePerms: MasterPermissions = targetUser.masterPermissions
        ? { ...targetUser.masterPermissions }
        : { ...ROLE_DEFAULT_MASTER_PERMISSIONS[targetUser.role] };
      const nextPerms: MasterPermissions = { ...basePerms, [key]: enabled };
      const before = { masterPermissions: basePerms, displayName: targetUser.displayName, email: targetUser.email };
      const after = { masterPermissions: nextPerms, displayName: targetUser.displayName, email: targetUser.email };
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          masterPermissions: nextPerms,
          updatedAt: serverTimestamp(),
        });
        const label = getRecordLabel('users', after, targetUid);
        await writeAuditLog(
          'users',
          targetUid,
          label,
          'PERMISSION_CHANGE',
          `${enabled ? 'Granted' : 'Revoked'} ${key} edit access for ${targetUser.displayName}`,
          before,
          after,
        );
        notify('success', `${enabled ? 'Granted' : 'Revoked'} ${key} edit access.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [usersList, writeAuditLog, notify, refreshAll],
  );

  const updateUserMasterPermissionsBatch = useCallback(
    async (targetUid: string, nextPerms: MasterPermissions, summaryText: string) => {
      const path = `users/${targetUid}`;
      const targetUser = usersList.find((u) => u.uid === targetUid || u.id === targetUid);
      if (!targetUser) return;
      const basePerms: MasterPermissions = targetUser.masterPermissions
        ? { ...targetUser.masterPermissions }
        : { ...ROLE_DEFAULT_MASTER_PERMISSIONS[targetUser.role] };
      const normalized: MasterPermissions = {
        customers: Boolean(nextPerms.customers),
        vendors: Boolean(nextPerms.vendors),
        boms: Boolean(nextPerms.boms),
        workCenters: Boolean(nextPerms.workCenters),
        shifts: Boolean(nextPerms.shifts),
        inventory: Boolean(nextPerms.inventory),
        financeTerms: Boolean(nextPerms.financeTerms),
      };
      const before = { masterPermissions: basePerms, displayName: targetUser.displayName, email: targetUser.email };
      const after = { masterPermissions: normalized, displayName: targetUser.displayName, email: targetUser.email };
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          masterPermissions: normalized,
          updatedAt: serverTimestamp(),
        });
        const label = getRecordLabel('users', after, targetUid);
        await writeAuditLog(
          'users',
          targetUid,
          label,
          'PERMISSION_CHANGE',
          summaryText,
          before,
          after,
        );
        notify('success', summaryText);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [usersList, writeAuditLog, notify, refreshAll],
  );

  const createUserInvite = useCallback(
    async (input: {
      email: string;
      displayName: string;
      department: Department;
      isDepartmentHead: boolean;
      isActive: boolean;
      masterPermissions: MasterPermissions;
    }) => {
      if (!user) throw new Error('You must be signed in.');
      const normalizedEmail = input.email.trim().toLowerCase();
      const inviteId = emailToInviteId(normalizedEmail);
      const path = `userInvites/${inviteId}`;
      const isHead =
        input.department === 'Executive'
          ? true
          : input.department === 'General'
            ? false
            : Boolean(input.isDepartmentHead);
      const resolvedRole = resolveRoleFromDepartment(input.department, isHead);
      const perms: MasterPermissions =
        resolvedRole === 'admin'
          ? { ...ALL_MASTER_PERMISSIONS }
          : {
              customers: Boolean(input.masterPermissions.customers),
              vendors: Boolean(input.masterPermissions.vendors),
              boms: Boolean(input.masterPermissions.boms),
              workCenters: Boolean(input.masterPermissions.workCenters),
              shifts: Boolean(input.masterPermissions.shifts),
              inventory: Boolean(input.masterPermissions.inventory),
              financeTerms: Boolean(input.masterPermissions.financeTerms),
            };
      const payload = {
        email: normalizedEmail.slice(0, 180),
        displayName: input.displayName.trim().slice(0, 120),
        role: resolvedRole,
        department: input.department,
        isDepartmentHead: isHead,
        masterPermissions: perms,
        isActive: Boolean(input.isActive),
        status: 'Pending Sign-In' as const,
        invitedBy: (profile?.displayName || user.email || 'Admin').slice(0, 120),
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'userInvites', inviteId), payload);
        const label = `${payload.displayName} (${payload.email})`;
        await writeAuditLog(
          'users',
          inviteId,
          label,
          'CREATE',
          `Pre-authorized user ${label} in ${input.department} (${isHead ? 'Dept. Head' : 'Staff'})`,
          null,
          {
            displayName: payload.displayName,
            email: payload.email,
            role: payload.role,
            department: payload.department,
            isDepartmentHead: isHead,
            isActive: payload.isActive,
            status: payload.status,
            masterPermissions: perms,
          },
        );
        notify('success', `Pre-authorized ${payload.email}. They can now sign in with Google.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, profile, writeAuditLog, notify, refreshAll],
  );

  const updateUserInvite = useCallback(
    async (
      inviteId: string,
      patch: {
        displayName: string;
        department: Department;
        isDepartmentHead: boolean;
        masterPermissions: MasterPermissions;
        isActive: boolean;
        status: 'Pending Sign-In' | 'Accepted';
      },
    ) => {
      const target = userInvites.find((inv) => inv.id === inviteId);
      if (!target) return;
      const path = `userInvites/${inviteId}`;
      const isHead =
        patch.department === 'Executive'
          ? true
          : patch.department === 'General'
            ? false
            : Boolean(patch.isDepartmentHead);
      const resolvedRole = resolveRoleFromDepartment(patch.department, isHead);
      const perms: MasterPermissions =
        resolvedRole === 'admin'
          ? { ...ALL_MASTER_PERMISSIONS }
          : {
              customers: Boolean(patch.masterPermissions.customers),
              vendors: Boolean(patch.masterPermissions.vendors),
              boms: Boolean(patch.masterPermissions.boms),
              workCenters: Boolean(patch.masterPermissions.workCenters),
              shifts: Boolean(patch.masterPermissions.shifts),
              inventory: Boolean(patch.masterPermissions.inventory),
              financeTerms: Boolean(patch.masterPermissions.financeTerms),
            };
      const updates = {
        displayName: patch.displayName.trim().slice(0, 120),
        role: resolvedRole,
        department: patch.department,
        isDepartmentHead: isHead,
        masterPermissions: perms,
        isActive: Boolean(patch.isActive),
        status: patch.status,
      };
      try {
        await updateDoc(doc(db, 'userInvites', inviteId), {
          ...updates,
          updatedAt: serverTimestamp(),
        });
        const label = `${updates.displayName} (${target.email})`;
        await writeAuditLog(
          'users',
          inviteId,
          label,
          'PERMISSION_CHANGE',
          `Updated invitation for ${label}: ${patch.department} (${isHead ? 'Dept. Head' : 'Staff'})`,
          {
            displayName: target.displayName,
            role: target.role,
            department: target.department,
            isDepartmentHead: deriveIsDepartmentHead(target.role, target.isDepartmentHead),
            isActive: target.isActive,
            status: target.status,
            masterPermissions: target.masterPermissions,
          },
          { ...updates },
        );
        notify('success', `Updated invitation for ${target.email}.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [userInvites, writeAuditLog, notify, refreshAll],
  );

  const deleteUserInvite = useCallback(
    async (inviteId: string) => {
      const target = userInvites.find((inv) => inv.id === inviteId);
      const path = `userInvites/${inviteId}`;
      try {
        await deleteDoc(doc(db, 'userInvites', inviteId));
        if (target) {
          const label = `${target.displayName} (${target.email})`;
          await writeAuditLog(
            'users',
            inviteId,
            label,
            'DELETE',
            `Revoked invitation for ${label}`,
            {
              displayName: target.displayName,
              email: target.email,
              role: target.role,
              status: target.status,
            },
            null,
          );
        }
        notify('success', 'User invitation removed.');
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [userInvites, writeAuditLog, notify, refreshAll],
  );

  const createLocalUser = useCallback(
    async (input: {
      displayName: string;
      username?: string;
      email: string;
      password: string;
      department: Exclude<Department, 'Executive'>;
      isDepartmentHead: boolean;
      isActive: boolean;
      masterPermissions: MasterPermissions;
    }) => {
      if (!user) throw new Error('You must be signed in.');
      const normalizedEmail = input.email.trim().toLowerCase();
      if (!normalizedEmail || !normalizedEmail.includes('@')) {
        throw new Error('Please enter a valid email address or username.');
      }
      if (!input.password || input.password.length < 6) {
        throw new Error('Password must be at least 6 characters long.');
      }

      const isHead =
        input.department === 'General' ? false : Boolean(input.isDepartmentHead);
      const resolvedRole = resolveRoleFromDepartment(input.department, isHead);

      const secondaryAuth = getSecondaryAuth();
      let createdUid = '';
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          normalizedEmail,
          input.password,
        );
        createdUid = cred.user.uid;
        const cleanName = input.displayName.trim().slice(0, 120);
        await updateProfile(cred.user, { displayName: cleanName });

        const perms: MasterPermissions = {
          customers: Boolean(input.masterPermissions.customers),
          vendors: Boolean(input.masterPermissions.vendors),
          boms: Boolean(input.masterPermissions.boms),
          workCenters: Boolean(input.masterPermissions.workCenters),
          shifts: Boolean(input.masterPermissions.shifts),
          inventory: Boolean(input.masterPermissions.inventory),
          financeTerms: Boolean(input.masterPermissions.financeTerms),
        };

        const profilePayload: Record<string, unknown> = {
          uid: createdUid,
          displayName: cleanName,
          email: normalizedEmail.slice(0, 180),
          role: resolvedRole,
          department: input.department,
          isDepartmentHead: isHead,
          isActive: Boolean(input.isActive),
          authProvider: 'password',
          masterPermissions: perms,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (input.username && input.username.trim()) {
          profilePayload.username = input.username.trim().toLowerCase().slice(0, 64);
        }

        await setDoc(doc(db, 'users', createdUid), profilePayload);
        const label = input.username?.trim()
          ? `${cleanName} (@${input.username.trim().toLowerCase()})`
          : `${cleanName} (${normalizedEmail})`;
        await writeAuditLog(
          'users',
          createdUid,
          label,
          'CREATE',
          `Created local account ${label} in ${input.department} (${isHead ? 'Dept. Head' : 'Staff'})`,
          null,
          {
            displayName: cleanName,
            email: normalizedEmail,
            ...(input.username?.trim() ? { username: input.username.trim().toLowerCase() } : {}),
            role: resolvedRole,
            department: input.department,
            isDepartmentHead: isHead,
            isActive: Boolean(input.isActive),
            authProvider: 'password',
            masterPermissions: perms,
          },
        );
        notify('success', `Local user account created for ${cleanName}.`);
        await refreshAll();
      } catch (error) {
        const message = mapAuthErrorMessage(error);
        throw new Error(message);
      } finally {
        try {
          await signOut(secondaryAuth);
        } catch {
          // Ignore cleanup sign-out errors on secondary instance
        }
      }
    },
    [user, writeAuditLog, notify, refreshAll],
  );

  const sendUserPasswordReset = useCallback(
    async (email: string) => {
      if (isLocalUsernameEmail(email)) {
        notify(
          'info',
          'Username-only accounts do not have an email inbox. Reset passwords directly in Firebase Console → Authentication → Users.',
        );
        return;
      }
      try {
        await sendPasswordResetEmail(auth, email.trim().toLowerCase());
        notify('success', `Password reset email sent to ${email}.`);
      } catch (error) {
        notify('error', mapAuthErrorMessage(error));
      }
    },
    [notify],
  );

  const toggleCompanyStatus = useCallback(
    async (companyId: string, nextStatus: CompanyStatus) => {
      const target = companies.find((c) => c.id === companyId);
      if (!target) return;
      const path = `companies/${companyId}`;
      try {
        await updateDoc(doc(db, 'companies', companyId), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'companies',
          companyId,
          `${target.code} ${target.name}`,
          'UPDATE',
          `${nextStatus === 'Enabled' ? 'Enabled' : 'Disabled'} company ${target.name}`,
          { status: target.status },
          { status: nextStatus },
        );
        if (nextStatus === 'Disabled' && activeCompanyId === companyId) {
          const nextEnabled = companies.find(
            (c) => c.id !== companyId && c.status === 'Enabled',
          );
          if (nextEnabled) {
            setActiveCompanyId(nextEnabled.id);
          }
        }
        notify(
          'success',
          `${target.name} is now ${nextStatus.toLowerCase()}.`,
        );
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [companies, activeCompanyId, setActiveCompanyId, writeAuditLog, notify, refreshAll],
  );

  const toggleCompanyModule = useCallback(
    async (companyId: string, key: CompanyModuleKey, enabled: boolean) => {
      const target = companies.find((c) => c.id === companyId);
      if (!target) return;
      const nextModules: CompanyEnabledModules = {
        ...target.enabledModules,
        [key]: enabled,
      };
      const path = `companies/${companyId}`;
      try {
        await updateDoc(doc(db, 'companies', companyId), {
          enabledModules: nextModules,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'companies',
          companyId,
          `${target.code} ${target.name}`,
          'UPDATE',
          `${enabled ? 'Enabled' : 'Disabled'} ${key} module for ${target.name}`,
          { enabledModules: target.enabledModules },
          { enabledModules: nextModules },
        );
        notify(
          'success',
          `${enabled ? 'Enabled' : 'Disabled'} ${key} for ${target.code}.`,
        );
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [companies, writeAuditLog, notify, refreshAll],
  );

  const setDefaultCompany = useCallback(
    async (companyId: string) => {
      const target = companies.find((c) => c.id === companyId);
      if (!target || target.isDefault) return;
      try {
        for (const c of companies) {
          if (c.isDefault && c.id !== companyId) {
            await updateDoc(doc(db, 'companies', c.id), {
              isDefault: false,
              updatedAt: serverTimestamp(),
            });
          }
        }
        await updateDoc(doc(db, 'companies', companyId), {
          isDefault: true,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'companies',
          companyId,
          `${target.code} ${target.name}`,
          'UPDATE',
          `Set ${target.name} as default company`,
          { isDefault: false },
          { isDefault: true },
        );
        notify('success', `${target.name} is now the default company.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `companies/${companyId}`);
      }
    },
    [companies, writeAuditLog, notify, refreshAll],
  );

  const getExistingNumbersForDocType = useCallback(
    (docType: DocumentSequenceType): string[] => {
      switch (docType) {
        case 'salesOrder':
          return salesOrders.map((r) => r.orderNumber);
        case 'workOrder':
          return workOrders.map((r) => r.woNumber);
        case 'purchaseOrder':
          return purchaseOrders.map((r) => r.poNumber);
        case 'shipment':
          return shipments.map((r) => r.doNumber);
        case 'invoice':
          return invoices.map((r) => r.invoiceNumber);
        case 'customer':
          return customers.map((r) => r.code);
        case 'vendor':
          return vendors.map((r) => r.code);
        case 'workCenter':
          return workCenters.map((r) => r.code);
        case 'shift':
          return shifts.map((r) => r.code);
        case 'inventory':
          return inventory.map((r) => r.sku);
      }
    },
    [salesOrders, workOrders, purchaseOrders, shipments, invoices, customers, vendors, workCenters, shifts, inventory],
  );

  const previewNextDocumentNumber = useCallback(
    (docType: DocumentSequenceType) => {
      const configured = documentSequences.find((s) => s.docType === docType);
      if (configured) {
        return {
          number: formatDocumentNumber(configured),
          isAuto: configured.enabled,
          isConfigured: true,
        };
      }
      return {
        number: computeFallbackNextNumber(
          docType,
          getExistingNumbersForDocType(docType),
          seqCompanyKey,
        ),
        isAuto: false,
        isConfigured: false,
      };
    },
    [documentSequences, getExistingNumbersForDocType, seqCompanyKey],
  );

  const consumeDocumentNumber = useCallback(
    async (docType: DocumentSequenceType, submittedNumber: string): Promise<string> => {
      const trimmed = submittedNumber.trim();
      const configured = documentSequences.find((s) => s.docType === docType);
      if (!configured || !configured.enabled) {
        return trimmed;
      }
      const expectedPreview = formatDocumentNumber(configured);
      // If user explicitly overrode the auto-generated number, keep their manual value without bumping the counter
      if (trimmed && trimmed !== expectedPreview) {
        return trimmed;
      }
      const seqId = getSequenceDocId(seqCompanyKey, docType);
      const seqRef = doc(db, 'documentSequences', seqId);
      try {
        const assigned = await runTransaction(db, async (tx) => {
          const snap = await tx.get(seqRef);
          if (!snap.exists()) {
            return trimmed || expectedPreview;
          }
          const data = { id: snap.id, ...snap.data() } as DocumentSequence;
          if (!data.enabled) {
            return trimmed || expectedPreview;
          }
          const { counter, periodKey } = resolveEffectiveCounter(data);
          const nextNum = counter + 1;
          const generated = formatDocumentNumber(data, counter);
          tx.update(seqRef, {
            nextNumber: nextNum,
            lastPeriod: periodKey,
            updatedAt: serverTimestamp(),
          });
          return generated;
        });
        return assigned;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `documentSequences/${seqId}`);
      }
    },
    [documentSequences, seqCompanyKey],
  );

  const saveDocumentSequence = useCallback(
    async (input: {
      docType: DocumentSequenceType;
      alphaPrefix: string;
      prefix: string;
      separator: DocumentSeparator;
      dateFormat: DocumentDateFormat;
      padding: number;
      nextNumber: number;
      suffix: string;
      resetPolicy: DocumentResetPolicy;
      enabled: boolean;
    }) => {
      if (!user) throw new Error('You must be signed in.');
      const seqId = getSequenceDocId(seqCompanyKey, input.docType);
      const ref = doc(db, 'documentSequences', seqId);
      const existing = documentSequences.find((s) => s.docType === input.docType);
      const def = DOCUMENT_SEQUENCE_MAP[input.docType];
      const cleanAlpha = sanitizeCodeToken(input.alphaPrefix, 12);
      const cleanPrefix = sanitizeCodeToken(input.prefix, 16);
      const cleanSuffix = sanitizeCodeToken(input.suffix, 12);
      const cleanPadding = Math.min(8, Math.max(1, Math.floor(Number(input.padding) || 1)));
      const cleanNext = Math.min(99999999, Math.max(1, Math.floor(Number(input.nextNumber) || 1)));
      const now = new Date();
      const yyyy = String(now.getFullYear());
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const lastPeriod =
        input.resetPolicy === 'yearly' ? yyyy : input.resetPolicy === 'monthly' ? `${yyyy}${mm}` : '';

      const nextData = {
        alphaPrefix: cleanAlpha,
        prefix: cleanPrefix,
        separator: input.separator,
        dateFormat: input.dateFormat,
        padding: cleanPadding,
        nextNumber: cleanNext,
        suffix: cleanSuffix,
        resetPolicy: input.resetPolicy,
        lastPeriod,
        enabled: input.enabled,
      };

      try {
        if (existing) {
          await updateDoc(ref, {
            ...nextData,
            updatedAt: serverTimestamp(),
          });
          await writeAuditLog(
            'documentSequences',
            seqId,
            def.label,
            'UPDATE',
            `Updated numbering rule for ${def.label} (next: ${formatDocumentNumber({ docType: input.docType, ...nextData })})`,
            existing as unknown as Record<string, unknown>,
            nextData,
          );
        } else {
          const payload = {
            companyId: seqCompanyKey,
            docType: input.docType,
            ...nextData,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(ref, payload);
          await writeAuditLog(
            'documentSequences',
            seqId,
            def.label,
            'CREATE',
            `Configured numbering rule for ${def.label} (next: ${formatDocumentNumber({ docType: input.docType, ...nextData })})`,
            null,
            nextData,
          );
        }
        notify('success', `Saved numbering rule for ${def.label}.`);
        await refreshAll();
      } catch (error) {
        handleFirestoreError(
          error,
          existing ? OperationType.UPDATE : OperationType.CREATE,
          `documentSequences/${seqId}`,
        );
      }
    },
    [user, seqCompanyKey, documentSequences, writeAuditLog, notify, refreshAll],
  );

  const initializeDefaultSequences = useCallback(async () => {
    if (!user) throw new Error('You must be signed in.');
    let createdCount = 0;
    try {
      for (const def of DOCUMENT_SEQUENCE_DEFS) {
        const exists = documentSequences.some((s) => s.docType === def.docType);
        if (exists) continue;
        const seqId = getSequenceDocId(seqCompanyKey, def.docType);
        const defaults = buildDefaultSequenceConfig(def.docType, seqCompanyKey);
        await setDoc(doc(db, 'documentSequences', seqId), {
          ...defaults,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdCount += 1;
      }
      if (createdCount > 0) {
        await writeAuditLog(
          'documentSequences',
          `init-${seqCompanyKey}`,
          `Document Numbering (${activeCompany?.code || 'Default'})`,
          'CREATE',
          `Initialized ${createdCount} default document numbering sequences`,
          null,
          { count: createdCount, companyId: seqCompanyKey },
        );
        notify('success', `Initialized ${createdCount} default auto-running number rules.`);
        await refreshAll();
      } else {
        notify('info', 'All document numbering rules are already initialized for this company.');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'documentSequences');
    }
  }, [user, seqCompanyKey, documentSequences, activeCompany?.code, writeAuditLog, notify, refreshAll]);

  const value: ErpContextValue = {
    authReady,
    user,
    profile,
    isRealAdmin,
    effectiveRole,
    previewRole,
    setPreviewRole,
    loadingData,
    isSeeded,
    seeding,
    customers,
    vendors,
    materialPrices,
    boms,
    workCenters,
    shifts,
    inventory,
    financeTerms,
    salesOrders,
    workOrders,
    purchaseOrders,
    shipments,
    invoices,
    customsDeclarations,
    companies,
    activeCompany,
    activeCompanyId,
    setActiveCompanyId,
    companyRecordCounts,
    documentSequences,
    isModuleEnabled,
    usersList,
    userInvites,
    auditLogs,
    toasts,
    dismissToast,
    notify,
    signInGoogle,
    signInLocal,
    signOutUser,
    refreshAll,
    runSampleSeed,
    canManage,
    canManageMaster,
    hasAnyMasterAccess,
    createRecord,
    updateRecord,
    deleteRecord,
    approvePartyRecord,
    updateUserRole,
    updateUserAccess,
    updateUserMasterPermission,
    updateUserMasterPermissionsBatch,
    createUserInvite,
    updateUserInvite,
    deleteUserInvite,
    createLocalUser,
    sendUserPasswordReset,
    toggleCompanyStatus,
    toggleCompanyModule,
    setDefaultCompany,
    saveDocumentSequence,
    initializeDefaultSequences,
    previewNextDocumentNumber,
    consumeDocumentNumber,
  };

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
}

export function useErp() {
  const ctx = useContext(ErpContext);
  if (!ctx) {
    throw new Error('useErp must be used inside ErpProvider');
  }
  return ctx;
}
