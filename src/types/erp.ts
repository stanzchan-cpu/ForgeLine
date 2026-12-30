export type Division =
  | 'CNC Machining'
  | 'Sheet Metal Fabrication'
  | 'Automation'
  | 'Machine Assembler';

export const DIVISIONS: Division[] = [
  'CNC Machining',
  'Sheet Metal Fabrication',
  'Automation',
  'Machine Assembler',
];

export type UserRole =
  | 'admin'
  | 'sales_head'
  | 'planning_head'
  | 'purchasing_head'
  | 'production_head'
  | 'logistics_head'
  | 'engineering_head'
  | 'finance_head'
  | 'viewer';

export type Department =
  | 'Executive'
  | 'Sales'
  | 'Planning'
  | 'Purchasing'
  | 'Production'
  | 'Logistics'
  | 'Engineering'
  | 'Finance'
  | 'General';

export type MasterPermissionKey =
  | 'customers'
  | 'vendors'
  | 'boms'
  | 'workCenters'
  | 'shifts'
  | 'inventory'
  | 'financeTerms';

export type MasterPermissions = Record<MasterPermissionKey, boolean>;

export const MASTER_PERMISSION_KEYS: MasterPermissionKey[] = [
  'customers',
  'vendors',
  'boms',
  'workCenters',
  'shifts',
  'inventory',
  'financeTerms',
];

export const MASTER_PERMISSION_LABELS: Record<MasterPermissionKey, { label: string; dept: string }> = {
  customers: { label: 'Customers Master', dept: 'Sales' },
  vendors: { label: 'Vendors Master', dept: 'Purchasing' },
  boms: { label: 'Items & BOMs', dept: 'Engineering' },
  workCenters: { label: 'Work Centers', dept: 'Planning' },
  shifts: { label: 'Shift Schedules', dept: 'Production' },
  inventory: { label: 'Inventory & Bins', dept: 'Logistics' },
  financeTerms: { label: 'Terms & Tax Codes', dept: 'Finance' },
};

export const EMPTY_MASTER_PERMISSIONS: MasterPermissions = {
  customers: false,
  vendors: false,
  boms: false,
  workCenters: false,
  shifts: false,
  inventory: false,
  financeTerms: false,
};

export const ALL_MASTER_PERMISSIONS: MasterPermissions = {
  customers: true,
  vendors: true,
  boms: true,
  workCenters: true,
  shifts: true,
  inventory: true,
  financeTerms: true,
};

export const ROLE_DEFAULT_MASTER_PERMISSIONS: Record<UserRole, MasterPermissions> = {
  admin: { ...ALL_MASTER_PERMISSIONS },
  sales_head: { ...EMPTY_MASTER_PERMISSIONS, customers: true },
  purchasing_head: { ...EMPTY_MASTER_PERMISSIONS, vendors: true },
  engineering_head: { ...EMPTY_MASTER_PERMISSIONS, boms: true },
  planning_head: { ...EMPTY_MASTER_PERMISSIONS, workCenters: true },
  production_head: { ...EMPTY_MASTER_PERMISSIONS, shifts: true },
  logistics_head: { ...EMPTY_MASTER_PERMISSIONS, inventory: true },
  finance_head: { ...EMPTY_MASTER_PERMISSIONS, financeTerms: true },
  viewer: { ...EMPTY_MASTER_PERMISSIONS },
};

export type ApprovalStatus = 'Pending Approval' | 'Approved' | 'Rejected';

export type AuditEntityType =
  | MasterPermissionKey
  | 'materialPrices'
  | 'users'
  | 'companies'
  | 'documentSequences'
  | 'customsDeclarations';
export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'PERMISSION_CHANGE';

export interface AuditLogEntry {
  id: string;
  entityType: AuditEntityType;
  recordId: string;
  recordLabel: string;
  action: AuditAction;
  actorUid: string;
  actorName: string;
  actorRole: string;
  summary: string;
  changedFields: string[];
  beforeData: Record<string, unknown>;
  afterData: Record<string, unknown>;
  createdAt?: unknown;
}

export type CompanyModuleKey =
  | 'sales'
  | 'engineering'
  | 'planning'
  | 'purchasing'
  | 'production'
  | 'logistics'
  | 'finance';

export const COMPANY_MODULE_KEYS: CompanyModuleKey[] = [
  'sales',
  'engineering',
  'planning',
  'purchasing',
  'production',
  'logistics',
  'finance',
];

