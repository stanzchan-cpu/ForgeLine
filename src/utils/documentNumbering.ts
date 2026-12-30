import type {
  DocumentDateFormat,
  DocumentResetPolicy,
  DocumentSeparator,
  DocumentSequence,
  DocumentSequenceType,
} from '../types/erp';

export interface DocumentSequenceMeta {
  docType: DocumentSequenceType;
  label: string;
  group: 'Transactions' | 'Master Registries';
  moduleLabel: string;
  maxFieldLength: number;
  defaultAlphaPrefix: string;
  defaultPrefix: string;
  defaultSeparator: DocumentSeparator;
  defaultDateFormat: DocumentDateFormat;
  defaultPadding: number;
  defaultNextNumber: number;
  defaultSuffix: string;
  defaultResetPolicy: DocumentResetPolicy;
}

export const DOCUMENT_SEQUENCE_DEFS: DocumentSequenceMeta[] = [
  {
    docType: 'salesOrder',
    label: 'Sales Order / Quotation',
    group: 'Transactions',
    moduleLabel: 'Sales',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'SO',
    defaultSeparator: '-',
    defaultDateFormat: 'YYYY',
    defaultPadding: 3,
    defaultNextNumber: 101,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'workOrder',
    label: 'Production Work Order',
    group: 'Transactions',
    moduleLabel: 'Planning',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'WO',
    defaultSeparator: '-',
    defaultDateFormat: 'YYYY',
    defaultPadding: 3,
    defaultNextNumber: 301,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'purchaseRequisition',
    label: 'Purchase Requisition (PR)',
    group: 'Transactions',
    moduleLabel: 'Planning',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'PR',
    defaultSeparator: '-',
    defaultDateFormat: 'YYYY',
    defaultPadding: 3,
    defaultNextNumber: 201,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'purchaseOrder',
    label: 'Purchase Order',
    group: 'Transactions',
    moduleLabel: 'Purchasing',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'PO',
    defaultSeparator: '-',
    defaultDateFormat: 'YYYY',
    defaultPadding: 3,
    defaultNextNumber: 401,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'shipment',
    label: 'Delivery Order / Shipment',
    group: 'Transactions',
    moduleLabel: 'Logistics',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'DO',
    defaultSeparator: '-',
    defaultDateFormat: 'YYYY',
    defaultPadding: 3,
    defaultNextNumber: 501,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'invoice',
    label: 'AR Invoice',
    group: 'Transactions',
    moduleLabel: 'Finance',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'INV',
    defaultSeparator: '-',
    defaultDateFormat: 'YYYY',
    defaultPadding: 3,
    defaultNextNumber: 601,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'customer',
    label: 'Customer Code',
    group: 'Master Registries',
    moduleLabel: 'Sales',
    maxFieldLength: 32,
    defaultAlphaPrefix: '',
    defaultPrefix: 'CUST',
    defaultSeparator: '-',
    defaultDateFormat: 'NONE',
    defaultPadding: 4,
    defaultNextNumber: 1001,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'vendor',
    label: 'Vendor Code',
    group: 'Master Registries',
    moduleLabel: 'Purchasing',
    maxFieldLength: 32,
    defaultAlphaPrefix: '',
    defaultPrefix: 'VEND',
    defaultSeparator: '-',
    defaultDateFormat: 'NONE',
    defaultPadding: 4,
    defaultNextNumber: 2001,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'workCenter',
    label: 'Work Center Code',
    group: 'Master Registries',
    moduleLabel: 'Planning',
    maxFieldLength: 32,
    defaultAlphaPrefix: '',
    defaultPrefix: 'WC',
    defaultSeparator: '-',
    defaultDateFormat: 'NONE',
    defaultPadding: 2,
    defaultNextNumber: 1,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'shift',
    label: 'Shift Schedule Code',
    group: 'Master Registries',
    moduleLabel: 'Production',
    maxFieldLength: 32,
    defaultAlphaPrefix: '',
    defaultPrefix: 'SHF',
    defaultSeparator: '-',
    defaultDateFormat: 'NONE',
    defaultPadding: 2,
    defaultNextNumber: 1,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
  {
    docType: 'inventory',
    label: 'Inventory Item SKU',
    group: 'Master Registries',
    moduleLabel: 'Logistics',
    maxFieldLength: 40,
    defaultAlphaPrefix: '',
    defaultPrefix: 'RM-MAT',
    defaultSeparator: '-',
    defaultDateFormat: 'NONE',
    defaultPadding: 3,
    defaultNextNumber: 100,
    defaultSuffix: '',
    defaultResetPolicy: 'never',
  },
];

export const DOCUMENT_SEQUENCE_MAP: Record<DocumentSequenceType, DocumentSequenceMeta> =
  DOCUMENT_SEQUENCE_DEFS.reduce(
    (acc, def) => {
      acc[def.docType] = def;
      return acc;
    },
    {} as Record<DocumentSequenceType, DocumentSequenceMeta>,
  );

export const DOCUMENT_SEPARATOR_OPTIONS: { value: DocumentSeparator; label: string }[] = [
  { value: '-', label: 'Hyphen ( - )' },
  { value: '/', label: 'Slash ( / )' },
  { value: '_', label: 'Underscore ( _ )' },
  { value: '', label: 'None (joined)' },
];

export const DOCUMENT_DATE_FORMAT_OPTIONS: { value: DocumentDateFormat; label: string }[] = [
  { value: 'NONE', label: 'No Date' },
  { value: 'YYYY', label: 'Year (YYYY)' },
  { value: 'YY', label: 'Short Year (YY)' },
  { value: 'YYYYMM', label: 'Year + Month (YYYYMM)' },
  { value: 'YYMM', label: 'Short Year + Month (YYMM)' },
];

export const DOCUMENT_RESET_OPTIONS: { value: DocumentResetPolicy; label: string }[] = [
  { value: 'never', label: 'Continuous (Never reset)' },
  { value: 'yearly', label: 'Reset every Year' },
  { value: 'monthly', label: 'Reset every Month' },
];

export function sanitizeCodeToken(raw: string, maxLen: number): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\-_/]/g, '')
    .slice(0, maxLen);
}

