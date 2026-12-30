import * as XLSX from 'xlsx';
import {
  getBuyItemCategory,
  getPoLines,
  getPrLines,
  getSimpleItemCategory,
  isBuyItemType,
  resolveSalesOrderCurrency,
  type AuditLogEntry,
  type BOMItem,
  type Customer,
  type CustomsDeclaration,
  type FinanceTerm,
  type InventoryItem,
  type Invoice,
  type MaterialPriceQuote,
  type PurchaseOrder,
  type PurchaseRequisition,
  type SalesOrder,
  type Shift,
  type Shipment,
  type Vendor,
  type WorkCenter,
  type WorkOrder,
} from '../types/erp';
import { inferItemType } from './bomTree';
import { downloadCsv } from './exportCsv';

export type ReportDatasetKey =
  | 'salesOrders'
  | 'customers'
  | 'purchaseRequisitions'
  | 'prLines'
  | 'purchaseOrders'
  | 'poLines'
  | 'vendors'
  | 'materialPrices'
  | 'itemsBoms'
  | 'workOrders'
  | 'workCenters'
  | 'shifts'
  | 'inventory'
  | 'shipments'
  | 'customs'
  | 'invoices'
  | 'financeTerms'
  | 'auditLogs';

export type ReportColumnType = 'text' | 'number' | 'currency' | 'date';

export interface ReportColumnDef {
  key: string;
  label: string;
  type: ReportColumnType;
  defaultVisible: boolean;
  groupable?: boolean;
  summable?: boolean;
}

export interface ReportDatasetDef {
  key: ReportDatasetKey;
  group: string;
  label: string;
  description: string;
  dateField?: string;
  statusField?: string;
  divisionField?: string;
  columns: ReportColumnDef[];
}

export type ReportRow = Record<string, string | number>;

