import type {
  BOMItem,
  InventoryItem,
  MaterialPriceQuote,
  SalesOrder,
  Vendor,
  WorkCenter,
  WorkOrder,
} from '../types/erp';
import {
  buildBomTree,
  flattenMaterialRequirements,
  flattenRolledUpRouting,
} from './bomTree';

export interface MaterialLeadTimeDetail {
  itemCode: string;
  partName: string;
  uom: string;
  requiredQty: number;
  onHandQty: number;
  reservedQty: number;
  committedToOtherWos: number;
  committedWoNumbers: string[];
  effectiveCommittedQty: number;
  freeAvailableQty: number;
  shortageQty: number;
  coveredByFreeStock: boolean;
  leadTimeDays: number;
  leadTimeSource: string;
  inInventory: boolean;
}

export interface LeadTimeCheckResult {
  hasBom: boolean;
  bomItemCode: string;
  orderDate: string;
  deliveryDate: string;
  availableDays: number;
  bomLeadTimeDays: number;
  routingEstDays: number;
  productionLeadTimeDays: number;
  totalRoutingHrs: number;
  materialLeadTimeDays: number;
  bottleneckMaterial: MaterialLeadTimeDetail | null;
  totalRequiredDays: number;
  shortfallDays: number;
  isShort: boolean;
  suggestedDeliveryDate: string;
  allMaterialsCoveredByStock: boolean;
  hasCommittedWoDeduction: boolean;
  materials: MaterialLeadTimeDetail[];
  alertRemark: string;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getRecordIsoDate(timestamp: unknown, fallback?: string): string {
  if (timestamp && typeof timestamp === 'object') {
    const maybeTs = timestamp as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const dt = maybeTs.toDate();
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }
    if (typeof maybeTs.seconds === 'number') {
      const dt = new Date(maybeTs.seconds * 1000);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }
  }
  if (typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}/.test(timestamp)) {
    return timestamp.slice(0, 10);
  }
  if (timestamp instanceof Date && !Number.isNaN(timestamp.getTime())) {
    return `${timestamp.getFullYear()}-${String(timestamp.getMonth() + 1).padStart(2, '0')}-${String(timestamp.getDate()).padStart(2, '0')}`;
  }
  return fallback || getTodayIsoDate();
}

export function getSalesOrderEntryDate(so: Pick<SalesOrder, 'createdAt'> | null): string {
  if (!so) return getTodayIsoDate();
  return getRecordIsoDate(so.createdAt, getTodayIsoDate());
}

function parseIsoUtcMs(dateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const ms = Date.UTC(y, m - 1, d);
  return Number.isNaN(ms) ? null : ms;
}

