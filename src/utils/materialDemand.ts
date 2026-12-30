import type {
  BOMItem,
  CompanyCurrency,
  InventoryItem,
  MaterialPriceQuote,
  PurchaseOrder,
  PurchaseRequisition,
  Vendor,
  WorkCenter,
  WorkOrder,
} from '../types/erp';
import { getPoLines, getPrLines } from '../types/erp';
import { buildBomTree, flattenMaterialRequirements } from './bomTree';
import { diffDaysIso, getTodayIsoDate } from './leadTimeCheck';

export type MaterialDemandUrgency = 'Overdue' | 'Order Today' | 'Due Soon' | 'Planned';

export interface MaterialDemandPromptRow {
  key: string;
  itemCode: string;
  materialName: string;
  uom: string;
  totalRequiredQty: number;
  onHandQty: number;
  reservedQty: number;
  freeStockBeforeOrder: number;
  shortageQty: number;
  openPrQty: number;
  openPoQty: number;
  netToRaiseQty: number;
  suggestedOrderQty: number;
  moq: number;
  requiredDate: string;
  leadTimeDays: number;
  suggestedOrderByDate: string;
  daysUntilOrderBy: number;
  urgency: MaterialDemandUrgency;
  earliestWoId: string;
  earliestWoNumber: string;
  earliestSoNumber: string;
  linkedWoNumbers: string[];
  preferredVendorId: string;
  preferredVendorName: string;
  preferredVendorEmail: string;
  estimatedUnitPrice: number;
  currency: CompanyCurrency;
  leadTimeSource: string;
}

export function subtractDaysIso(dateStr: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const baseMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(baseMs)) return dateStr;
  const target = new Date(baseMs - Math.max(0, Math.round(days)) * 24 * 60 * 60 * 1000);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
}

function pickBestQuote(
  itemCode: string,
  materialPrices: MaterialPriceQuote[],
): MaterialPriceQuote | undefined {
  const upper = itemCode.toUpperCase();
  const candidates = materialPrices.filter(
    (mp) => mp.materialCode.toUpperCase() === upper && mp.status !== 'Expired',
  );
  if (candidates.length === 0) return undefined;
  return (
    candidates.find((mp) => mp.isPreferred && mp.status === 'Awarded') ||
    candidates.find((mp) => mp.status === 'Awarded') ||
    candidates.find((mp) => mp.isPreferred) ||
    candidates.find((mp) => mp.status === 'Quoted') ||
    candidates[0]
  );
}

/**
 * Computes backward-scheduled material demand prompts across all active Work Orders.
 * Order-By Date = Earliest WO Required Date − Material Purchase Lead Time (days).
 * Subtracts free on-hand stock, pending PR quantities, and open PO quantities.
 */