export const REPORT_DATASETS: ReportDatasetDef[] = [
  {
    key: 'salesOrders',
    group: 'Sales',
    label: 'Sales Orders & Quotations',
    description: 'Order book, customer commitments, delivery dates, and values.',
    dateField: 'deliveryDate',
    statusField: 'status',
    divisionField: 'division',
    columns: [
      { key: 'orderNumber', label: 'Order No', type: 'text', defaultVisible: true },
      { key: 'customerName', label: 'Customer', type: 'text', defaultVisible: true, groupable: true },
      { key: 'itemCode', label: 'Item Code', type: 'text', defaultVisible: true },
      { key: 'partName', label: 'Description', type: 'text', defaultVisible: true },
      { key: 'division', label: 'Division', type: 'text', defaultVisible: true, groupable: true },
      { key: 'quantity', label: 'Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'unitPrice', label: 'Unit Price', type: 'currency', defaultVisible: false },
      { key: 'totalAmount', label: 'Total Amount', type: 'currency', defaultVisible: true, summable: true },
      { key: 'currency', label: 'Currency', type: 'text', defaultVisible: true, groupable: true },
      { key: 'deliveryDate', label: 'Delivery Date', type: 'date', defaultVisible: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
      { key: 'notes', label: 'Notes', type: 'text', defaultVisible: false },
    ],
  },
  {
    key: 'customers',
    group: 'Sales',
    label: 'Customers Master',
    description: 'Customer accounts, contacts, credit limits, and approval status.',
    statusField: 'status',
    divisionField: 'divisionFocus',
    columns: [
      { key: 'code', label: 'Code', type: 'text', defaultVisible: true },
      { key: 'companyName', label: 'Company', type: 'text', defaultVisible: true },
      { key: 'contactPerson', label: 'Contact', type: 'text', defaultVisible: true },
      { key: 'email', label: 'Email', type: 'text', defaultVisible: true },
      { key: 'phone', label: 'Phone', type: 'text', defaultVisible: false },
      { key: 'city', label: 'City', type: 'text', defaultVisible: true, groupable: true },
      { key: 'divisionFocus', label: 'Division', type: 'text', defaultVisible: true, groupable: true },
      { key: 'paymentTerms', label: 'Terms', type: 'text', defaultVisible: true, groupable: true },
      { key: 'creditLimit', label: 'Credit Limit', type: 'currency', defaultVisible: true, summable: true },
      { key: 'currency', label: 'Currency', type: 'text', defaultVisible: true, groupable: true },
      { key: 'approvalStatus', label: 'Approval', type: 'text', defaultVisible: false, groupable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'purchaseRequisitions',
    group: 'Requests & Purchasing',
    label: 'Purchase Requisitions (Summary)',
    description: 'PR headers, requesters, required dates, urgency, and PO conversion status.',
    dateField: 'requiredDate',
    statusField: 'status',
    columns: [
      { key: 'prNumber', label: 'PR Number', type: 'text', defaultVisible: true },
      { key: 'requestedBy', label: 'Requested By', type: 'text', defaultVisible: true, groupable: true },
      { key: 'lineCount', label: 'Lines', type: 'number', defaultVisible: true, summable: true },
      { key: 'itemCode', label: 'Primary Code', type: 'text', defaultVisible: true },
      { key: 'materialName', label: 'Description Summary', type: 'text', defaultVisible: true },
      { key: 'preferredVendorName', label: 'Preferred Vendor', type: 'text', defaultVisible: true, groupable: true },
      { key: 'requiredDate', label: 'Required Date', type: 'date', defaultVisible: true },
      { key: 'suggestedOrderByDate', label: 'Order By Date', type: 'date', defaultVisible: false },
      { key: 'estimatedTotal', label: 'Est. Total', type: 'currency', defaultVisible: true, summable: true },
      { key: 'currency', label: 'Currency', type: 'text', defaultVisible: true, groupable: true },
      { key: 'isUrgent', label: 'Urgent', type: 'text', defaultVisible: false, groupable: true },
      { key: 'convertedPoNumber', label: 'Converted PO', type: 'text', defaultVisible: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
      { key: 'notes', label: 'Notes', type: 'text', defaultVisible: false },
    ],
  },
  {
    key: 'prLines',
    group: 'Requests & Purchasing',
    label: 'Purchase Requisition Lines (Detailed)',
    description: 'Line-by-line PR breakdown including color, variant, brand, model, and specs.',
    dateField: 'requiredDate',
    statusField: 'status',
    columns: [
      { key: 'prNumber', label: 'PR Number', type: 'text', defaultVisible: true, groupable: true },
      { key: 'lineNo', label: 'Line #', type: 'number', defaultVisible: true },
      { key: 'requestedBy', label: 'Requested By', type: 'text', defaultVisible: true, groupable: true },
      { key: 'itemCode', label: 'Item Code', type: 'text', defaultVisible: true, groupable: true },
      { key: 'materialName', label: 'Description', type: 'text', defaultVisible: true },
      { key: 'spec', label: 'Variant / Model / Spec', type: 'text', defaultVisible: true },
      { key: 'suggestedOrderQty', label: 'Order Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'uom', label: 'UOM', type: 'text', defaultVisible: true },
      { key: 'estimatedUnitPrice', label: 'Est. Unit Price', type: 'currency', defaultVisible: true },
      { key: 'lineTotal', label: 'Line Total', type: 'currency', defaultVisible: true, summable: true },
      { key: 'currency', label: 'Currency', type: 'text', defaultVisible: false, groupable: true },
      { key: 'requiredDate', label: 'Required Date', type: 'date', defaultVisible: true },
      { key: 'status', label: 'PR Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'purchaseOrders',
    group: 'Requests & Purchasing',
    label: 'Purchase Orders (Summary)',
    description: 'PO spend, suppliers, expected delivery, approvals, and receiving status.',
    dateField: 'expectedDate',
    statusField: 'status',
    columns: [
      { key: 'poNumber', label: 'PO Number', type: 'text', defaultVisible: true },
      { key: 'vendorName', label: 'Vendor', type: 'text', defaultVisible: true, groupable: true },
      { key: 'lineCount', label: 'Lines', type: 'number', defaultVisible: true, summable: true },
      { key: 'materialDesc', label: 'Description Summary', type: 'text', defaultVisible: true },
      { key: 'sourcePrNumber', label: 'Source PR', type: 'text', defaultVisible: false },
      { key: 'expectedDate', label: 'Expected Date', type: 'date', defaultVisible: true },
      { key: 'receivedDate', label: 'Received Date', type: 'date', defaultVisible: true },
      { key: 'earlyDelivery', label: 'Early Delivery', type: 'text', defaultVisible: false, groupable: true },
      { key: 'totalAmount', label: 'Total Amount', type: 'currency', defaultVisible: true, summable: true },
      { key: 'currency', label: 'Currency', type: 'text', defaultVisible: true, groupable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
      { key: 'grnRef', label: 'GRN / DO Ref', type: 'text', defaultVisible: false },
    ],
  },
  {
    key: 'poLines',
    group: 'Requests & Purchasing',
    label: 'Purchase Order Lines (Detailed)',
    description: 'Line-level PO quantities, specs, received quantities, and outstanding balances.',
    dateField: 'expectedDate',
    statusField: 'status',
    columns: [
      { key: 'poNumber', label: 'PO Number', type: 'text', defaultVisible: true, groupable: true },
      { key: 'lineNo', label: 'Line #', type: 'number', defaultVisible: true },
      { key: 'vendorName', label: 'Vendor', type: 'text', defaultVisible: true, groupable: true },
      { key: 'itemCode', label: 'Item Code', type: 'text', defaultVisible: true, groupable: true },
      { key: 'materialDesc', label: 'Description', type: 'text', defaultVisible: true },
      { key: 'spec', label: 'Variant / Model / Spec', type: 'text', defaultVisible: true },
      { key: 'quantity', label: 'Ordered Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'receivedQty', label: 'Received Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'openQty', label: 'Open Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'uom', label: 'UOM', type: 'text', defaultVisible: true },
      { key: 'unitPrice', label: 'Unit Price', type: 'currency', defaultVisible: true },
      { key: 'lineTotal', label: 'Line Total', type: 'currency', defaultVisible: true, summable: true },
      { key: 'expectedDate', label: 'Expected Date', type: 'date', defaultVisible: false },
      { key: 'status', label: 'PO Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'vendors',
    group: 'Requests & Purchasing',
    label: 'Vendors Master',
    description: 'Supplier directory, categories, payment terms, lead times, and ratings.',
    statusField: 'status',
    columns: [
      { key: 'code', label: 'Code', type: 'text', defaultVisible: true },
      { key: 'companyName', label: 'Company', type: 'text', defaultVisible: true },
      { key: 'category', label: 'Category', type: 'text', defaultVisible: true, groupable: true },
      { key: 'contactPerson', label: 'Contact', type: 'text', defaultVisible: true },
      { key: 'email', label: 'Email', type: 'text', defaultVisible: true },
      { key: 'phone', label: 'Phone', type: 'text', defaultVisible: false },
      { key: 'paymentTerms', label: 'Terms', type: 'text', defaultVisible: true, groupable: true },
      { key: 'leadTimeDays', label: 'Lead Time (d)', type: 'number', defaultVisible: true },
      { key: 'rating', label: 'Rating', type: 'number', defaultVisible: true },
      { key: 'approvalStatus', label: 'Approval', type: 'text', defaultVisible: false, groupable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'materialPrices',
    group: 'Requests & Purchasing',
    label: 'Material Sourcing & Prices',
    description: 'Supplier quotes, MOQ, lead times, and effective pricing.',
    statusField: 'status',
    columns: [
      { key: 'materialCode', label: 'Material Code', type: 'text', defaultVisible: true, groupable: true },
      { key: 'materialName', label: 'Material Name', type: 'text', defaultVisible: true },
      { key: 'vendorName', label: 'Vendor', type: 'text', defaultVisible: true, groupable: true },
      { key: 'quoteRef', label: 'Quote Ref', type: 'text', defaultVisible: true },
      { key: 'unitPrice', label: 'Unit Price', type: 'currency', defaultVisible: true },
      { key: 'currency', label: 'Currency', type: 'text', defaultVisible: true, groupable: true },
      { key: 'uom', label: 'UOM', type: 'text', defaultVisible: true },
      { key: 'moq', label: 'MOQ', type: 'number', defaultVisible: true },
      { key: 'leadTimeDays', label: 'Lead Time (d)', type: 'number', defaultVisible: true },
      { key: 'validUntil', label: 'Valid Until', type: 'date', defaultVisible: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'itemsBoms',
    group: 'Engineering',
    label: 'Items & BOM Registry',
    description: 'End Products, Half-Finished items, Production Materials, Consumables, and Fixed Assets.',
    statusField: 'status',
    divisionField: 'division',
    columns: [
      { key: 'itemCode', label: 'Item Code', type: 'text', defaultVisible: true },
      { key: 'partName', label: 'Item Name', type: 'text', defaultVisible: true },
      { key: 'category', label: 'Category', type: 'text', defaultVisible: true, groupable: true },
      { key: 'buyCategory', label: 'Buy Type', type: 'text', defaultVisible: true, groupable: true },
      { key: 'division', label: 'Division', type: 'text', defaultVisible: true, groupable: true },
      { key: 'material', label: 'Material', type: 'text', defaultVisible: false },
      { key: 'revision', label: 'Revision', type: 'text', defaultVisible: false },
      { key: 'unitCost', label: 'Unit Cost', type: 'currency', defaultVisible: true, summable: true },
      { key: 'sellingPrice', label: 'Selling Price', type: 'currency', defaultVisible: true, summable: true },
      { key: 'leadTimeDays', label: 'Lead Time (d)', type: 'number', defaultVisible: true },
      { key: 'componentsCount', label: 'Components', type: 'number', defaultVisible: false, summable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'workOrders',
    group: 'Planning & Production',
    label: 'Work Orders',
    description: 'Production orders, progress, assigned work centers, and due dates.',
    dateField: 'dueDate',
    statusField: 'status',
    divisionField: 'division',
    columns: [
      { key: 'woNumber', label: 'WO Number', type: 'text', defaultVisible: true },
      { key: 'salesOrderNumber', label: 'SO Ref', type: 'text', defaultVisible: true },
      { key: 'itemCode', label: 'Item Code', type: 'text', defaultVisible: true },
      { key: 'partName', label: 'Part Name', type: 'text', defaultVisible: true },
      { key: 'division', label: 'Division', type: 'text', defaultVisible: true, groupable: true },
      { key: 'workCenter', label: 'Work Center', type: 'text', defaultVisible: true, groupable: true },
      { key: 'quantity', label: 'Planned Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'completedQty', label: 'Completed Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'dueDate', label: 'Due Date', type: 'date', defaultVisible: true },
      { key: 'priority', label: 'Priority', type: 'text', defaultVisible: true, groupable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'workCenters',
    group: 'Planning & Production',
    label: 'Work Centers Master',
    description: 'Machines, hourly rates, daily capacity hours, and operational status.',
    statusField: 'status',
    divisionField: 'division',
    columns: [
      { key: 'code', label: 'Code', type: 'text', defaultVisible: true },
      { key: 'name', label: 'Name', type: 'text', defaultVisible: true },
      { key: 'division', label: 'Division', type: 'text', defaultVisible: true, groupable: true },
      { key: 'machineType', label: 'Machine Type', type: 'text', defaultVisible: true, groupable: true },
      { key: 'hourlyRate', label: 'Hourly Rate', type: 'currency', defaultVisible: true },
      { key: 'dailyCapacityHrs', label: 'Daily Capacity (h)', type: 'number', defaultVisible: true, summable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'shifts',
    group: 'Planning & Production',
    label: 'Shift Schedules',
    description: 'Production shifts, supervisor coverage, headcount, and status.',
    statusField: 'status',
    columns: [
      { key: 'code', label: 'Code', type: 'text', defaultVisible: true },
      { key: 'name', label: 'Shift Name', type: 'text', defaultVisible: true },
      { key: 'startTime', label: 'Start', type: 'text', defaultVisible: true },
      { key: 'endTime', label: 'End', type: 'text', defaultVisible: true },
      { key: 'supervisor', label: 'Supervisor', type: 'text', defaultVisible: true },
      { key: 'headcount', label: 'Headcount', type: 'number', defaultVisible: true, summable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'inventory',
    group: 'Logistics & Warehouse',
    label: 'Inventory Stock & Valuation',
    description: 'On-hand, reserved, available quantities, reorder points, and stock value.',
    statusField: 'status',
    divisionField: 'division',
    columns: [
      { key: 'sku', label: 'SKU', type: 'text', defaultVisible: true },
      { key: 'itemName', label: 'Item Name', type: 'text', defaultVisible: true },
      { key: 'category', label: 'Category', type: 'text', defaultVisible: true, groupable: true },
      { key: 'warehouseBin', label: 'Bin', type: 'text', defaultVisible: true, groupable: true },
      { key: 'division', label: 'Division', type: 'text', defaultVisible: true, groupable: true },
      { key: 'onHandQty', label: 'On Hand', type: 'number', defaultVisible: true, summable: true },
      { key: 'reservedQty', label: 'Reserved', type: 'number', defaultVisible: true, summable: true },
      { key: 'availableQty', label: 'Available', type: 'number', defaultVisible: true, summable: true },
      { key: 'reorderPoint', label: 'Reorder Pt', type: 'number', defaultVisible: false },
      { key: 'unitCost', label: 'Unit Cost', type: 'currency', defaultVisible: true },
      { key: 'stockValue', label: 'Stock Value', type: 'currency', defaultVisible: true, summable: true },
      { key: 'uom', label: 'UOM', type: 'text', defaultVisible: false },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'shipments',
    group: 'Logistics & Warehouse',
    label: 'Shipments & Delivery Orders',
    description: 'Outbound dispatches, carriers, tracking references, and ship dates.',
    dateField: 'shipDate',
    statusField: 'status',
    columns: [
      { key: 'doNumber', label: 'DO Number', type: 'text', defaultVisible: true },
      { key: 'salesOrderNumber', label: 'SO Ref', type: 'text', defaultVisible: true },
      { key: 'customerName', label: 'Customer', type: 'text', defaultVisible: true, groupable: true },
      { key: 'carrier', label: 'Carrier', type: 'text', defaultVisible: true, groupable: true },
      { key: 'trackingRef', label: 'Tracking Ref', type: 'text', defaultVisible: true },
      { key: 'shipDate', label: 'Ship Date', type: 'date', defaultVisible: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'customs',
    group: 'Logistics & Warehouse',
    label: 'Kastam & LMW Declarations',
    description: 'K1, K2, K8, K9, and Scrap declarations with MYR values and tax exemptions.',
    dateField: 'declarationDate',
    statusField: 'status',
    columns: [
      { key: 'formType', label: 'Form Type', type: 'text', defaultVisible: true, groupable: true },
      { key: 'formNo', label: 'Form No', type: 'text', defaultVisible: true },
      { key: 'declarationDate', label: 'Date', type: 'date', defaultVisible: true },
      { key: 'referenceNo', label: 'Ref No', type: 'text', defaultVisible: true },
      { key: 'partyName', label: 'Party', type: 'text', defaultVisible: true, groupable: true },
      { key: 'hsCode', label: 'HS Code', type: 'text', defaultVisible: true },
      { key: 'itemCode', label: 'Item Code', type: 'text', defaultVisible: false },
      { key: 'quantity', label: 'Qty', type: 'number', defaultVisible: true, summable: true },
      { key: 'myrValue', label: 'MYR Value', type: 'currency', defaultVisible: true, summable: true },
      { key: 'taxExemptedMyr', label: 'Tax Exempted (MYR)', type: 'currency', defaultVisible: true, summable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'invoices',
    group: 'Finance',
    label: 'AR Invoices & Collections',
    description: 'Invoiced amounts, paid amounts, outstanding balances, and due dates.',
    dateField: 'dueDate',
    statusField: 'status',
    columns: [
      { key: 'invoiceNumber', label: 'Invoice No', type: 'text', defaultVisible: true },
      { key: 'salesOrderNumber', label: 'SO Ref', type: 'text', defaultVisible: true },
      { key: 'customerName', label: 'Customer', type: 'text', defaultVisible: true, groupable: true },
      { key: 'issueDate', label: 'Issue Date', type: 'date', defaultVisible: false },
      { key: 'dueDate', label: 'Due Date', type: 'date', defaultVisible: true },
      { key: 'totalAmount', label: 'Total Billed', type: 'currency', defaultVisible: true, summable: true },
      { key: 'paidAmount', label: 'Paid', type: 'currency', defaultVisible: true, summable: true },
      { key: 'balanceDue', label: 'Balance Due', type: 'currency', defaultVisible: true, summable: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'financeTerms',
    group: 'Finance',
    label: 'Terms, Tax & Cost Centers',
    description: 'Payment terms, tax rates, GL accounts, and status.',
    statusField: 'status',
    columns: [
      { key: 'code', label: 'Code', type: 'text', defaultVisible: true },
      { key: 'name', label: 'Name', type: 'text', defaultVisible: true },
      { key: 'termType', label: 'Type', type: 'text', defaultVisible: true, groupable: true },
      { key: 'netDays', label: 'Net Days', type: 'number', defaultVisible: true },
      { key: 'ratePct', label: 'Rate %', type: 'number', defaultVisible: true },
      { key: 'glAccount', label: 'GL Account', type: 'text', defaultVisible: true },
      { key: 'status', label: 'Status', type: 'text', defaultVisible: true, groupable: true },
    ],
  },
  {
    key: 'auditLogs',
    group: 'Administration',
    label: 'Audit Trail Log',
    description: 'Immutable record change history, actors, actions, and summaries.',
    statusField: 'action',
    columns: [
      { key: 'entityType', label: 'Module / Entity', type: 'text', defaultVisible: true, groupable: true },
      { key: 'action', label: 'Action', type: 'text', defaultVisible: true, groupable: true },
      { key: 'recordLabel', label: 'Record', type: 'text', defaultVisible: true },
      { key: 'actorName', label: 'Actor', type: 'text', defaultVisible: true, groupable: true },
      { key: 'actorRole', label: 'Role', type: 'text', defaultVisible: false, groupable: true },
      { key: 'summary', label: 'Summary', type: 'text', defaultVisible: true },
      { key: 'createdAt', label: 'Timestamp', type: 'date', defaultVisible: true },
    ],
  },
];

export function formatReportTimestamp(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 19).replace('T', ' ');
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const sec = Number((value as { seconds?: number }).seconds);
    if (Number.isFinite(sec)) return new Date(sec * 1000).toISOString().slice(0, 19).replace('T', ' ');
  }
  return '';
}

export interface ReportDataBundle {
  salesOrders: SalesOrder[];
  customers: Customer[];
  purchaseRequisitions: PurchaseRequisition[];
  purchaseOrders: PurchaseOrder[];
  vendors: Vendor[];
  materialPrices: MaterialPriceQuote[];
  boms: BOMItem[];
  workOrders: WorkOrder[];
  workCenters: WorkCenter[];
  shifts: Shift[];
  inventory: InventoryItem[];
  shipments: Shipment[];
  customsDeclarations: CustomsDeclaration[];
  invoices: Invoice[];
  financeTerms: FinanceTerm[];
  auditLogs: AuditLogEntry[];
  defaultCurrency: string;
  currentUid?: string;
  canSeeAllPrs: boolean;
}

export function buildReportRows(key: ReportDatasetKey, data: ReportDataBundle): ReportRow[] {
  const cur = data.defaultCurrency || 'USD';
  switch (key) {
    case 'salesOrders':
      return data.salesOrders.map((s) => ({
        orderNumber: s.orderNumber,
        customerName: s.customerName,
        itemCode: s.itemCode,
        partName: s.partName,
        division: s.division,
        quantity: Number(s.quantity) || 0,
        unitPrice: Number(s.unitPrice) || 0,
        totalAmount: Number(s.totalAmount) || 0,
        currency: resolveSalesOrderCurrency(s, data.customers),
        deliveryDate: s.deliveryDate || '',
        status: s.status,
        notes: s.notes || '',
      }));
    case 'customers':
      return data.customers.map((c) => ({
        code: c.code,
        companyName: c.companyName,
        contactPerson: c.contactPerson,
        email: c.email,
        phone: c.phone,
        city: c.city,
        divisionFocus: c.divisionFocus,
        paymentTerms: c.paymentTerms,
        creditLimit: Number(c.creditLimit) || 0,
        currency: c.currency,
        approvalStatus: c.approvalStatus || 'Approved',
        status: c.status,
      }));
    case 'purchaseRequisitions': {
      const prs = data.canSeeAllPrs
        ? data.purchaseRequisitions
        : data.purchaseRequisitions.filter((p) => p.ownerId === data.currentUid);
      return prs.map((p) => ({
        prNumber: p.prNumber,
        requestedBy: p.requestedBy || '',
        lineCount: getPrLines(p).length,
        itemCode: p.itemCode,
        materialName: p.materialName,
        preferredVendorName: p.preferredVendorName || 'Unassigned',
        requiredDate: p.requiredDate || '',
        suggestedOrderByDate: p.suggestedOrderByDate || '',
        estimatedTotal: Number(p.estimatedTotal) || 0,
        currency: p.currency || cur,
        isUrgent: p.isUrgent ? 'Yes' : 'No',
        convertedPoNumber: p.convertedPoNumber || '',
        status: p.status,
        notes: p.notes || '',
      }));
    }
    case 'prLines': {
      const prs = data.canSeeAllPrs
        ? data.purchaseRequisitions
        : data.purchaseRequisitions.filter((p) => p.ownerId === data.currentUid);
      const out: ReportRow[] = [];
      for (const p of prs) {
        for (const l of getPrLines(p)) {
          out.push({
            prNumber: p.prNumber,
            lineNo: l.lineNo,
            requestedBy: p.requestedBy || '',
            itemCode: l.itemCode,
            materialName: l.materialName,
            spec: l.notes || '',
            suggestedOrderQty: Number(l.suggestedOrderQty) || 0,
            uom: l.uom,
            estimatedUnitPrice: Number(l.estimatedUnitPrice) || 0,
            lineTotal: Number(l.lineTotal) || 0,
            currency: p.currency || cur,
            requiredDate: p.requiredDate || '',
            status: p.status,
          });
        }
      }
      return out;
    }
    case 'purchaseOrders':
      return data.purchaseOrders.map((p) => ({
        poNumber: p.poNumber,
        vendorName: p.vendorName,
        lineCount: getPoLines(p).length,
        materialDesc: p.materialDesc,
        sourcePrNumber: p.linkedPrNumber || '',
        expectedDate: p.expectedDate || '',
        receivedDate: p.receivedDate || '',
        earlyDelivery: p.earlyDelivery ? 'Yes' : 'No',
        totalAmount: Number(p.totalAmount) || 0,
        currency: p.currency || cur,
        status: p.status,
        grnRef: p.grnRef || '',
      }));
    case 'poLines': {
      const out: ReportRow[] = [];
      for (const p of data.purchaseOrders) {
        for (const l of getPoLines(p)) {
          const qty = Number(l.quantity) || 0;
          const rcv = Number(l.receivedQty) || 0;
          out.push({
            poNumber: p.poNumber,
            lineNo: l.lineNo,
            vendorName: p.vendorName,
            itemCode: l.itemCode || '',
            materialDesc: l.materialDesc,
            spec: l.notes || '',
            quantity: qty,
            receivedQty: rcv,
            openQty: Math.max(0, qty - rcv),
            uom: l.uom || '',
            unitPrice: Number(l.unitPrice) || 0,
            lineTotal: Number(l.lineTotal) || 0,
            expectedDate: p.expectedDate || '',
            status: p.status,
          });
        }
      }
      return out;
    }
    case 'vendors':
      return data.vendors.map((v) => ({
        code: v.code,
        companyName: v.companyName,
        category: v.category,
        contactPerson: v.contactPerson,
        email: v.email,
        phone: v.phone,
        paymentTerms: v.paymentTerms,
        leadTimeDays: Number(v.leadTimeDays) || 0,
        rating: Number(v.rating) || 0,
        approvalStatus: v.approvalStatus || 'Approved',
        status: v.status,
      }));
    case 'materialPrices':
      return data.materialPrices.map((m) => ({
        materialCode: m.materialCode,
        materialName: m.materialName,
        vendorName: m.vendorName,
        quoteRef: m.quoteRef,
        unitPrice: Number(m.unitPrice) || 0,
        currency: m.currency || cur,
        uom: m.uom,
        moq: Number(m.moq) || 0,
        leadTimeDays: Number(m.leadTimeDays) || 0,
        validUntil: m.validUntil || '',
        status: m.status,
      }));
    case 'itemsBoms':
      return data.boms.map((b) => {
        const type = inferItemType(b);
        return {
          itemCode: b.itemCode,
          partName: b.partName,
          category: getSimpleItemCategory(type),
          buyCategory: isBuyItemType(type) ? getBuyItemCategory(b) : '—',
          division: b.division,
          material: b.material || '',
          revision: b.revision || '',
          unitCost: Number(b.unitCost) || 0,
          sellingPrice: Number(b.sellingPrice) || 0,
          leadTimeDays: Number(b.leadTimeDays) || 0,
          componentsCount: Number(b.componentsCount) || 0,
          status: b.status,
        };
      });
    case 'workOrders':
      return data.workOrders.map((w) => ({
        woNumber: w.woNumber,
        salesOrderNumber: w.salesOrderNumber || '',
        itemCode: w.itemCode,
        partName: w.partName,
        division: w.division,
        workCenter: w.workCenter,
        quantity: Number(w.quantity) || 0,
        completedQty: Number(w.completedQty) || 0,
        dueDate: w.dueDate || '',
        priority: w.priority || 'Normal',
        status: w.status,
      }));
    case 'workCenters':
      return data.workCenters.map((wc) => ({
        code: wc.code,
        name: wc.name,
        division: wc.division,
        machineType: wc.machineType,
        hourlyRate: Number(wc.hourlyRate) || 0,
        dailyCapacityHrs: Number(wc.dailyCapacityHrs) || 0,
        status: wc.status,
      }));
    case 'shifts':
      return data.shifts.map((s) => ({
        code: s.code,
        name: s.name,
        startTime: s.startTime,
        endTime: s.endTime,
        supervisor: s.supervisor,
        headcount: Number(s.headcount) || 0,
        status: s.status,
      }));
    case 'inventory':
      return data.inventory.map((i) => {
        const onHand = Number(i.onHandQty) || 0;
        const reserved = Number(i.reservedQty) || 0;
        const unitCost = Number(i.unitCost) || 0;
        return {
          sku: i.sku,
          itemName: i.itemName,
          category: i.category,
          warehouseBin: i.warehouseBin,
          division: i.division,
          onHandQty: onHand,
          reservedQty: reserved,
          availableQty: Math.max(0, onHand - reserved),
          reorderPoint: Number(i.reorderPoint) || 0,
          unitCost,
          stockValue: Math.round(onHand * unitCost * 100) / 100,
          uom: i.uom,
          status: i.status,
        };
      });
    case 'shipments':
      return data.shipments.map((sh) => ({
        doNumber: sh.doNumber,
        salesOrderNumber: sh.salesOrderNumber,
        customerName: sh.customerName,
        carrier: sh.carrier,
        trackingRef: sh.trackingRef || '',
        shipDate: sh.shipDate || '',
        status: sh.status,
      }));
    case 'customs':
      return data.customsDeclarations.map((c) => ({
        formType: c.formType,
        formNo: c.formNo,
        declarationDate: c.declarationDate || '',
        referenceNo: c.referenceNo || '',
        partyName: c.partyName,
        hsCode: c.hsCode,
        itemCode: c.itemCode || '',
        quantity: Number(c.quantity) || 0,
        myrValue: Number(c.myrValue) || 0,
        taxExemptedMyr: Number(c.taxExemptedMyr) || 0,
        status: c.status,
      }));
    case 'invoices':
      return data.invoices.map((inv) => {
        const total = Number(inv.totalAmount) || 0;
        const paid = Number(inv.paidAmount) || 0;
        return {
          invoiceNumber: inv.invoiceNumber,
          salesOrderNumber: inv.salesOrderNumber,
          customerName: inv.customerName,
          issueDate: inv.invoiceDate || '',
          dueDate: inv.dueDate || '',
          totalAmount: total,
          paidAmount: paid,
          balanceDue: Math.max(0, Math.round((total - paid) * 100) / 100),
          status: inv.status,
        };
      });
    case 'financeTerms':
      return data.financeTerms.map((f) => ({
        code: f.code,
        name: f.name,
        termType: f.termType,
        netDays: Number(f.netDays) || 0,
        ratePct: Number(f.ratePct) || 0,
        glAccount: f.glAccount,
        status: f.status,
      }));
    case 'auditLogs':
      return data.auditLogs.map((a) => ({
        entityType: a.entityType,
        action: a.action,
        recordLabel: a.recordLabel,
        actorName: a.actorName,
        actorRole: a.actorRole,
        summary: a.summary,
        createdAt: formatReportTimestamp(a.createdAt),
      }));
  }
}

export function exportReportCsv(
  title: string,
  columns: ReportColumnDef[],
  rows: ReportRow[],
) {
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
  downloadCsv(
    `${safeName}.csv`,
    columns.map((c) => c.label),
    rows.map((r) => columns.map((c) => r[c.key] ?? '')),
  );
}

export function exportReportExcel(
  title: string,
  columns: ReportColumnDef[],
  rows: ReportRow[],
  showTotals: boolean,
) {
  const sheetRows: Record<string, string | number>[] = rows.map((r) => {
    const out: Record<string, string | number> = {};
    for (const c of columns) {
      out[c.label] = r[c.key] ?? '';
    }
    return out;
  });

  if (showTotals && rows.length > 0) {
    const totalRow: Record<string, string | number> = {};
    columns.forEach((c, idx) => {
      if (idx === 0) {
        totalRow[c.label] = `TOTAL (${rows.length} rows)`;
      } else if (c.summable) {
        totalRow[c.label] =
          Math.round(rows.reduce((sum, r) => sum + (Number(r[c.key]) || 0), 0) * 100) / 100;
      } else {
        totalRow[c.label] = '';
      }
    });
    sheetRows.push(totalRow);
  }

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  const sheetName = title.replace(/[\[\]*?:/\\]/g, '').slice(0, 31) || 'Report';
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
  XLSX.writeFile(wb, `${safeName}.xlsx`);
}