export const COMPANY_MODULE_LABELS: Record<CompanyModuleKey, { label: string; description: string }> = {
  sales: { label: 'Sales', description: 'Quotations, Sales Orders & Customers Master' },
  engineering: { label: 'Engineering', description: 'Multi-level BOMs, assemblies & routings' },
  planning: { label: 'Planning', description: 'Work Orders, BOM explosion & Work Centers' },
  purchasing: { label: 'Purchasing', description: 'Purchase Orders, Raw Material Sourcing & Vendors' },
  production: { label: 'Production', description: 'Shop floor execution, QC gates & Shifts' },
  logistics: { label: 'Logistics & Warehouse', description: 'Delivery Orders, Inbound GRN & Inventory' },
  finance: { label: 'Finance', description: 'AR Invoices, cash receipts & payment terms' },
};

export type CompanyEnabledModules = Record<CompanyModuleKey, boolean>;

export const DEFAULT_COMPANY_MODULES: CompanyEnabledModules = {
  sales: true,
  engineering: true,
  planning: true,
  purchasing: true,
  production: true,
  logistics: true,
  finance: true,
};

export type CompanyCurrency = 'USD' | 'EUR' | 'SGD' | 'MYR' | 'JPY';
export type CompanyStatus = 'Enabled' | 'Disabled';

export interface Company extends BaseRecord {
  code: string;
  name: string;
  registrationNo: string;
  country: string;
  city: string;
  currency: CompanyCurrency;
  fiscalYearStart: string;
  contactEmail: string;
  contactPhone: string;
  divisions: Division[];
  enabledModules: CompanyEnabledModules;
  status: CompanyStatus;
  isDefault: boolean;
}

export type DocumentSequenceType =
  | 'salesOrder'
  | 'workOrder'
  | 'purchaseOrder'
  | 'shipment'
  | 'invoice'
  | 'customer'
  | 'vendor'
  | 'workCenter'
  | 'shift'
  | 'inventory';

export type DocumentSeparator = '-' | '/' | '_' | '';
export type DocumentDateFormat = 'NONE' | 'YYYY' | 'YY' | 'YYYYMM' | 'YYMM';
export type DocumentResetPolicy = 'never' | 'yearly' | 'monthly';

export interface DocumentSequence extends BaseRecord {
  companyId: string;
  docType: DocumentSequenceType;
  alphaPrefix: string;
  prefix: string;
  separator: DocumentSeparator;
  dateFormat: DocumentDateFormat;
  padding: number;
  nextNumber: number;
  suffix: string;
  resetPolicy: DocumentResetPolicy;
  lastPeriod: string;
  enabled: boolean;
}

export type ModuleKey =
  | 'overview'
  | 'sales'
  | 'engineering'
  | 'planning'
  | 'purchasing'
  | 'production'
  | 'logistics'
  | 'kastam'
  | 'finance'
  | 'companies'
  | 'admin';

export type CustomsFormType = 'K1' | 'K2' | 'K8' | 'K9' | 'SCRAP';
export type CustomsDeclarationStatus = 'Draft' | 'Submitted' | 'Cleared';

export interface CustomsDeclaration extends BaseRecord {
  formType: CustomsFormType;
  formNo: string;
  declarationDate: string;
  referenceNo: string;
  partyName: string;
  country: string;
  customsStation: string;
  lmwLicenseNo: string;
  hsCode: string;
  itemCode: string;
  description: string;
  quantity: number;
  uom: string;
  netWeightKg: number;
  currency: CompanyCurrency;
  declaredValue: number;
  exchangeRateToMyr: number;
  myrValue: number;
  dutyRatePct: number;
  sstRatePct: number;
  taxExemptedMyr: number;
  status: CustomsDeclarationStatus;
  notes: string;
}

export interface BaseRecord {
  id: string;
  ownerId: string;
  companyId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  department: Department;
  isDepartmentHead?: boolean;
  isActive: boolean;
  authProvider?: 'google' | 'password';
  username?: string;
  masterPermissions?: MasterPermissions;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const LOCAL_USERNAME_DOMAIN = 'users.forgeline.app';

export function resolveLoginEmail(identifier: string): string {
  const cleaned = identifier.trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned.includes('@')) return cleaned;
  const safeUser = cleaned.replace(/[^a-z0-9._-]/g, '');
  return safeUser ? `${safeUser}@${LOCAL_USERNAME_DOMAIN}` : '';
}