export function getSequenceDocId(companyId: string | null | undefined, docType: DocumentSequenceType): string {
  const safeCo = (companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'default';
  return `seq-${safeCo}__${docType}`;
}

export function getDateToken(dateFormat: DocumentDateFormat, date = new Date()): string {
  const yyyy = String(date.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  switch (dateFormat) {
    case 'YYYY':
      return yyyy;
    case 'YY':
      return yy;
    case 'YYYYMM':
      return `${yyyy}${mm}`;
    case 'YYMM':
      return `${yy}${mm}`;
    default:
      return '';
  }
}

export function getResetPeriodKey(resetPolicy: DocumentResetPolicy, date = new Date()): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  if (resetPolicy === 'yearly') return yyyy;
  if (resetPolicy === 'monthly') return `${yyyy}${mm}`;
  return '';
}

export function buildDefaultSequenceConfig(
  docType: DocumentSequenceType,
  companyId: string,
): Omit<DocumentSequence, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> {
  const def = DOCUMENT_SEQUENCE_MAP[docType];
  return {
    companyId,
    docType,
    alphaPrefix: def.defaultAlphaPrefix,
    prefix: def.defaultPrefix,
    separator: def.defaultSeparator,
    dateFormat: def.defaultDateFormat,
    padding: def.defaultPadding,
    nextNumber: def.defaultNextNumber,
    suffix: def.defaultSuffix,
    resetPolicy: def.defaultResetPolicy,
    lastPeriod: getResetPeriodKey(def.defaultResetPolicy),
    enabled: true,
  };
}

export type SequenceFormatInput = Pick<
  DocumentSequence,
  'docType' | 'alphaPrefix' | 'prefix' | 'separator' | 'dateFormat' | 'padding' | 'nextNumber' | 'suffix' | 'resetPolicy' | 'lastPeriod'
>;

export function resolveEffectiveCounter(
  config: Pick<SequenceFormatInput, 'nextNumber' | 'resetPolicy' | 'lastPeriod'>,
  date = new Date(),
): { counter: number; periodKey: string; didReset: boolean } {
  const periodKey = getResetPeriodKey(config.resetPolicy, date);
  const currentNum = Math.max(1, Math.floor(Number(config.nextNumber) || 1));
  if (config.resetPolicy !== 'never' && config.lastPeriod !== periodKey) {
    return { counter: 1, periodKey, didReset: true };
  }
  return { counter: currentNum, periodKey, didReset: false };
}

export function formatDocumentNumber(
  config: SequenceFormatInput,
  overrideNumber?: number,
  date = new Date(),
): string {
  const def = DOCUMENT_SEQUENCE_MAP[config.docType];
  const sep = config.separator ?? '-';
  const padding = Math.min(8, Math.max(1, Math.floor(Number(config.padding) || 1)));
  const num =
    overrideNumber !== undefined
      ? Math.max(1, Math.floor(overrideNumber))
      : resolveEffectiveCounter(config, date).counter;
  const numStr = String(num).padStart(padding, '0');

  const parts: string[] = [];
  const alpha = sanitizeCodeToken(config.alphaPrefix || '', 12);
  const prefix = sanitizeCodeToken(config.prefix || '', 16);
  const dateTok = getDateToken(config.dateFormat, date);
  const suffix = sanitizeCodeToken(config.suffix || '', 12);

  if (alpha) parts.push(alpha);
  if (prefix) parts.push(prefix);
  if (dateTok) parts.push(dateTok);
  parts.push(numStr);
  if (suffix) parts.push(suffix);

  return parts.join(sep).slice(0, def.maxFieldLength);
}

export function computeRawFormattedLength(config: SequenceFormatInput, date = new Date()): number {
  const sep = config.separator ?? '-';
  const padding = Math.min(8, Math.max(1, Math.floor(Number(config.padding) || 1)));
  const num = resolveEffectiveCounter(config, date).counter;
  const numStr = String(num).padStart(padding, '0');

  const parts: string[] = [];
  const alpha = sanitizeCodeToken(config.alphaPrefix || '', 12);
  const prefix = sanitizeCodeToken(config.prefix || '', 16);
  const dateTok = getDateToken(config.dateFormat, date);
  const suffix = sanitizeCodeToken(config.suffix || '', 12);

  if (alpha) parts.push(alpha);
  if (prefix) parts.push(prefix);
  if (dateTok) parts.push(dateTok);
  parts.push(numStr);
  if (suffix) parts.push(suffix);

  return parts.join(sep).length;
}

export function computeFallbackNextNumber(
  docType: DocumentSequenceType,
  existingNumbers: string[],
  companyId = 'default',
): string {
  const base = buildDefaultSequenceConfig(docType, companyId);
  let maxFound = base.nextNumber - 1;
  for (const val of existingNumbers) {
    const match = val.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n >= base.nextNumber && n > maxFound) {
        maxFound = n;
      }
    }
  }
  return formatDocumentNumber(base, maxFound + 1);
}
