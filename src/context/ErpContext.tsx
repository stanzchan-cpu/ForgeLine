import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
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
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, BOOTSTRAP_ADMIN_EMAIL, db, googleProvider } from '../firebase/config';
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
  type UserProfile,
  type UserRole,
  type Vendor,
  type WorkCenter,
  type WorkOrder,
} from '../types/erp';
import { seedSampleErpData } from '../utils/seedData';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

const AUDITED_COLLECTIONS = new Set<string>([...MASTER_PERMISSION_KEYS, 'materialPrices', 'companies']);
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
  companies: Company[];
  activeCompany: Company | null;
  activeCompanyId: string | null;
  setActiveCompanyId: (companyId: string) => void;
  companyRecordCounts: Record<string, number>;
  isModuleEnabled: (key: CompanyModuleKey) => boolean;
  usersList: UserProfile[];
  auditLogs: AuditLogEntry[];
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  notify: (tone: ToastNotice['tone'], message: string) => void;
  signInGoogle: () => Promise<void>;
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
  updateUserMasterPermission: (
    targetUid: string,
    key: MasterPermissionKey,
    enabled: boolean,
  ) => Promise<void>;
  toggleCompanyStatus: (companyId: string, nextStatus: CompanyStatus) => Promise<void>;
  toggleCompanyModule: (
    companyId: string,
    key: CompanyModuleKey,
    enabled: boolean,
  ) => Promise<void>;
  setDefaultCompany: (companyId: string) => Promise<void>;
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
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyIdState, setActiveCompanyIdState] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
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
        case 'users':
          return lookup(usersList);
        default:
          return null;
      }
    },
    [rawCustomers, rawVendors, rawMaterialPrices, rawBoms, rawWorkCenters, rawShifts, rawInventory, rawFinanceTerms, companies, usersList],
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
        companyData,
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
        fetchCollection<Company>('companies'),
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
        const usersData = await fetchCollection<UserProfile>('users');
        setUsersList(usersData);
      } else {
        setUsersList([]);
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
      const newProfile = {
        uid: firebaseUser.uid,
        displayName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'ERP User').slice(0, 120),
        email: (firebaseUser.email || '').slice(0, 180),
        role: isBootstrap ? 'admin' : 'viewer',
        department: isBootstrap ? 'Executive' : 'General',
        isActive: true,
        masterPermissions: isBootstrap
          ? { ...ALL_MASTER_PERMISSIONS }
          : { ...EMPTY_MASTER_PERMISSIONS },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, newProfile);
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
        setCompanies([]);
        setUsersList([]);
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

  const updateUserRole = useCallback(
    async (targetUid: string, role: UserRole, isActive: boolean) => {
      const path = `users/${targetUid}`;
      const before = getLocalRecord('users', targetUid);
      const nextPerms = ROLE_DEFAULT_MASTER_PERMISSIONS[role];
      const patch = {
        role,
        department: ROLE_DEPARTMENT[role],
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
    companies,
    activeCompany,
    activeCompanyId,
    setActiveCompanyId,
    companyRecordCounts,
    isModuleEnabled,
    usersList,
    auditLogs,
    toasts,
    dismissToast,
    notify,
    signInGoogle,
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
    updateUserMasterPermission,
    toggleCompanyStatus,
    toggleCompanyModule,
    setDefaultCompany,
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