export function isLocalUsernameEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${LOCAL_USERNAME_DOMAIN}`);
}

export interface UserInvite {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  department: Department;
  isDepartmentHead?: boolean;
  masterPermissions: MasterPermissions;
  isActive: boolean;
  status: 'Pending Sign-In' | 'Accepted';
  invitedBy: string;
  acceptedUid?: string;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function emailToInviteId(email: string): string {
  return `inv-${email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`.slice(0, 128);
}

export interface Customer extends BaseRecord {
  code: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  city: string;
  paymentTerms: string;
  creditLimit: number;
  currency: 'USD' | 'EUR' | 'SGD' | 'MYR' | 'JPY';
  divisionFocus: Division;
  status: 'Active' | 'Hold' | 'Inactive';
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
}

export interface Vendor extends BaseRecord {
  code: string;
  companyName: string;
  category: string;
  contactPerson: string;
  email: string;
  phone: string;
  paymentTerms: string;
  leadTimeDays: number;
  rating: number;
  status: 'Approved' | 'Conditional' | 'Blocked';
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
}

export type MaterialPriceCategory =
  | 'Raw Material'
  | 'Purchased Component'
  | 'Fastener'
  | 'Subcontract Service';

export const MATERIAL_PRICE_CATEGORIES: MaterialPriceCategory[] = [
  'Raw Material',
  'Purchased Component',
  'Fastener',
  'Subcontract Service',
];

export type MaterialPriceStatus = 'RFQ Open' | 'Quoted' | 'Awarded' | 'Expired';

export interface MaterialPriceQuote extends BaseRecord {
  materialCode: string;
  materialName: string;
  category: MaterialPriceCategory;
  uom: string;
  vendorId: string;
  vendorName: string;
  quoteRef: string;
  unitPrice: number;
  previousPrice: number;
  currency: 'USD' | 'EUR' | 'SGD' | 'MYR' | 'JPY';
  moq: number;
  leadTimeDays: number;
  validUntil: string;
  isPreferred: boolean;
  status: MaterialPriceStatus;
  notes: string;
}

export type BOMItemType =
  | 'Finished Machine'
  | 'Sub-Assembly'
  | 'Fabricated Part'
  | 'Purchased Component'
  | 'Raw Material';

export const BOM_ITEM_TYPES: BOMItemType[] = [
  'Finished Machine',
  'Sub-Assembly',
  'Fabricated Part',
  'Purchased Component',
  'Raw Material',
];

export interface BOMComponent {
  id: string;
  childBomId?: string;
  itemCode: string;
  partName: string;
  itemType: Exclude<BOMItemType, 'Finished Machine'>;
  qtyPer: number;
  uom: string;
  unitCost: number;
  scrapPct: number;
  refDesignator?: string;
}

export interface RoutingOperation {
  id: string;
  seq: number;
  operation: string;
  workCenter: string;
  division: Division;
  setupHrs: number;
  runHrsPerUnit: number;
  qcRequired: boolean;
  notes?: string;
}

export interface BOMItem extends BaseRecord {
  itemCode: string;
  partName: string;
  itemType?: BOMItemType;
  division: Division;
  material: string;
  revision: string;
  drawingRef: string;
  routingSteps: string;
  components?: BOMComponent[];
  routingOperations?: RoutingOperation[];
  unitCost: number;
  sellingPrice: number;
  leadTimeDays: number;
  componentsCount: number;
  status: 'Draft' | 'Released' | 'Obsolete';
}

export interface WorkCenter extends BaseRecord {
  code: string;
  name: string;
  division: Division;
  machineType: string;
  hourlyRate: number;
  dailyCapacityHrs: number;
  status: 'Operational' | 'Maintenance' | 'Offline';
}

export interface Shift extends BaseRecord {
  code: string;
  name: string;
  division: Division;
  supervisor: string;
  startTime: string;
  endTime: string;
  targetOee: number;
  headcount: number;
  status: 'Active' | 'Standby';
}

export interface InventoryItem extends BaseRecord {
  sku: string;
  itemName: string;
  category: 'Raw Material' | 'Component' | 'Fastener' | 'Sub-Assembly' | 'Finished Good';
  warehouseBin: string;
  division: Division;
  onHandQty: number;
  reservedQty: number;
  reorderPoint: number;
  unitCost: number;
  uom: string;
  status: 'In Stock' | 'Low Stock' | 'Out of Stock';
}

export interface FinanceTerm extends BaseRecord {
  code: string;
  name: string;
  termType: 'Payment Term' | 'Tax Code' | 'Cost Center';
  netDays: number;
  ratePct: number;
  glAccount: string;
  status: 'Active' | 'Archived';
}

export type SalesOrderStatus =
  | 'Quote'
  | 'Confirmed'
  | 'Planned'
  | 'In Production'
  | 'Ready to Ship'
  | 'Shipped'
  | 'Invoiced'
  | 'Paid'
  | 'Cancelled';

export interface SalesOrder extends BaseRecord {
  orderNumber: string;
  customerId: string;
  customerName: string;
  itemCode: string;
  partName: string;
  division: Division;
  quantity: number;
  unitPrice: number;
  currency?: CompanyCurrency;
  totalAmount: number;
  deliveryDate: string;
  notes: string;
  status: SalesOrderStatus;
}

export function resolveSalesOrderCurrency(
  so: Pick<SalesOrder, 'currency' | 'customerId'>,
  customers: Customer[],
): CompanyCurrency {
  if (so.currency) return so.currency;
  const cust = customers.find((c) => c.id === so.customerId);
  return cust?.currency || 'USD';
}

export type WorkOrderStatus =
  | 'Draft'
  | 'Released'
  | 'In Production'
  | 'QA Inspection'
  | 'Completed'
  | 'On Hold';

export interface WorkOrder extends BaseRecord {
  woNumber: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerName: string;
  itemCode: string;
  partName: string;
  division: Division;
  workCenter: string;
  quantity: number;
  completedQty: number;
  scrapQty: number;
  dueDate: string;
  priority: 'Standard' | 'High' | 'Urgent';
  materialReady: boolean;
  assignedLead: string;
  status: WorkOrderStatus;
}

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Issued'
  | 'Partially Received'
  | 'Received'
  | 'Closed';

export interface PurchaseOrder extends BaseRecord {
  poNumber: string;
  vendorId: string;
  vendorName: string;
  linkedWoId: string;
  linkedWoNumber: string;
  materialDesc: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  expectedDate: string;
  status: PurchaseOrderStatus;
}

export type ShipmentStatus = 'Pending Pick' | 'Packed' | 'Dispatched' | 'Delivered';

export interface Shipment extends BaseRecord {
  doNumber: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerName: string;
  itemCode: string;
  partName: string;
  division: Division;
  quantity: number;
  carrier: string;
  trackingRef: string;
  shipDate: string;
  status: ShipmentStatus;
}

export type InvoiceStatus = 'Draft' | 'Issued' | 'Partial' | 'Paid' | 'Overdue';

export interface Invoice extends BaseRecord {
  invoiceNumber: string;
  salesOrderId: string;
  salesOrderNumber: string;
  shipmentId: string;
  customerId: string;
  customerName: string;
  division: Division;
  invoiceDate: string;
  dueDate: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  status: InvoiceStatus;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'System Admin / MD',
  sales_head: 'Sales Dept Head',
  planning_head: 'Planning Dept Head',
  purchasing_head: 'Purchasing Dept Head',
  production_head: 'Production Dept Head',
  logistics_head: 'Logistics & Warehouse Head',
  engineering_head: 'Engineering Dept Head',
  finance_head: 'Finance Dept Head',
  viewer: 'Read-Only Observer',
};

export const ROLE_DEPARTMENT: Record<UserRole, Department> = {
  admin: 'Executive',
  sales_head: 'Sales',
  planning_head: 'Planning',
  purchasing_head: 'Purchasing',
  production_head: 'Production',
  logistics_head: 'Logistics',
  engineering_head: 'Engineering',
  finance_head: 'Finance',
  viewer: 'General',
};

export const ALL_DEPARTMENTS: Department[] = [
  'Executive',
  'Sales',
  'Engineering',
  'Planning',
  'Purchasing',
  'Production',
  'Logistics',
  'Finance',
  'General',
];

export const USER_ASSIGNABLE_DEPARTMENTS: Department[] = ALL_DEPARTMENTS.filter(
  (d) => d !== 'Executive',
);

export const DEPARTMENT_MASTER_KEY: Partial<Record<Department, MasterPermissionKey>> = {
  Sales: 'customers',
  Engineering: 'boms',
  Planning: 'workCenters',
  Purchasing: 'vendors',
  Production: 'shifts',
  Logistics: 'inventory',
  Finance: 'financeTerms',
};

export function resolveRoleFromDepartment(
  department: Department,
  isDepartmentHead: boolean,
): UserRole {
  if (department === 'Executive') return 'admin';
  if (!isDepartmentHead || department === 'General') return 'viewer';
  switch (department) {
    case 'Sales':
      return 'sales_head';
    case 'Engineering':
      return 'engineering_head';
    case 'Planning':
      return 'planning_head';
    case 'Purchasing':
      return 'purchasing_head';
    case 'Production':
      return 'production_head';
    case 'Logistics':
      return 'logistics_head';
    case 'Finance':
      return 'finance_head';
    default:
      return 'viewer';
  }
}

export function deriveIsDepartmentHead(role: UserRole, explicit?: boolean): boolean {
  if (role === 'admin') return true;
  if (typeof explicit === 'boolean') return explicit;
  return role !== 'viewer';
}

export function hasAnyMasterPermissionFlag(perms?: MasterPermissions): boolean {
  if (!perms) return false;
  return MASTER_PERMISSION_KEYS.some((k) => Boolean(perms[k]));
}

export function formatUserRoleSummary(
  department: Department,
  isDepartmentHead: boolean,
  role?: UserRole,
): string {
  if (role === 'admin' || department === 'Executive') return 'System Admin';
  if (department === 'General') return 'General · Staff';
  return `${department} · ${isDepartmentHead ? 'Dept. Head' : 'Staff'}`;
}

export const ALL_ROLES: UserRole[] = [
  'admin',
  'sales_head',
  'engineering_head',
  'planning_head',
  'purchasing_head',
  'production_head',
  'logistics_head',
  'finance_head',
  'viewer',
];

export const PERMISSION_MATRIX = [
  { key: 'customers', label: 'Customers Master', ownerRole: 'sales_head' as UserRole, dept: 'Sales', masterKey: 'customers' as MasterPermissionKey },
  { key: 'salesOrders', label: 'Quotes & Sales Orders', ownerRole: 'sales_head' as UserRole, dept: 'Sales', masterKey: null },
  { key: 'boms', label: 'Items & BOM Revisions', ownerRole: 'engineering_head' as UserRole, dept: 'Engineering', masterKey: 'boms' as MasterPermissionKey },
  { key: 'workCenters', label: 'Work Centers Master', ownerRole: 'planning_head' as UserRole, dept: 'Planning', masterKey: 'workCenters' as MasterPermissionKey },
  { key: 'workOrders', label: 'Work Orders & Schedule', ownerRole: 'planning_head' as UserRole, dept: 'Planning', masterKey: null },
  { key: 'vendors', label: 'Vendors Master & Material Prices', ownerRole: 'purchasing_head' as UserRole, dept: 'Purchasing', masterKey: 'vendors' as MasterPermissionKey },
  { key: 'purchaseOrders', label: 'Purchase Orders', ownerRole: 'purchasing_head' as UserRole, dept: 'Purchasing', masterKey: null },
  { key: 'shifts', label: 'Shift Schedules Master', ownerRole: 'production_head' as UserRole, dept: 'Production', masterKey: 'shifts' as MasterPermissionKey },
  { key: 'shopFloor', label: 'Shop Floor Execution', ownerRole: 'production_head' as UserRole, dept: 'Production', masterKey: null },
  { key: 'inventory', label: 'Warehouse Inventory Master', ownerRole: 'logistics_head' as UserRole, dept: 'Logistics', masterKey: 'inventory' as MasterPermissionKey },
  { key: 'shipments', label: 'Shipments & Delivery Orders', ownerRole: 'logistics_head' as UserRole, dept: 'Logistics', masterKey: null },
  { key: 'financeTerms', label: 'Payment Terms & Tax Codes', ownerRole: 'finance_head' as UserRole, dept: 'Finance', masterKey: 'financeTerms' as MasterPermissionKey },
  { key: 'invoices', label: 'AR Invoices & Cash Receipts', ownerRole: 'finance_head' as UserRole, dept: 'Finance', masterKey: null },
  { key: 'users', label: 'User Roles & Master Permissions', ownerRole: 'admin' as UserRole, dept: 'Executive', masterKey: null },
];
