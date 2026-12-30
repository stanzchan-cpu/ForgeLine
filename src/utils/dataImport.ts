import * as XLSX from 'xlsx';
import type {
  BOMItem,
  BOMItemType,
  BuyItemCategory,
  CompanyCurrency,
  Customer,
  DepreciationMethod,
  Division,
  FinanceTerm,
  InventoryItem,
  MasterPermissionKey,
  Vendor,
  WorkCenter,
} from '../types/erp';

export type ImportDatasetKey =
  | 'materials'
  | 'finishedGoods'
  | 'items'
  | 'vendors'
  | 'customers'
  | 'inventory'
  | 'workCenters'
  | 'financeTerms';

export interface ImportColumnSpec {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
  hint: string;
}

export interface ImportDatasetSpec {
  key: ImportDatasetKey;
  label: string;
  shortLabel: string;
  description: string;
  collection:
    | 'boms'
    | 'vendors'
    | 'customers'
    | 'inventory'
    | 'workCenters'
    | 'financeTerms';
  permissionKey: MasterPermissionKey;
  uniqueFieldLabel: string;
  columns: ImportColumnSpec[];
  sampleRows: (div: Division, currency: CompanyCurrency) => Record<string, string | number>[];
}

export const IMPORT_DATASETS: ImportDatasetSpec[] = [
  {
    key: 'materials',
    label: 'Materials & Buy Items',
    shortLabel: 'Materials',
    description: 'Raw materials, purchased parts, consumables (marker pen, dust bin), and fixed assets (laptops, machines).',
    collection: 'boms',
    permissionKey: 'boms',
    uniqueFieldLabel: 'Item Code',
    columns: [
      { key: 'itemCode', label: 'Item Code', required: true, aliases: ['itemcode', 'code', 'sku', 'materialcode', 'partno', 'partnumber'], hint: 'Unique code, e.g. BUY-MRK-01' },
      { key: 'partName', label: 'Item Name', required: true, aliases: ['partname', 'name', 'description', 'materialname', 'itemname', 'desc'], hint: 'Short name, e.g. Marker Pen' },
      { key: 'buyCategory', label: 'Buy Category', aliases: ['buycategory', 'usage', 'purpose', 'category'], hint: 'Production Material | Consumable | Fixed Asset' },
      { key: 'materialType', label: 'Material Type', aliases: ['materialtype', 'itemtype', 'type'], hint: 'Raw Material | Purchased Component' },
      { key: 'division', label: 'Division', aliases: ['division', 'dept'], hint: 'Defaults to active company division' },
      { key: 'unitCost', label: 'Unit Cost', aliases: ['unitcost', 'cost', 'price', 'stdcost', 'standardcost'], hint: 'Number >= 0' },
      { key: 'leadTimeDays', label: 'Lead Time (Days)', aliases: ['leadtimedays', 'leadtime', 'lt', 'days'], hint: 'Purchasing lead time in days' },
      { key: 'material', label: 'Material Spec', aliases: ['material', 'materialspec', 'spec', 'grade'], hint: 'Optional spec / grade' },
      { key: 'usefulLifeYears', label: 'Useful Life (Years)', aliases: ['usefullifeyears', 'usefullife', 'depreciationyears', 'life'], hint: 'For Fixed Asset only (1–100)' },
      { key: 'depreciationMethod', label: 'Depreciation Method', aliases: ['depreciationmethod', 'depreciation', 'method'], hint: 'Straight-Line | Declining Balance' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Released | Draft | Obsolete' },
    ],
    sampleRows: (div) => [
      {
        'Item Code': 'RM-AL6061-25',
        'Item Name': 'Aluminum 6061-T6 Bar 25mm',
        'Buy Category': 'Production Material',
        'Material Type': 'Raw Material',
        Division: div,
        'Unit Cost': 18.5,
        'Lead Time (Days)': 10,
        'Material Spec': 'ASTM B211',
        'Useful Life (Years)': '',
        'Depreciation Method': '',
        Status: 'Released',
      },
      {
        'Item Code': 'BUY-MRK-01',
        'Item Name': 'Whiteboard Marker Pen',
        'Buy Category': 'Consumable',
        'Material Type': 'Purchased Component',
        Division: div,
        'Unit Cost': 1.8,
        'Lead Time (Days)': 3,
        'Material Spec': 'Fine tip (color specified in PR)',
        'Useful Life (Years)': '',
        'Depreciation Method': '',
        Status: 'Released',
      },
      {
        'Item Code': 'AST-LAP-01',
        'Item Name': 'Office Laptop',
        'Buy Category': 'Fixed Asset',
        'Material Type': 'Purchased Component',
        Division: div,
        'Unit Cost': 1250,
        'Lead Time (Days)': 14,
        'Material Spec': 'Business laptop (spec in PR)',
        'Useful Life (Years)': 5,
        'Depreciation Method': 'Straight-Line',
        Status: 'Released',
      },
    ],
  },
  {
    key: 'finishedGoods',
    label: 'Finished Goods (End Products)',
    shortLabel: 'Finished Goods',
    description: 'Sellable manufactured machines, assemblies, and finished products.',
    collection: 'boms',
    permissionKey: 'boms',
    uniqueFieldLabel: 'Item Code',
    columns: [
      { key: 'itemCode', label: 'Item Code', required: true, aliases: ['itemcode', 'code', 'sku', 'partno', 'fgcode'], hint: 'Unique code, e.g. FG-PUMP-100' },
      { key: 'partName', label: 'Product Name', required: true, aliases: ['partname', 'productname', 'name', 'description', 'itemname'], hint: 'Product name' },
      { key: 'division', label: 'Division', aliases: ['division'], hint: 'Defaults to active company division' },
      { key: 'material', label: 'Build Spec', aliases: ['material', 'spec', 'buildspec'], hint: 'Optional spec' },
      { key: 'revision', label: 'Revision', aliases: ['revision', 'rev'], hint: 'Defaults to Rev A' },
      { key: 'drawingRef', label: 'Drawing Ref', aliases: ['drawingref', 'drawing', 'cad'], hint: 'Optional CAD drawing ref' },
      { key: 'routingSteps', label: 'Routing Steps', aliases: ['routingsteps', 'routing'], hint: 'Optional summary steps' },
      { key: 'unitCost', label: 'Unit Cost', aliases: ['unitcost', 'cost', 'stdcost'], hint: 'Number >= 0' },
      { key: 'sellingPrice', label: 'Selling Price', aliases: ['sellingprice', 'price', 'salesprice'], hint: 'Number >= 0' },
      { key: 'leadTimeDays', label: 'Lead Time (Days)', aliases: ['leadtimedays', 'leadtime', 'lt'], hint: 'Production lead time in days' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Released | Draft | Obsolete' },
    ],
    sampleRows: (div) => [
      {
        'Item Code': 'FG-PUMP-100',
        'Product Name': 'Hydraulic Pump Unit 100L',
        Division: div,
        'Build Spec': 'SS304 Housing',
        Revision: 'Rev A',
        'Drawing Ref': 'DWG-PUMP-100A',
        'Routing Steps': 'CNC -> Assembly -> Hydro Test',
        'Unit Cost': 420,
        'Selling Price': 780,
        'Lead Time (Days)': 14,
        Status: 'Released',
      },
      {
        'Item Code': 'FG-CTRL-20',
        'Product Name': 'PLC Control Cabinet 20A',
        Division: div,
        'Build Spec': 'IP54 Powder Coated',
        Revision: 'Rev B',
        'Drawing Ref': 'DWG-CTRL-20B',
        'Routing Steps': 'Sheet Metal -> Wiring -> FAT',
        'Unit Cost': 650,
        'Selling Price': 1150,
        'Lead Time (Days)': 21,
        Status: 'Released',
      },
    ],
  },
  {
    key: 'items',
    label: 'All Items (End Product / Half Finish / Buy Item)',
    shortLabel: 'All Items',
    description: 'Mixed item import supporting End Products, Half-Finished sub-assemblies, and Buy Items in one file.',
    collection: 'boms',
    permissionKey: 'boms',
    uniqueFieldLabel: 'Item Code',
    columns: [
      { key: 'itemCode', label: 'Item Code', required: true, aliases: ['itemcode', 'code', 'sku', 'partno'], hint: 'Unique item code' },
      { key: 'partName', label: 'Item Name', required: true, aliases: ['partname', 'name', 'description', 'itemname'], hint: 'Item name' },
      { key: 'category', label: 'Category', aliases: ['category', 'itemtype', 'type'], hint: 'End Product | Half Finish | Buy Item' },
      { key: 'buyCategory', label: 'Buy Category', aliases: ['buycategory', 'usage'], hint: 'For Buy Item: Production Material | Consumable | Fixed Asset' },
      { key: 'division', label: 'Division', aliases: ['division'], hint: 'Defaults to active company division' },
      { key: 'unitCost', label: 'Unit Cost', aliases: ['unitcost', 'cost'], hint: 'Number >= 0' },
      { key: 'sellingPrice', label: 'Selling Price', aliases: ['sellingprice', 'price'], hint: 'Number >= 0' },
      { key: 'leadTimeDays', label: 'Lead Time (Days)', aliases: ['leadtimedays', 'leadtime'], hint: 'Days >= 0' },
      { key: 'material', label: 'Material Spec', aliases: ['material', 'spec'], hint: 'Optional' },
      { key: 'revision', label: 'Revision', aliases: ['revision', 'rev'], hint: 'Optional' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Released | Draft | Obsolete' },
    ],
    sampleRows: (div) => [
      {
        'Item Code': 'SA-BASE-01',
        'Item Name': 'Welded Base Frame',
        Category: 'Half Finish',
        'Buy Category': '',
        Division: div,
        'Unit Cost': 95,
        'Selling Price': 0,
        'Lead Time (Days)': 5,
        'Material Spec': 'Mild Steel S235',
        Revision: 'Rev A',
        Status: 'Released',
      },
      {
        'Item Code': 'BUY-BOX-M',
        'Item Name': 'Corrugated Carton Box (Medium)',
        Category: 'Buy Item',
        'Buy Category': 'Production Material',
        Division: div,
        'Unit Cost': 1.2,
        'Selling Price': 0,
        'Lead Time (Days)': 4,
        'Material Spec': 'Double wall 5-ply',
        Revision: '',
        Status: 'Released',
      },
    ],
  },
  {
    key: 'vendors',
    label: 'Vendors / Suppliers',
    shortLabel: 'Vendors',
    description: 'Approved suppliers, lead times, payment terms, and contact details.',
    collection: 'vendors',
    permissionKey: 'vendors',
    uniqueFieldLabel: 'Vendor Code',
    columns: [
      { key: 'code', label: 'Vendor Code', required: true, aliases: ['code', 'vendorcode', 'suppliercode', 'id'], hint: 'Unique code, e.g. VEN-001' },
      { key: 'companyName', label: 'Company Name', required: true, aliases: ['companyname', 'vendorname', 'suppliername', 'name', 'company'], hint: 'Supplier legal name' },
      { key: 'category', label: 'Category', aliases: ['category', 'type', 'supplycategory'], hint: 'e.g. Raw Aluminum & Steel' },
      { key: 'contactPerson', label: 'Contact Person', aliases: ['contactperson', 'contact', 'pic', 'attn'], hint: 'Sales rep name' },
      { key: 'email', label: 'Email', aliases: ['email', 'mail', 'vendoremail'], hint: 'Valid email for PO dispatch' },
      { key: 'phone', label: 'Phone', aliases: ['phone', 'tel', 'telephone', 'mobile'], hint: 'Phone number' },
      { key: 'paymentTerms', label: 'Payment Terms', aliases: ['paymentterms', 'terms'], hint: 'e.g. Net 30' },
      { key: 'leadTimeDays', label: 'Lead Time (Days)', aliases: ['leadtimedays', 'leadtime', 'lt'], hint: 'Default supplier lead time' },
      { key: 'rating', label: 'Rating (0-5)', aliases: ['rating', 'score'], hint: '0 to 5' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Approved | Conditional | Blocked' },
    ],
    sampleRows: () => [
      {
        'Vendor Code': 'VEN-101',
        'Company Name': 'Apex Alloy Supplies Sdn Bhd',
        Category: 'Raw Aluminum & Steel',
        'Contact Person': 'Alan Tan',
        Email: 'sales@apexalloy.example.com',
        Phone: '+60 3-5550-1234',
        'Payment Terms': 'Net 30',
        'Lead Time (Days)': 10,
        'Rating (0-5)': 4.5,
        Status: 'Approved',
      },
      {
        'Vendor Code': 'VEN-102',
        'Company Name': 'Metro Office & Hardware',
        Category: 'Consumables & Stationery',
        'Contact Person': 'Linda Lee',
        Email: 'orders@metrooffice.example.com',
        Phone: '+60 3-5550-5678',
        'Payment Terms': 'COD',
        'Lead Time (Days)': 3,
        'Rating (0-5)': 4.2,
        Status: 'Approved',
      },
    ],
  },
  {
    key: 'customers',
    label: 'Customers',
    shortLabel: 'Customers',
    description: 'Customer master list with credit limits, currency, payment terms, and contacts.',
    collection: 'customers',
    permissionKey: 'customers',
    uniqueFieldLabel: 'Customer Code',
    columns: [
      { key: 'code', label: 'Customer Code', required: true, aliases: ['code', 'customercode', 'custcode', 'id'], hint: 'Unique code, e.g. CUST-001' },
      { key: 'companyName', label: 'Company Name', required: true, aliases: ['companyname', 'customername', 'name', 'company'], hint: 'Customer company name' },
      { key: 'contactPerson', label: 'Contact Person', aliases: ['contactperson', 'contact', 'pic', 'attn'], hint: 'Primary contact' },
      { key: 'email', label: 'Email', aliases: ['email', 'mail', 'customeremail'], hint: 'Primary email' },
      { key: 'phone', label: 'Phone', aliases: ['phone', 'tel', 'telephone', 'mobile'], hint: 'Phone number' },
      { key: 'city', label: 'City', aliases: ['city', 'location', 'address'], hint: 'City / Location' },
      { key: 'paymentTerms', label: 'Payment Terms', aliases: ['paymentterms', 'terms'], hint: 'e.g. Net 30' },
      { key: 'creditLimit', label: 'Credit Limit', aliases: ['creditlimit', 'credit', 'limit'], hint: 'Number >= 0' },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'cur'], hint: 'USD | MYR | SGD | EUR | JPY' },
      { key: 'divisionFocus', label: 'Division', aliases: ['divisionfocus', 'division'], hint: 'Defaults to active company division' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Active | Hold | Inactive' },
    ],
    sampleRows: (div, currency) => [
      {
        'Customer Code': 'CUST-101',
        'Company Name': 'Pacific Robotics Pte Ltd',
        'Contact Person': 'Rachel Ong',
        Email: 'procurement@pacificrobotics.example.com',
        Phone: '+65 6555-8900',
        City: 'Singapore',
        'Payment Terms': 'Net 30',
        'Credit Limit': 50000,
        Currency: currency,
        Division: div,
        Status: 'Active',
      },
      {
        'Customer Code': 'CUST-102',
        'Company Name': 'Nordic Automation Bhd',
        'Contact Person': 'Daniel Koh',
        Email: 'buying@nordicauto.example.com',
        Phone: '+60 4-555-2211',
        City: 'Penang',
        'Payment Terms': 'Net 45',
        'Credit Limit': 80000,
        Currency: currency,
        Division: div,
        Status: 'Active',
      },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventory & Warehouse Bins',
    shortLabel: 'Inventory',
    description: 'Warehouse stock SKUs, bin locations, opening on-hand balances, reorder points, and unit costs.',
    collection: 'inventory',
    permissionKey: 'inventory',
    uniqueFieldLabel: 'SKU',
    columns: [
      { key: 'sku', label: 'SKU', required: true, aliases: ['sku', 'itemcode', 'code', 'partno'], hint: 'Unique SKU' },
      { key: 'itemName', label: 'Item Name', required: true, aliases: ['itemname', 'name', 'description', 'partname'], hint: 'Stock item name' },
      { key: 'category', label: 'Category', aliases: ['category', 'type'], hint: 'Raw Material | Component | Fastener | Sub-Assembly | Finished Good' },
      { key: 'warehouseBin', label: 'Warehouse Bin', aliases: ['warehousebin', 'bin', 'location'], hint: 'e.g. A-01-01' },
      { key: 'division', label: 'Division', aliases: ['division'], hint: 'Defaults to active company division' },
      { key: 'onHandQty', label: 'On Hand Qty', aliases: ['onhandqty', 'onhand', 'qty', 'quantity', 'stock'], hint: 'Number >= 0' },
      { key: 'reservedQty', label: 'Reserved Qty', aliases: ['reservedqty', 'reserved'], hint: 'Defaults to 0' },
      { key: 'reorderPoint', label: 'Reorder Point', aliases: ['reorderpoint', 'reorder', 'minqty', 'minstock'], hint: 'Low-stock threshold' },
      { key: 'unitCost', label: 'Unit Cost', aliases: ['unitcost', 'cost', 'price'], hint: 'Number >= 0' },
      { key: 'uom', label: 'UOM', aliases: ['uom', 'unit'], hint: 'e.g. pcs, kg, m, box' },
    ],
    sampleRows: (div) => [
      {
        SKU: 'RM-AL6061-25',
        'Item Name': 'Aluminum 6061-T6 Bar 25mm',
        Category: 'Raw Material',
        'Warehouse Bin': 'A-01-02',
        Division: div,
        'On Hand Qty': 120,
        'Reserved Qty': 0,
        'Reorder Point': 30,
        'Unit Cost': 18.5,
        UOM: 'pcs',
      },
      {
        SKU: 'FG-PUMP-100',
        'Item Name': 'Hydraulic Pump Unit 100L',
        Category: 'Finished Good',
        'Warehouse Bin': 'FG-01-01',
        Division: div,
        'On Hand Qty': 8,
        'Reserved Qty': 2,
        'Reorder Point': 3,
        'Unit Cost': 420,
        UOM: 'unit',
      },
    ],
  },
  {
    key: 'workCenters',
    label: 'Work Centers',
    shortLabel: 'Work Centers',
    description: 'Production machines, lines, hourly rates, and daily capacity hours.',
    collection: 'workCenters',
    permissionKey: 'workCenters',
    uniqueFieldLabel: 'Code',
    columns: [
      { key: 'code', label: 'Code', required: true, aliases: ['code', 'wccode', 'workcentercode'], hint: 'Unique code, e.g. WC-CNC-01' },
      { key: 'name', label: 'Name', required: true, aliases: ['name', 'workcentername', 'wcname'], hint: 'Machine or line name' },
      { key: 'division', label: 'Division', aliases: ['division'], hint: 'Defaults to active company division' },
      { key: 'machineType', label: 'Machine Type', aliases: ['machinetype', 'type'], hint: 'e.g. 5-Axis CNC Mill' },
      { key: 'hourlyRate', label: 'Hourly Rate', aliases: ['hourlyrate', 'rate', 'costperhour'], hint: 'Number >= 0' },
      { key: 'dailyCapacityHrs', label: 'Daily Capacity (Hrs)', aliases: ['dailycapacityhrs', 'capacity', 'hrs'], hint: '0 to 24' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Operational | Maintenance | Offline' },
    ],
    sampleRows: (div) => [
      {
        Code: 'WC-CNC-01',
        Name: 'CNC Milling Cell 01',
        Division: div,
        'Machine Type': '5-Axis CNC Mill',
        'Hourly Rate': 120,
        'Daily Capacity (Hrs)': 16,
        Status: 'Operational',
      },
    ],
  },
  {
    key: 'financeTerms',
    label: 'Finance Terms',
    shortLabel: 'Finance Terms',
    description: 'Payment terms, tax codes, and cost centers.',
    collection: 'financeTerms',
    permissionKey: 'financeTerms',
    uniqueFieldLabel: 'Code',
    columns: [
      { key: 'code', label: 'Code', required: true, aliases: ['code', 'termcode'], hint: 'Unique code, e.g. NET30' },
      { key: 'name', label: 'Name', required: true, aliases: ['name', 'termname', 'description'], hint: 'Display label' },
      { key: 'termType', label: 'Term Type', aliases: ['termtype', 'type'], hint: 'Payment Term | Tax Code | Cost Center' },
      { key: 'netDays', label: 'Net Days', aliases: ['netdays', 'days'], hint: 'Number >= 0' },
      { key: 'ratePct', label: 'Rate (%)', aliases: ['ratepct', 'rate', 'taxrate', 'pct'], hint: '0 to 100' },
      { key: 'glAccount', label: 'GL Account', aliases: ['glaccount', 'gl', 'account'], hint: 'e.g. 2000-AP' },
      { key: 'status', label: 'Status', aliases: ['status'], hint: 'Active | Archived' },
    ],
    sampleRows: () => [
      {
        Code: 'NET30',
        Name: 'Net 30 Days',
        'Term Type': 'Payment Term',
        'Net Days': 30,
        'Rate (%)': 0,
        'GL Account': '2000-AP',
        Status: 'Active',
      },
      {
        Code: 'SST6',
        Name: 'Sales Tax 6%',
        'Term Type': 'Tax Code',
        'Net Days': 0,
        'Rate (%)': 6,
        'GL Account': '2150-TAX',
        Status: 'Active',
      },
    ],
  },
];

export function getImportDataset(key: ImportDatasetKey): ImportDatasetSpec {
  return IMPORT_DATASETS.find((d) => d.key === key) || IMPORT_DATASETS[0];
}

export function downloadImportTemplate(
  key: ImportDatasetKey,
  format: 'xlsx' | 'csv',
  defaultDivision: Division,
  defaultCurrency: CompanyCurrency,
): void {
  const spec = getImportDataset(key);
  const rows = spec.sampleRows(defaultDivision, defaultCurrency);
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, spec.shortLabel.slice(0, 31));
  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forgeline-${spec.key}-template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  } else {
    XLSX.writeFile(wb, `forgeline-${spec.key}-template.xlsx`);
  }
}

export async function parseImportFile(file: File): Promise<Record<string, unknown>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const ws = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
    raw: false,
  });
  return rows.filter((r) =>
    Object.values(r).some((v) => String(v ?? '').trim() !== ''),
  );
}

function normKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pick(raw: Record<string, unknown>, col: ImportColumnSpec): string {
  const normalizedEntries = Object.entries(raw).map(([k, v]) => [normKey(k), String(v ?? '').trim()] as const);
  const targets = new Set([normKey(col.key), normKey(col.label), ...col.aliases.map(normKey)]);
  for (const [nk, val] of normalizedEntries) {
    if (targets.has(nk)) return val;
  }
  return '';
}

function parseNum(val: string, fallback = 0): number {
  const cleaned = val.replace(/[,$\s]/g, '');
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function pickDivision(raw: string, activeDivisions: Division[]): Division {
  const fallback = activeDivisions[0] || 'Machine Building';
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  const match = activeDivisions.find((d) => d.toLowerCase() === lower);
  if (match) return match;
  const partial = activeDivisions.find(
    (d) => d.toLowerCase().includes(lower) || lower.includes(d.toLowerCase().split(' ')[0]),
  );
  return partial || fallback;
}

function pickCurrency(raw: string, fallback: CompanyCurrency): CompanyCurrency {
  const up = raw.toUpperCase();
  if (['USD', 'EUR', 'SGD', 'MYR', 'JPY'].includes(up)) return up as CompanyCurrency;
  return fallback;
}

function pickBuyCategory(raw: string): BuyItemCategory {
  const lower = raw.toLowerCase();
  if (lower.includes('asset') || lower.includes('deprec') || lower.includes('laptop') || lower.includes('computer')) {
    return 'Fixed Asset';
  }
  if (lower.includes('consum') || lower.includes('supply') || lower.includes('office') || lower.includes('stationery')) {
    return 'Consumable';
  }
  return 'Production Material';
}

function pickItemTypeForMixed(raw: string): BOMItemType {
  const lower = raw.toLowerCase();
  if (lower.includes('raw')) return 'Raw Material';
  if (lower.includes('buy') || lower.includes('purchas') || lower.includes('consum') || lower.includes('asset')) {
    return 'Purchased Component';
  }
  if (lower.includes('sub') || lower.includes('half') || lower.includes('semi')) return 'Sub-Assembly';
  if (lower.includes('fab')) return 'Fabricated Part';
  return 'Finished Machine';
}

export interface ValidatedImportRow {
  rowNum: number;
  uniqueCode: string;
  label: string;
  status: 'create' | 'update' | 'skip' | 'error';
  message: string;
  existingId?: string;
  payload?: Record<string, unknown>;
}

export function validateImportRows(params: {
  datasetKey: ImportDatasetKey;
  rawRows: Record<string, unknown>[];
  duplicateMode: 'skip' | 'update';
  activeDivisions: Division[];
  defaultCurrency: CompanyCurrency;
  isApprover: boolean;
  boms: BOMItem[];
  vendors: Vendor[];
  customers: Customer[];
  inventory: InventoryItem[];
  workCenters: WorkCenter[];
  financeTerms: FinanceTerm[];
}): ValidatedImportRow[] {
  const {
    datasetKey,
    rawRows,
    duplicateMode,
    activeDivisions,
    defaultCurrency,
    isApprover,
    boms,
    vendors,
    customers,
    inventory,
    workCenters,
    financeTerms,
  } = params;

  const spec = getImportDataset(datasetKey);
  const colMap = new Map(spec.columns.map((c) => [c.key, c]));
  const get = (row: Record<string, unknown>, key: string) => {
    const col = colMap.get(key);
    return col ? pick(row, col) : '';
  };

  const seenInFile = new Set<string>();
  const results: ValidatedImportRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNum = idx + 2; // Excel row number (header = 1)
    let uniqueCode = '';
    let label = '';
    let existingId: string | undefined;
    let payload: Record<string, unknown> | undefined;

    if (datasetKey === 'materials' || datasetKey === 'finishedGoods' || datasetKey === 'items') {
      uniqueCode = get(raw, 'itemCode').slice(0, 40);
      const partName = get(raw, 'partName').slice(0, 160);
      label = partName;
      if (!uniqueCode) {
        results.push({ rowNum, uniqueCode: '—', label, status: 'error', message: 'Missing Item Code' });
        return;
      }
      if (!partName) {
        results.push({ rowNum, uniqueCode, label: '—', status: 'error', message: 'Missing Item Name' });
        return;
      }

      const normCode = uniqueCode.toLowerCase();
      existingId = boms.find((b) => b.itemCode.trim().toLowerCase() === normCode)?.id;

      let itemType: BOMItemType = 'Finished Machine';
      let buyCategory: BuyItemCategory | undefined;
      if (datasetKey === 'materials') {
        buyCategory = pickBuyCategory(get(raw, 'buyCategory'));
        const matTypeRaw = get(raw, 'materialType').toLowerCase();
        itemType =
          buyCategory === 'Production Material' && matTypeRaw.includes('raw')
            ? 'Raw Material'
            : 'Purchased Component';
      } else if (datasetKey === 'finishedGoods') {
        itemType = 'Finished Machine';
      } else {
        itemType = pickItemTypeForMixed(get(raw, 'category'));
        if (itemType === 'Purchased Component' || itemType === 'Raw Material') {
          buyCategory = pickBuyCategory(get(raw, 'buyCategory'));
        }
      }

      const rawStatus = get(raw, 'status');
      const status = (['Draft', 'Released', 'Obsolete'].includes(rawStatus)
        ? rawStatus
        : 'Released') as BOMItem['status'];
      const depRaw = get(raw, 'depreciationMethod').toLowerCase();
      const depreciationMethod: DepreciationMethod = depRaw.includes('declin')
        ? 'Declining Balance'
        : 'Straight-Line';
      const usefulLife = Math.min(100, Math.max(1, Math.round(parseNum(get(raw, 'usefulLifeYears'), 5))));

      payload = {
        itemCode: uniqueCode,
        partName,
        itemType,
        division: pickDivision(get(raw, 'division'), activeDivisions),
        material: get(raw, 'material').slice(0, 100),
        revision: (get(raw, 'revision') || (itemType === 'Finished Machine' ? 'Rev A' : '')).slice(0, 16),
        drawingRef: get(raw, 'drawingRef').slice(0, 60),
        routingSteps: get(raw, 'routingSteps').slice(0, 240),
        unitCost: Math.round(parseNum(get(raw, 'unitCost'), 0) * 100) / 100,
        sellingPrice: Math.round(parseNum(get(raw, 'sellingPrice'), 0) * 100) / 100,
        leadTimeDays: Math.round(parseNum(get(raw, 'leadTimeDays'), buyCategory === 'Consumable' ? 3 : 7)),
        componentsCount: 0,
        status,
        ...(buyCategory ? { buyCategory } : {}),
        ...(buyCategory === 'Fixed Asset'
          ? { usefulLifeYears: usefulLife, depreciationMethod }
          : {}),
      };
    } else if (datasetKey === 'vendors') {
      uniqueCode = get(raw, 'code').slice(0, 32);
      const companyName = get(raw, 'companyName').slice(0, 140);
      label = companyName;
      if (!uniqueCode) {
        results.push({ rowNum, uniqueCode: '—', label, status: 'error', message: 'Missing Vendor Code' });
        return;
      }
      if (!companyName) {
        results.push({ rowNum, uniqueCode, label: '—', status: 'error', message: 'Missing Company Name' });
        return;
      }
      existingId = vendors.find((v) => v.code.trim().toLowerCase() === uniqueCode.toLowerCase())?.id;
      const email = (get(raw, 'email') || 'vendor@example.com').slice(0, 180);
      const phone = (get(raw, 'phone') || 'N/A').slice(0, 40);
      const rawStatus = get(raw, 'status');
      const status = (['Approved', 'Conditional', 'Blocked'].includes(rawStatus)
        ? rawStatus
        : 'Approved') as Vendor['status'];
      const rating = Math.min(5, Math.max(0, parseNum(get(raw, 'rating'), 4)));
      payload = {
        code: uniqueCode,
        companyName,
        category: (get(raw, 'category') || 'General Supplier').slice(0, 60),
        contactPerson: (get(raw, 'contactPerson') || 'Sales Desk').slice(0, 120),
        email: email.length >= 3 ? email : 'vendor@example.com',
        phone: phone.length >= 3 ? phone : 'N/A',
        paymentTerms: (get(raw, 'paymentTerms') || 'Net 30').slice(0, 40),
        leadTimeDays: Math.round(parseNum(get(raw, 'leadTimeDays'), 7)),
        rating: Math.round(rating * 10) / 10,
        status,
        approvalStatus: isApprover ? 'Approved' : 'Pending Approval',
      };
    } else if (datasetKey === 'customers') {
      uniqueCode = get(raw, 'code').slice(0, 32);
      const companyName = get(raw, 'companyName').slice(0, 140);
      label = companyName;
      if (!uniqueCode) {
        results.push({ rowNum, uniqueCode: '—', label, status: 'error', message: 'Missing Customer Code' });
        return;
      }
      if (!companyName) {
        results.push({ rowNum, uniqueCode, label: '—', status: 'error', message: 'Missing Company Name' });
        return;
      }
      existingId = customers.find((c) => c.code.trim().toLowerCase() === uniqueCode.toLowerCase())?.id;
      const email = (get(raw, 'email') || 'customer@example.com').slice(0, 180);
      const phone = (get(raw, 'phone') || 'N/A').slice(0, 40);
      const rawStatus = get(raw, 'status');
      const status = (['Active', 'Hold', 'Inactive'].includes(rawStatus)
        ? rawStatus
        : 'Active') as Customer['status'];
      payload = {
        code: uniqueCode,
        companyName,
        contactPerson: (get(raw, 'contactPerson') || 'Procurement').slice(0, 120),
        email: email.length >= 3 ? email : 'customer@example.com',
        phone: phone.length >= 3 ? phone : 'N/A',
        city: (get(raw, 'city') || 'HQ').slice(0, 80),
        paymentTerms: (get(raw, 'paymentTerms') || 'Net 30').slice(0, 40),
        creditLimit: Math.round(parseNum(get(raw, 'creditLimit'), 0) * 100) / 100,
        currency: pickCurrency(get(raw, 'currency'), defaultCurrency),
        divisionFocus: pickDivision(get(raw, 'divisionFocus'), activeDivisions),
        status,
        approvalStatus: isApprover ? 'Approved' : 'Pending Approval',
      };
    } else if (datasetKey === 'inventory') {
      uniqueCode = get(raw, 'sku').slice(0, 40);
      const itemName = get(raw, 'itemName').slice(0, 140);
      label = itemName;
      if (!uniqueCode) {
        results.push({ rowNum, uniqueCode: '—', label, status: 'error', message: 'Missing SKU' });
        return;
      }
      if (!itemName) {
        results.push({ rowNum, uniqueCode, label: '—', status: 'error', message: 'Missing Item Name' });
        return;
      }
      existingId = inventory.find((i) => i.sku.trim().toLowerCase() === uniqueCode.toLowerCase())?.id;
      const catRaw = get(raw, 'category');
      const validCats: InventoryItem['category'][] = ['Raw Material', 'Component', 'Fastener', 'Sub-Assembly', 'Finished Good'];
      const category = validCats.find((c) => c.toLowerCase() === catRaw.toLowerCase()) || 'Raw Material';
      const onHandQty = parseNum(get(raw, 'onHandQty'), 0);
      const reservedQty = parseNum(get(raw, 'reservedQty'), 0);
      const reorderPoint = parseNum(get(raw, 'reorderPoint'), 10);
      const status: InventoryItem['status'] =
        onHandQty <= 0 ? 'Out of Stock' : onHandQty <= reorderPoint ? 'Low Stock' : 'In Stock';
      payload = {
        sku: uniqueCode,
        itemName,
        category,
        warehouseBin: (get(raw, 'warehouseBin') || 'A-01-01').slice(0, 40),
        division: pickDivision(get(raw, 'division'), activeDivisions),
        onHandQty,
        reservedQty,
        reorderPoint,
        unitCost: Math.round(parseNum(get(raw, 'unitCost'), 0) * 100) / 100,
        uom: (get(raw, 'uom') || 'pcs').slice(0, 16),
        status,
      };
    } else if (datasetKey === 'workCenters') {
      uniqueCode = get(raw, 'code').slice(0, 32);
      const name = get(raw, 'name').slice(0, 120);
      label = name;
      if (!uniqueCode || !name) {
        results.push({ rowNum, uniqueCode: uniqueCode || '—', label: label || '—', status: 'error', message: 'Code and Name are required' });
        return;
      }
      existingId = workCenters.find((w) => w.code.trim().toLowerCase() === uniqueCode.toLowerCase())?.id;
      const rawStatus = get(raw, 'status');
      const status = (['Operational', 'Maintenance', 'Offline'].includes(rawStatus)
        ? rawStatus
        : 'Operational') as WorkCenter['status'];
      payload = {
        code: uniqueCode,
        name,
        division: pickDivision(get(raw, 'division'), activeDivisions),
        machineType: (get(raw, 'machineType') || 'General Station').slice(0, 80),
        hourlyRate: Math.round(parseNum(get(raw, 'hourlyRate'), 100) * 100) / 100,
        dailyCapacityHrs: Math.min(24, parseNum(get(raw, 'dailyCapacityHrs'), 16)),
        status,
      };
    } else if (datasetKey === 'financeTerms') {
      uniqueCode = get(raw, 'code').slice(0, 32);
      const name = get(raw, 'name').slice(0, 120);
      label = name;
      if (!uniqueCode || !name) {
        results.push({ rowNum, uniqueCode: uniqueCode || '—', label: label || '—', status: 'error', message: 'Code and Name are required' });
        return;
      }
      existingId = financeTerms.find((t) => t.code.trim().toLowerCase() === uniqueCode.toLowerCase())?.id;
      const rawType = get(raw, 'termType');
      const validTypes: FinanceTerm['termType'][] = ['Payment Term', 'Tax Code', 'Cost Center'];
      const termType = validTypes.find((t) => t.toLowerCase() === rawType.toLowerCase()) || 'Payment Term';
      const rawStatus = get(raw, 'status');
      const status = (['Active', 'Archived'].includes(rawStatus) ? rawStatus : 'Active') as FinanceTerm['status'];
      payload = {
        code: uniqueCode,
        name,
        termType,
        netDays: Math.round(parseNum(get(raw, 'netDays'), 30)),
        ratePct: Math.min(100, Math.max(0, parseNum(get(raw, 'ratePct'), 0))),
        glAccount: (get(raw, 'glAccount') || '2000-AP').slice(0, 40),
        status,
      };
    }

    const dupKey = uniqueCode.toLowerCase();
    if (seenInFile.has(dupKey)) {
      results.push({
        rowNum,
        uniqueCode,
        label,
        status: 'skip',
        message: 'Duplicate code inside this file',
      });
      return;
    }
    seenInFile.add(dupKey);

    if (existingId) {
      if (duplicateMode === 'update') {
        results.push({
          rowNum,
          uniqueCode,
          label,
          status: 'update',
          message: 'Matches existing record — will update',
          existingId,
          payload,
        });
      } else {
        results.push({
          rowNum,
          uniqueCode,
          label,
          status: 'skip',
          message: 'Already exists — will skip',
          existingId,
        });
      }
      return;
    }

    results.push({
      rowNum,
      uniqueCode,
      label,
      status: 'create',
      message: 'Ready to import',
      payload,
    });
  });

  return results;
}