export function computeMaterialDemandPrompts(params: {
  workOrders: WorkOrder[];
  boms: BOMItem[];
  inventory: InventoryItem[];
  materialPrices: MaterialPriceQuote[];
  vendors: Vendor[];
  workCenters: WorkCenter[];
  purchaseRequisitions: PurchaseRequisition[];
  purchaseOrders: PurchaseOrder[];
  defaultCurrency?: CompanyCurrency;
  todayIso?: string;
}): MaterialDemandPromptRow[] {
  const {
    workOrders,
    boms,
    inventory,
    materialPrices,
    vendors,
    workCenters,
    purchaseRequisitions,
    purchaseOrders,
    defaultCurrency = 'USD',
    todayIso = getTodayIsoDate(),
  } = params;

  const activeWos = workOrders
    .filter((w) => w.status !== 'Completed')
    .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'));

  const aggregated = new Map<
    string,
    {
      itemCode: string;
      materialName: string;
      uom: string;
      totalRequiredQty: number;
      fallbackUnitCost: number;
      requiredDate: string;
      earliestWoId: string;
      earliestWoNumber: string;
      earliestSoNumber: string;
      linkedWoNumbers: string[];
    }
  >();

  for (const wo of activeWos) {
    const remainingQty = Math.max(0, (Number(wo.quantity) || 0) - (Number(wo.completedQty) || 0));
    if (remainingQty <= 0) continue;
    const bom = boms.find(
      (b) => b.itemCode.trim().toLowerCase() === wo.itemCode.trim().toLowerCase(),
    );
    if (!bom) continue;
    const tree = buildBomTree(bom, boms, workCenters, inventory, remainingQty);
    const leafs = flattenMaterialRequirements(tree, inventory);

    for (const row of leafs) {
      const key = row.itemCode.toUpperCase();
      const prev = aggregated.get(key);
      if (prev) {
        prev.totalRequiredQty = Math.round((prev.totalRequiredQty + row.requiredQty) * 100) / 100;
        if (!prev.linkedWoNumbers.includes(wo.woNumber)) {
          prev.linkedWoNumbers.push(wo.woNumber);
        }
        if (wo.dueDate && (!prev.requiredDate || wo.dueDate < prev.requiredDate)) {
          prev.requiredDate = wo.dueDate;
          prev.earliestWoId = wo.id;
          prev.earliestWoNumber = wo.woNumber;
          prev.earliestSoNumber = wo.salesOrderNumber;
        }
      } else {
        aggregated.set(key, {
          itemCode: row.itemCode,
          materialName: row.partName,
          uom: row.uom,
          totalRequiredQty: Math.round(row.requiredQty * 100) / 100,
          fallbackUnitCost: Number(row.unitCost) || 0,
          requiredDate: wo.dueDate || todayIso,
          earliestWoId: wo.id,
          earliestWoNumber: wo.woNumber,
          earliestSoNumber: wo.salesOrderNumber,
          linkedWoNumbers: [wo.woNumber],
        });
      }
    }
  }

  // Open PRs (Pending PO only — converted PRs are tracked as POs)
  const openPrByCode = new Map<string, number>();
  for (const pr of purchaseRequisitions) {
    if (pr.status !== 'Pending PO') continue;
    for (const line of getPrLines(pr)) {
      const key = line.itemCode.trim().toUpperCase();
      if (!key) continue;
      openPrByCode.set(key, (openPrByCode.get(key) || 0) + (Number(line.suggestedOrderQty) || 0));
    }
  }

  // Open POs (not Received/Closed/Rejected)
  const openPoStatuses = new Set(['Draft', 'Pending Approval', 'Approved', 'Issued', 'Partially Received']);

  const defaultVendor =
    vendors.find((v) => v.status === 'Approved' && (Number(v.leadTimeDays) || 0) > 0) ||
    vendors.find((v) => v.status === 'Approved') ||
    vendors[0];

  const rows: MaterialDemandPromptRow[] = [];

  for (const [key, item] of aggregated.entries()) {
    const inv = inventory.find((i) => i.sku.toUpperCase() === key);
    const onHandQty = inv ? Math.max(0, Number(inv.onHandQty) || 0) : 0;
    const reservedQty = inv ? Math.max(0, Number(inv.reservedQty) || 0) : 0;
    const freeStockBeforeOrder = Math.max(0, Math.round((onHandQty - reservedQty) * 100) / 100);
    const shortageQty = Math.max(
      0,
      Math.round((item.totalRequiredQty - freeStockBeforeOrder) * 100) / 100,
    );

    if (shortageQty <= 0) continue;

    const openPrQty = Math.round((openPrByCode.get(key) || 0) * 100) / 100;
    const openPoQty =
      Math.round(
        purchaseOrders
          .filter((po) => openPoStatuses.has(po.status))
          .reduce((sum, po) => {
            const lineMatchSum = getPoLines(po)
              .filter(
                (line) =>
                  (line.itemCode && line.itemCode.trim().toUpperCase() === key) ||
                  (!line.itemCode && line.materialDesc.toUpperCase().includes(key)),
              )
              .reduce((ls, line) => ls + (Number(line.quantity) || 0), 0);
            return sum + lineMatchSum;
          }, 0) * 100,
      ) / 100;

    const netToRaiseQty = Math.max(
      0,
      Math.round((shortageQty - openPrQty - openPoQty) * 100) / 100,
    );
    if (netToRaiseQty <= 0) continue;

    const quote = pickBestQuote(item.itemCode, materialPrices);
    const vendor = quote
      ? vendors.find((v) => v.id === quote.vendorId) || defaultVendor
      : defaultVendor;

    const leadTimeDays = quote
      ? Math.max(0, Math.ceil(Number(quote.leadTimeDays) || 0))
      : vendor
        ? Math.max(0, Math.ceil(Number(vendor.leadTimeDays) || 0))
        : 7;

    const leadTimeSource = quote
      ? `${quote.vendorName} (quote)`
      : vendor
        ? `${vendor.companyName} (vendor default)`
        : 'Default 7d lead time';

    const moq = quote ? Math.max(0, Number(quote.moq) || 0) : 0;
    const suggestedOrderQty = Math.max(Math.ceil(netToRaiseQty), moq);
    const suggestedOrderByDate = subtractDaysIso(item.requiredDate, leadTimeDays);
    const daysUntilOrderBy = diffDaysIso(todayIso, suggestedOrderByDate);

    let urgency: MaterialDemandUrgency = 'Planned';
    if (daysUntilOrderBy < 0) urgency = 'Overdue';
    else if (daysUntilOrderBy === 0) urgency = 'Order Today';
    else if (daysUntilOrderBy <= 7) urgency = 'Due Soon';

    rows.push({
      key,
      itemCode: item.itemCode,
      materialName: item.materialName,
      uom: item.uom,
      totalRequiredQty: item.totalRequiredQty,
      onHandQty,
      reservedQty,
      freeStockBeforeOrder,
      shortageQty,
      openPrQty,
      openPoQty,
      netToRaiseQty,
      suggestedOrderQty,
      moq,
      requiredDate: item.requiredDate,
      leadTimeDays,
      suggestedOrderByDate,
      daysUntilOrderBy,
      urgency,
      earliestWoId: item.earliestWoId,
      earliestWoNumber: item.earliestWoNumber,
      earliestSoNumber: item.earliestSoNumber,
      linkedWoNumbers: item.linkedWoNumbers,
      preferredVendorId: vendor?.id || '',
      preferredVendorName: vendor?.companyName || 'Unassigned Supplier',
      preferredVendorEmail: vendor?.email || '',
      estimatedUnitPrice: quote
        ? Number(quote.unitPrice) || 0
        : item.fallbackUnitCost || (inv ? Number(inv.unitCost) || 0 : 0),
      currency: quote?.currency || defaultCurrency,
      leadTimeSource,
    });
  }

  return rows.sort((a, b) => a.daysUntilOrderBy - b.daysUntilOrderBy || b.shortageQty - a.shortageQty);
}