export function diffDaysIso(fromDateStr: string, toDateStr: string): number {
  const fromMs = parseIsoUtcMs(fromDateStr);
  const toMs = parseIsoUtcMs(toDateStr);
  if (fromMs === null || toMs === null) return 0;
  return Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

export function addDaysIso(dateStr: string, days: number): string {
  const baseMs = parseIsoUtcMs(dateStr);
  if (baseMs === null) return dateStr;
  const target = new Date(baseMs + Math.max(0, Math.round(days)) * 24 * 60 * 60 * 1000);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
}

function pickMaterialQuote(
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

export function evaluateSalesOrderLeadTime(params: {
  itemCode: string;
  quantity: number;
  orderDate: string;
  deliveryDate: string;
  boms: BOMItem[];
  inventory: InventoryItem[];
  materialPrices: MaterialPriceQuote[];
  vendors: Vendor[];
  workOrders: WorkOrder[];
  workCenters: WorkCenter[];
  excludeSoId?: string;
  excludeWoId?: string;
}): LeadTimeCheckResult {
  const {
    itemCode,
    quantity,
    orderDate,
    deliveryDate,
    boms,
    inventory,
    materialPrices,
    vendors,
    workOrders,
    workCenters,
    excludeSoId,
    excludeWoId,
  } = params;

  const qty = Math.max(1, Number(quantity) || 1);
  const availableDays = deliveryDate ? diffDaysIso(orderDate, deliveryDate) : 0;
  const matchedBom = boms.find(
    (b) => b.itemCode.trim().toLowerCase() === itemCode.trim().toLowerCase(),
  );

  if (!matchedBom) {
    return {
      hasBom: false,
      bomItemCode: itemCode.trim(),
      orderDate,
      deliveryDate,
      availableDays,
      bomLeadTimeDays: 0,
      routingEstDays: 0,
      productionLeadTimeDays: 0,
      totalRoutingHrs: 0,
      materialLeadTimeDays: 0,
      bottleneckMaterial: null,
      totalRequiredDays: 0,
      shortfallDays: 0,
      isShort: false,
      suggestedDeliveryDate: deliveryDate || orderDate,
      allMaterialsCoveredByStock: true,
      hasCommittedWoDeduction: false,
      materials: [],
      alertRemark: '',
    };
  }

  // Build BOM tree and flatten leaf raw material requirements + routing hours
  const tree = buildBomTree(matchedBom, boms, workCenters, inventory, qty);
  const leafRows = flattenMaterialRequirements(tree, inventory);
  const routingRows = flattenRolledUpRouting(tree, workCenters);

  // Production lead time: max of Engineering BOM lead time and routing capacity estimate
  const bomLeadTimeDays = Math.max(0, Math.ceil(Number(matchedBom.leadTimeDays) || 0));
  const totalRoutingHrs =
    Math.round(routingRows.reduce((sum, r) => sum + (Number(r.totalHrs) || 0), 0) * 10) / 10;

  const usedWcNames = new Set(routingRows.map((r) => r.workCenter.toLowerCase()));
  const matchedWcs = workCenters.filter(
    (wc) =>
      wc.status === 'Operational' &&
      (usedWcNames.has(wc.name.toLowerCase()) || usedWcNames.has(wc.code.toLowerCase())),
  );
  const avgDailyCap =
    matchedWcs.length > 0
      ? Math.max(
          1,
          matchedWcs.reduce((sum, wc) => sum + (Number(wc.dailyCapacityHrs) || 8), 0) /
            matchedWcs.length,
        )
      : 16;
  const routingEstDays = totalRoutingHrs > 0 ? Math.ceil(totalRoutingHrs / avgDailyCap) : 0;
  const productionLeadTimeDays = Math.max(bomLeadTimeDays, routingEstDays);

  // Aggregate raw materials committed to OTHER active Work Orders
  const committedBySku = new Map<string, { qty: number; woNumbers: string[] }>();
  for (const wo of workOrders) {
    if (wo.status === 'Completed') continue;
    if (excludeWoId && wo.id === excludeWoId) continue;
    if (excludeSoId && wo.salesOrderId === excludeSoId) continue;
    const remainingQty = Math.max(0, (Number(wo.quantity) || 0) - (Number(wo.completedQty) || 0));
    if (remainingQty <= 0) continue;

    const woBom = boms.find(
      (b) => b.itemCode.trim().toLowerCase() === wo.itemCode.trim().toLowerCase(),
    );
    if (!woBom) continue;

    const woTree = buildBomTree(woBom, boms, workCenters, inventory, remainingQty);
    const woLeafs = flattenMaterialRequirements(woTree, inventory);
    for (const row of woLeafs) {
      const key = row.itemCode.toUpperCase();
      const prev = committedBySku.get(key) || { qty: 0, woNumbers: [] };
      prev.qty = Math.round((prev.qty + row.requiredQty) * 100) / 100;
      if (!prev.woNumbers.includes(wo.woNumber)) {
        prev.woNumbers.push(wo.woNumber);
      }
      committedBySku.set(key, prev);
    }
  }

  // Fallback default vendor lead time if a material has no specific price quote
  const defaultVendor =
    vendors.find((v) => v.status === 'Approved' && (Number(v.leadTimeDays) || 0) > 0) ||
    vendors.find((v) => (Number(v.leadTimeDays) || 0) > 0);

  let hasCommittedWoDeduction = false;

  const materials: MaterialLeadTimeDetail[] = leafRows.map((row) => {
    const codeKey = row.itemCode.toUpperCase();
    const inv = inventory.find((i) => i.sku.toUpperCase() === codeKey);
    const onHandQty = inv ? Math.max(0, Number(inv.onHandQty) || 0) : 0;
    const reservedQty = inv ? Math.max(0, Number(inv.reservedQty) || 0) : 0;
    const woCommit = committedBySku.get(codeKey);
    const committedToOtherWos = woCommit ? woCommit.qty : 0;
    const committedWoNumbers = woCommit ? woCommit.woNumbers : [];

    // Avoid double-counting manual reservedQty vs active WO commitment
    const effectiveCommittedQty = Math.max(reservedQty, committedToOtherWos);
    if (effectiveCommittedQty > 0) {
      hasCommittedWoDeduction = true;
    }

    const freeAvailableQty = Math.max(
      0,
      Math.round((onHandQty - effectiveCommittedQty) * 100) / 100,
    );
    const shortageQty = Math.max(
      0,
      Math.round((row.requiredQty - freeAvailableQty) * 100) / 100,
    );
    const coveredByFreeStock = inv !== undefined && shortageQty <= 0;

    let leadTimeDays = 0;
    let leadTimeSource = 'In stock — excluded';

    if (!coveredByFreeStock) {
      const quote = pickMaterialQuote(row.itemCode, materialPrices);
      if (quote) {
        leadTimeDays = Math.max(0, Math.ceil(Number(quote.leadTimeDays) || 0));
        leadTimeSource = `${quote.vendorName} (quote)`;
      } else if (defaultVendor) {
        leadTimeDays = Math.max(0, Math.ceil(Number(defaultVendor.leadTimeDays) || 0));
        leadTimeSource = `${defaultVendor.companyName} (vendor default)`;
      } else {
        leadTimeDays = 0;
        leadTimeSource = 'No quote/vendor lead time set';
      }
    }

    return {
      itemCode: row.itemCode,
      partName: row.partName,
      uom: row.uom,
      requiredQty: row.requiredQty,
      onHandQty,
      reservedQty,
      committedToOtherWos,
      committedWoNumbers,
      effectiveCommittedQty,
      freeAvailableQty,
      shortageQty,
      coveredByFreeStock,
      leadTimeDays,
      leadTimeSource,
      inInventory: inv !== undefined,
    };
  });

  // Sort: short items with longest lead time first
  materials.sort(
    (a, b) =>
      Number(a.coveredByFreeStock) - Number(b.coveredByFreeStock) ||
      b.leadTimeDays - a.leadTimeDays ||
      b.shortageQty - a.shortageQty,
  );

  const shortMaterials = materials.filter((m) => !m.coveredByFreeStock);
  const allMaterialsCoveredByStock = shortMaterials.length === 0;
  const bottleneckMaterial =
    shortMaterials.length > 0 ? shortMaterials[0] : null;
  const materialLeadTimeDays = bottleneckMaterial ? bottleneckMaterial.leadTimeDays : 0;

  const totalRequiredDays = materialLeadTimeDays + productionLeadTimeDays;
  const shortfallDays = deliveryDate ? Math.max(0, totalRequiredDays - availableDays) : 0;
  const isShort = Boolean(deliveryDate) && totalRequiredDays > 0 && availableDays < totalRequiredDays;
  const suggestedDeliveryDate = addDaysIso(orderDate, totalRequiredDays);

  let alertRemark = '';
  if (isShort) {
    let matPart = '';
    if (allMaterialsCoveredByStock) {
      matPart =
        materials.length > 0
          ? 'Mat. 0d (free stock covers order)'
          : 'Mat. 0d';
    } else if (bottleneckMaterial) {
      const woNote =
        bottleneckMaterial.committedWoNumbers.length > 0
          ? `; ${bottleneckMaterial.committedToOtherWos} ${bottleneckMaterial.uom} committed to ${bottleneckMaterial.committedWoNumbers.slice(0, 2).join('/')}`
          : bottleneckMaterial.reservedQty > 0
            ? `; ${bottleneckMaterial.reservedQty} ${bottleneckMaterial.uom} reserved`
            : '';
      matPart = `Mat. ${materialLeadTimeDays}d (${bottleneckMaterial.itemCode} short ${bottleneckMaterial.shortageQty} ${bottleneckMaterial.uom}${woNote})`;
    }
    alertRemark = `[LEAD TIME ALERT] Delivery in ${availableDays}d < required ${totalRequiredDays}d (short ${shortfallDays}d). ${matPart} + Prod ${productionLeadTimeDays}d. Earliest est.: ${suggestedDeliveryDate}.`.slice(
      0,
      400,
    );
  }

  return {
    hasBom: true,
    bomItemCode: matchedBom.itemCode,
    orderDate,
    deliveryDate,
    availableDays,
    bomLeadTimeDays,
    routingEstDays,
    productionLeadTimeDays,
    totalRoutingHrs,
    materialLeadTimeDays,
    bottleneckMaterial,
    totalRequiredDays,
    shortfallDays,
    isShort,
    suggestedDeliveryDate,
    allMaterialsCoveredByStock,
    hasCommittedWoDeduction,
    materials,
    alertRemark,
  };
}

export function combineWorkOrderRemarks(
  leadTimeAlertRemark?: string,
  soNotes?: string,
): string {
  const parts = [leadTimeAlertRemark?.trim(), soNotes?.trim()].filter(
    (s): s is string => Boolean(s),
  );
  return parts.join(' | ').slice(0, 500);
}
