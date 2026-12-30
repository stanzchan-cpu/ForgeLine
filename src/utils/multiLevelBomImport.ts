import * as XLSX from 'xlsx';
import type {
  BOMComponent,
  BOMItem,
  BOMItemType,
  BuyItemCategory,
  Division,
} from '../types/erp';
import { inferItemType } from './bomTree';

export interface MultiLevelBomColumnSpec {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
  hint: string;
}

export const MULTILEVEL_BOM_COLUMNS: MultiLevelBomColumnSpec[] = [
  { key: 'parentCode', label: 'Parent Item Code', required: true, aliases: ['parentitemcode', 'parentcode', 'parent', 'fgcode', 'assemblycode', 'finishedgoodcode'], hint: 'Parent End Product or Half-Finished code' },
  { key: 'parentName', label: 'Parent Item Name', aliases: ['parentitemname', 'parentname', 'parentdesc', 'parentdescription', 'productname'], hint: 'Used if parent item is new' },
  { key: 'parentCategory', label: 'Parent Category', aliases: ['parentcategory', 'parenttype'], hint: 'End Product | Half Finish' },
  { key: 'parentDivision', label: 'Parent Division', aliases: ['parentdivision', 'division', 'dept'], hint: 'Defaults to active division' },
  { key: 'parentSellingPrice', label: 'Parent Selling Price', aliases: ['parentsellingprice', 'sellingprice', 'price'], hint: 'Optional for Finished Goods' },
  { key: 'parentRevision', label: 'Parent Revision', aliases: ['parentrevision', 'revision', 'rev'], hint: 'Defaults to Rev A' },
  { key: 'parentStatus', label: 'Parent Status', aliases: ['parentstatus', 'status'], hint: 'Released | Draft | Obsolete' },
  { key: 'componentCode', label: 'Component Item Code', required: true, aliases: ['componentitemcode', 'componentcode', 'childitemcode', 'childcode', 'component', 'child', 'materialcode', 'partcode'], hint: 'Child Sub-Assembly, Part, or Buy Item code' },
  { key: 'componentName', label: 'Component Item Name', aliases: ['componentitemname', 'componentname', 'childitemname', 'childname', 'componentdesc', 'childdesc', 'description'], hint: 'Used if child item is new' },
  { key: 'componentCategory', label: 'Component Category', aliases: ['componentcategory', 'componenttype', 'childcategory', 'childtype', 'itemtype'], hint: 'Sub-Assembly | Fabricated Part | Purchased Component | Raw Material' },
  { key: 'buyCategory', label: 'Buy Category', aliases: ['buycategory', 'usage'], hint: 'For Buy Item: Production Material | Consumable | Fixed Asset' },
  { key: 'qtyPer', label: 'Qty Per', required: true, aliases: ['qtyper', 'qty', 'quantity', 'usageqty', 'qtyperparent', 'bomqty'], hint: 'Quantity per 1 parent unit (> 0)' },
  { key: 'uom', label: 'UOM', aliases: ['uom', 'unit', 'unitofmeasure'], hint: 'e.g. pcs, kg, m, set' },
  { key: 'unitCost', label: 'Unit Cost', aliases: ['unitcost', 'cost', 'stdcost', 'standardcost'], hint: 'Component cost per unit (>= 0)' },
  { key: 'scrapPct', label: 'Scrap %', aliases: ['scrappct', 'scrap', 'scrappercent', 'wastage'], hint: '0–100 (optional)' },
  { key: 'refDesignator', label: 'Ref Designator', aliases: ['refdesignator', 'ref', 'position', 'note', 'remarks'], hint: 'Optional location / ref note' },
  { key: 'leadTimeDays', label: 'Lead Time (Days)', aliases: ['leadtimedays', 'leadtime', 'lt'], hint: 'Optional lead time for new items' },
];

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickField(row: Record<string, unknown>, col: MultiLevelBomColumnSpec): string {
  const keys = Object.keys(row);
  for (const key of keys) {
    const nk = normHeader(key);
    if (nk === normHeader(col.label) || col.aliases.includes(nk)) {
      const val = row[key];
      if (val === null || val === undefined) return '';
      return String(val).trim();
    }
  }
  return '';
}

function parseNum(val: string, fallback = 0): number {
  const cleaned = val.replace(/[$,\s%]/g, '');
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function pickDivision(raw: string, activeDivisions: Division[]): Division {
  const lower = raw.toLowerCase();
  const match = activeDivisions.find((d) => d.toLowerCase() === lower);
  if (match) return match;
  if (lower.includes('cnc') || lower.includes('machin')) {
    return activeDivisions.find((d) => d.toLowerCase().includes('cnc')) || activeDivisions[0];
  }
  if (lower.includes('sheet') || lower.includes('metal') || lower.includes('fab')) {
    return activeDivisions.find((d) => d.toLowerCase().includes('sheet')) || activeDivisions[0];
  }
  if (lower.includes('auto')) {
    return activeDivisions.find((d) => d.toLowerCase().includes('auto')) || activeDivisions[0];
  }
  if (lower.includes('assem')) {
    return activeDivisions.find((d) => d.toLowerCase().includes('assem')) || activeDivisions[0];
  }
  return activeDivisions[0] || 'CNC Machining';
}

function parseStatus(raw: string): BOMItem['status'] {
  const lower = raw.toLowerCase();
  if (lower.startsWith('draft')) return 'Draft';
  if (lower.startsWith('obs')) return 'Obsolete';
  return 'Released';
}

function parseParentType(raw: string, isAlsoChild: boolean): BOMItemType {
  const lower = raw.toLowerCase();
  if (lower.includes('fabricat')) return 'Fabricated Part';
  if (lower.includes('sub') || lower.includes('half')) return 'Sub-Assembly';
  if (lower.includes('end') || lower.includes('finish')) {
    return isAlsoChild ? 'Sub-Assembly' : 'Finished Machine';
  }
  return isAlsoChild ? 'Sub-Assembly' : 'Finished Machine';
}

function parseChildType(raw: string, isAlsoParent: boolean): Exclude<BOMItemType, 'Finished Machine'> {
  const lower = raw.toLowerCase();
  if (lower.includes('fabricat')) return 'Fabricated Part';
  if (lower.includes('sub') || lower.includes('half')) return 'Sub-Assembly';
  if (lower.includes('raw')) return 'Raw Material';
  if (lower.includes('purch') || lower.includes('buy') || lower.includes('consum') || lower.includes('asset')) {
    return 'Purchased Component';
  }
  return isAlsoParent ? 'Sub-Assembly' : 'Purchased Component';
}

function parseBuyCategory(raw: string): BuyItemCategory {
  const lower = raw.toLowerCase();
  if (lower.includes('asset') || lower.includes('machine') || lower.includes('laptop')) return 'Fixed Asset';
  if (lower.includes('consum')) return 'Consumable';
  return 'Production Material';
}

export function downloadMultiLevelBomTemplate(
  format: 'xlsx' | 'csv',
  defaultDivision: Division,
) {
  const sampleRows: Record<string, string | number>[] = [
    {
      'Parent Item Code': 'FG-PUMP-200',
      'Parent Item Name': 'Hydraulic Pump Unit 200L',
      'Parent Category': 'End Product',
      'Parent Division': defaultDivision,
      'Parent Selling Price': 1250,
      'Parent Revision': 'Rev A',
      'Parent Status': 'Released',
      'Component Item Code': 'SA-DRIVE-200',
      'Component Item Name': 'Drive Motor Sub-Assembly',
      'Component Category': 'Sub-Assembly',
      'Buy Category': '',
      'Qty Per': 1,
      UOM: 'set',
      'Unit Cost': 310,
      'Scrap %': 0,
      'Ref Designator': 'MAIN-DRIVE',
      'Lead Time (Days)': 7,
    },
    {
      'Parent Item Code': 'FG-PUMP-200',
      'Parent Item Name': 'Hydraulic Pump Unit 200L',
      'Parent Category': 'End Product',
      'Parent Division': defaultDivision,
      'Parent Selling Price': 1250,
      'Parent Revision': 'Rev A',
      'Parent Status': 'Released',
      'Component Item Code': 'BUY-SEAL-20',
      'Component Item Name': 'Mechanical Shaft Seal 20mm',
      'Component Category': 'Purchased Component',
      'Buy Category': 'Production Material',
      'Qty Per': 2,
      UOM: 'pcs',
      'Unit Cost': 14.5,
      'Scrap %': 2,
      'Ref Designator': 'S1, S2',
      'Lead Time (Days)': 10,
    },
    {
      'Parent Item Code': 'SA-DRIVE-200',
      'Parent Item Name': 'Drive Motor Sub-Assembly',
      'Parent Category': 'Half Finish',
      'Parent Division': defaultDivision,
      'Parent Selling Price': 0,
      'Parent Revision': 'Rev A',
      'Parent Status': 'Released',
      'Component Item Code': 'FAB-SHAFT-20',
      'Component Item Name': 'CNC Machined Drive Shaft 20mm',
      'Component Category': 'Fabricated Part',
      'Buy Category': '',
      'Qty Per': 1,
      UOM: 'pcs',
      'Unit Cost': 42,
      'Scrap %': 0,
      'Ref Designator': 'SHAFT-1',
      'Lead Time (Days)': 5,
    },
    {
      'Parent Item Code': 'SA-DRIVE-200',
      'Parent Item Name': 'Drive Motor Sub-Assembly',
      'Parent Category': 'Half Finish',
      'Parent Division': defaultDivision,
      'Parent Selling Price': 0,
      'Parent Revision': 'Rev A',
      'Parent Status': 'Released',
      'Component Item Code': 'BUY-BOLT-M8',
      'Component Item Name': 'Hex Socket Bolt M8x25 SS304',
      'Component Category': 'Purchased Component',
      'Buy Category': 'Production Material',
      'Qty Per': 8,
      UOM: 'pcs',
      'Unit Cost': 0.45,
      'Scrap %': 5,
      'Ref Designator': 'FASTENERS',
      'Lead Time (Days)': 3,
    },
    {
      'Parent Item Code': 'FAB-SHAFT-20',
      'Parent Item Name': 'CNC Machined Drive Shaft 20mm',
      'Parent Category': 'Half Finish',
      'Parent Division': defaultDivision,
      'Parent Selling Price': 0,
      'Parent Revision': 'Rev A',
      'Parent Status': 'Released',
      'Component Item Code': 'RM-SS304-25',
      'Component Item Name': 'Stainless Steel 304 Round Bar 25mm',
      'Component Category': 'Raw Material',
      'Buy Category': 'Production Material',
      'Qty Per': 0.8,
      UOM: 'm',
      'Unit Cost': 19.5,
      'Scrap %': 5,
      'Ref Designator': 'RAW-BAR',
      'Lead Time (Days)': 12,
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'MultiLevelBOM');
  if (format === 'csv') {
    XLSX.writeFile(wb, 'forgeline-multilevel-bom-template.csv', { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, 'forgeline-multilevel-bom-template.xlsx');
  }
}

export interface BomImportTreeNode {
  key: string;
  level: number;
  itemCode: string;
  itemName: string;
  itemType: BOMItemType;
  qtyPer?: number;
  uom?: string;
  action: 'create' | 'update' | 'skip' | 'link';
  childrenCount?: number;
}

export interface PlannedBomItemAction {
  itemCode: string;
  action: 'create' | 'update' | 'skip';
  existingId?: string;
  existingBom?: BOMItem;
  payload: Record<string, unknown>;
  isParent: boolean;
  componentLinks: {
    id: string;
    componentCode: string;
    partName: string;
    itemType: Exclude<BOMItemType, 'Finished Machine'>;
    qtyPer: number;
    uom: string;
    unitCost: number;
    scrapPct: number;
    refDesignator?: string;
  }[];
}

export interface MultiLevelBomPlan {
  errors: string[];
  actions: PlannedBomItemAction[];
  previewTree: BomImportTreeNode[];
  stats: {
    totalRows: number;
    rootCount: number;
    createCount: number;
    updateCount: number;
    skipCount: number;
    linkCount: number;
  };
}

interface ParsedEdge {
  rowNum: number;
  parentCode: string;
  parentName: string;
  parentCategory: string;
  parentDivision: string;
  parentSellingPrice: number;
  parentRevision: string;
  parentStatus: string;
  componentCode: string;
  componentName: string;
  componentCategory: string;
  buyCategory: string;
  qtyPer: number;
  uom: string;
  unitCost: number;
  scrapPct: number;
  refDesignator: string;
  leadTimeDays: number;
}

export function planMultiLevelBomImport(params: {
  rawRows: Record<string, unknown>[];
  existingBoms: BOMItem[];
  activeDivisions: Division[];
  duplicateMode: 'skip' | 'update';
}): MultiLevelBomPlan {
  const { rawRows, existingBoms, activeDivisions, duplicateMode } = params;
  const colMap = new Map(MULTILEVEL_BOM_COLUMNS.map((c) => [c.key, c]));
  const get = (row: Record<string, unknown>, key: string) => {
    const col = colMap.get(key);
    return col ? pickField(row, col) : '';
  };

  const errors: string[] = [];
  const edges: ParsedEdge[] = [];
  const existingByCode = new Map<string, BOMItem>();
  for (const b of existingBoms) {
    existingByCode.set(b.itemCode.trim().toLowerCase(), b);
  }

  const seenPair = new Set<string>();
  const parentCodesLower = new Set<string>();
  const childCodesLower = new Set<string>();

  rawRows.forEach((raw, idx) => {
    const rowNum = idx + 2;
    const parentCode = get(raw, 'parentCode').slice(0, 40);
    const componentCode = get(raw, 'componentCode').slice(0, 40);
    const qtyRaw = get(raw, 'qtyPer');
    const qtyPer = Number(qtyRaw.replace(/[,\s]/g, ''));

    if (!parentCode) {
      errors.push(`Row ${rowNum}: Missing Parent Item Code.`);
      return;
    }
    if (!componentCode) {
      errors.push(`Row ${rowNum}: Missing Component Item Code.`);
      return;
    }
    if (parentCode.toLowerCase() === componentCode.toLowerCase()) {
      errors.push(`Row ${rowNum}: "${parentCode}" cannot be a component of itself.`);
      return;
    }
    if (!Number.isFinite(qtyPer) || qtyPer <= 0) {
      errors.push(`Row ${rowNum}: Qty Per must be greater than 0 (got "${qtyRaw || ''}").`);
      return;
    }

    const pairKey = `${parentCode.toLowerCase()}::${componentCode.toLowerCase()}`;
    if (seenPair.has(pairKey)) {
      errors.push(`Row ${rowNum}: Duplicate link ${parentCode} → ${componentCode} in file.`);
      return;
    }
    seenPair.add(pairKey);

    parentCodesLower.add(parentCode.toLowerCase());
    childCodesLower.add(componentCode.toLowerCase());

    edges.push({
      rowNum,
      parentCode,
      parentName: get(raw, 'parentName').slice(0, 160),
      parentCategory: get(raw, 'parentCategory'),
      parentDivision: get(raw, 'parentDivision'),
      parentSellingPrice: Math.round(parseNum(get(raw, 'parentSellingPrice'), 0) * 100) / 100,
      parentRevision: (get(raw, 'parentRevision') || 'Rev A').slice(0, 16),
      parentStatus: get(raw, 'parentStatus'),
      componentCode,
      componentName: get(raw, 'componentName').slice(0, 160),
      componentCategory: get(raw, 'componentCategory'),
      buyCategory: get(raw, 'buyCategory'),
      qtyPer: Math.round(qtyPer * 10000) / 10000,
      uom: (get(raw, 'uom') || 'pcs').slice(0, 16) || 'pcs',
      unitCost: Math.round(parseNum(get(raw, 'unitCost'), 0) * 100) / 100,
      scrapPct: Math.min(100, Math.max(0, Math.round(parseNum(get(raw, 'scrapPct'), 0) * 100) / 100)),
      refDesignator: get(raw, 'refDesignator').slice(0, 60),
      leadTimeDays: Math.round(parseNum(get(raw, 'leadTimeDays'), 7)),
    });
  });

  // Group edges by parent
  const edgesByParent = new Map<string, ParsedEdge[]>();
  const codeDisplay = new Map<string, string>();
  const metaMap = new Map<
    string,
    {
      name: string;
      rawCategory: string;
      rawBuyCategory: string;
      division: string;
      sellingPrice: number;
      revision: string;
      status: string;
      unitCost: number;
      leadTimeDays: number;
    }
  >();

  for (const e of edges) {
    const pk = e.parentCode.toLowerCase();
    const ck = e.componentCode.toLowerCase();
    if (!codeDisplay.has(pk)) codeDisplay.set(pk, e.parentCode);
    if (!codeDisplay.has(ck)) codeDisplay.set(ck, e.componentCode);

    const list = edgesByParent.get(pk) || [];
    list.push(e);
    edgesByParent.set(pk, list);

    const pMeta = metaMap.get(pk) || {
      name: '',
      rawCategory: '',
      rawBuyCategory: '',
      division: '',
      sellingPrice: 0,
      revision: 'Rev A',
      status: 'Released',
      unitCost: 0,
      leadTimeDays: 7,
    };
    if (!pMeta.name && e.parentName) pMeta.name = e.parentName;
    if (!pMeta.rawCategory && e.parentCategory) pMeta.rawCategory = e.parentCategory;
    if (!pMeta.division && e.parentDivision) pMeta.division = e.parentDivision;
    if (e.parentSellingPrice > 0) pMeta.sellingPrice = e.parentSellingPrice;
    if (e.parentRevision) pMeta.revision = e.parentRevision;
    if (e.parentStatus) pMeta.status = e.parentStatus;
    metaMap.set(pk, pMeta);

    const cMeta = metaMap.get(ck) || {
      name: '',
      rawCategory: '',
      rawBuyCategory: '',
      division: '',
      sellingPrice: 0,
      revision: 'Rev A',
      status: 'Released',
      unitCost: 0,
      leadTimeDays: 7,
    };
    if (!cMeta.name && e.componentName) cMeta.name = e.componentName;
    if (!cMeta.rawCategory && e.componentCategory) cMeta.rawCategory = e.componentCategory;
    if (!cMeta.rawBuyCategory && e.buyCategory) cMeta.rawBuyCategory = e.buyCategory;
    if (!cMeta.division && e.parentDivision) cMeta.division = e.parentDivision;
    if (e.unitCost > 0 && cMeta.unitCost === 0) cMeta.unitCost = e.unitCost;
    if (e.leadTimeDays > 0) cMeta.leadTimeDays = e.leadTimeDays;
    metaMap.set(ck, cMeta);
  }

  // Max 50 components per parent (matching firestore.rules)
  for (const [pk, list] of edgesByParent.entries()) {
    if (list.length > 50) {
      errors.push(
        `Parent "${codeDisplay.get(pk) || pk}" has ${list.length} components (max 50 allowed per BOM item).`,
      );
    }
  }

  // Detect circular references across uploaded graph + existing BOMs
  const adjacency = new Map<string, string[]>();
  for (const b of existingBoms) {
    const pk = b.itemCode.trim().toLowerCase();
    const children = (b.components || []).map((c) => c.itemCode.trim().toLowerCase());
    adjacency.set(pk, children);
  }
  for (const [pk, list] of edgesByParent.entries()) {
    const existing = existingByCode.get(pk);
    if (existing && duplicateMode === 'skip') continue;
    adjacency.set(
      pk,
      list.map((e) => e.componentCode.toLowerCase()),
    );
  }

  const state = new Map<string, 1 | 2>(); // 1 visiting, 2 done
  const cycleReported = new Set<string>();
  const dfsCycle = (node: string, trail: string[]) => {
    const st = state.get(node);
    if (st === 1) {
      const start = trail.indexOf(node);
      const cycle = [...trail.slice(start), node]
        .map((k) => codeDisplay.get(k) || existingByCode.get(k)?.itemCode || k)
        .join(' → ');
      if (!cycleReported.has(cycle)) {
        cycleReported.add(cycle);
        errors.push(`Circular BOM detected: ${cycle}`);
      }
      return;
    }
    if (st === 2) return;
    state.set(node, 1);
    for (const next of adjacency.get(node) || []) {
      dfsCycle(next, [...trail, next]);
    }
    state.set(node, 2);
  };
  for (const pk of edgesByParent.keys()) {
    if (!state.has(pk)) dfsCycle(pk, [pk]);
  }

  // Build planned actions for every unique item
  const allCodes = Array.from(new Set([...parentCodesLower, ...childCodesLower]));
  const actions: PlannedBomItemAction[] = [];
  const actionMap = new Map<string, PlannedBomItemAction>();

  for (const lower of allCodes) {
    const displayCode = codeDisplay.get(lower) || lower;
    const isParent = parentCodesLower.has(lower);
    const isChild = childCodesLower.has(lower);
    const existing = existingByCode.get(lower);
    const meta = metaMap.get(lower)!;
    const parentEdges = edgesByParent.get(lower) || [];

    const resolvedName = (meta.name || existing?.partName || displayCode).slice(0, 160);
    const resolvedType: BOMItemType = existing?.itemType
      ? inferItemType(existing)
      : isParent
        ? parseParentType(meta.rawCategory, isChild)
        : parseChildType(meta.rawCategory, false);
    const resolvedDivision = existing?.division || pickDivision(meta.division, activeDivisions);
    const isBuy = resolvedType === 'Purchased Component' || resolvedType === 'Raw Material';

    const componentLinks = parentEdges.map((e, idx) => {
      const ck = e.componentCode.toLowerCase();
      const childExisting = existingByCode.get(ck);
      const childMeta = metaMap.get(ck)!;
      const childIsAlsoParent = parentCodesLower.has(ck);
      const childType = childExisting
        ? (() => {
            const inf = inferItemType(childExisting);
            return inf === 'Finished Machine' ? 'Sub-Assembly' : inf;
          })()
        : parseChildType(childMeta.rawCategory, childIsAlsoParent);
      return {
        id: `cmp_${idx + 1}_${e.componentCode.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`,
        componentCode: childExisting?.itemCode || e.componentCode,
        partName: (childMeta.name || childExisting?.partName || e.componentCode).slice(0, 160),
        itemType: childType,
        qtyPer: e.qtyPer,
        uom: e.uom,
        unitCost: e.unitCost > 0 ? e.unitCost : Number(childExisting?.unitCost) || 0,
        scrapPct: e.scrapPct,
        ...(e.refDesignator ? { refDesignator: e.refDesignator } : {}),
      };
    });

    let action: PlannedBomItemAction['action'] = 'create';
    if (existing) {
      action = isParent && duplicateMode === 'update' ? 'update' : 'skip';
    }

    const basePayload: Record<string, unknown> = {
      itemCode: existing?.itemCode || displayCode,
      partName: resolvedName,
      itemType: resolvedType,
      ...(isBuy ? { buyCategory: existing?.buyCategory || parseBuyCategory(meta.rawBuyCategory) } : {}),
      division: resolvedDivision,
      material: (existing?.material || '').slice(0, 100),
      revision: (meta.revision || existing?.revision || 'Rev A').slice(0, 16),
      drawingRef: (existing?.drawingRef || '').slice(0, 60),
      routingSteps: (existing?.routingSteps || '').slice(0, 240),
      unitCost: existing ? Number(existing.unitCost) || meta.unitCost : meta.unitCost,
      sellingPrice:
        meta.sellingPrice > 0
          ? meta.sellingPrice
          : existing
            ? Number(existing.sellingPrice) || 0
            : 0,
      leadTimeDays:
        existing && Number(existing.leadTimeDays) > 0
          ? Number(existing.leadTimeDays)
          : meta.leadTimeDays || 7,
      componentsCount: existing ? existing.componentsCount : componentLinks.length,
      status: existing?.status || parseStatus(meta.status),
    };

    const entry: PlannedBomItemAction = {
      itemCode: existing?.itemCode || displayCode,
      action,
      existingId: existing?.id,
      existingBom: existing,
      payload: basePayload,
      isParent,
      componentLinks,
    };
    actions.push(entry);
    actionMap.set(lower, entry);
  }

  // Build preview tree starting from root parents (parents that are NOT children of another row)
  const rootKeys = Array.from(parentCodesLower).filter((pk) => !childCodesLower.has(pk));
  const previewTree: BomImportTreeNode[] = [];
  const walkPreview = (
    keyLower: string,
    level: number,
    path: string,
    qtyPer?: number,
    uom?: string,
    visited = new Set<string>(),
  ) => {
    const act = actionMap.get(keyLower);
    if (!act || level > 6 || visited.has(keyLower)) return;
    const nodeKey = `${path}/${keyLower}`;
    previewTree.push({
      key: nodeKey,
      level,
      itemCode: act.itemCode,
      itemName: String(act.payload.partName || act.itemCode),
      itemType: act.payload.itemType as BOMItemType,
      qtyPer,
      uom,
      action: level > 0 && act.action === 'skip' ? 'link' : act.action,
      childrenCount: act.componentLinks.length,
    });
    const nextVisited = new Set(visited);
    nextVisited.add(keyLower);
    for (const c of act.componentLinks) {
      walkPreview(c.componentCode.toLowerCase(), level + 1, nodeKey, c.qtyPer, c.uom, nextVisited);
    }
  };
  for (const rk of rootKeys) {
    walkPreview(rk, 0, 'root');
  }

  return {
    errors,
    actions,
    previewTree,
    stats: {
      totalRows: rawRows.length,
      rootCount: rootKeys.length,
      createCount: actions.filter((a) => a.action === 'create').length,
      updateCount: actions.filter((a) => a.action === 'update').length,
      skipCount: actions.filter((a) => a.action === 'skip').length,
      linkCount: edges.length,
    },
  };
}

export function buildBomComponentsArray(
  action: PlannedBomItemAction,
  idByCodeLower: Map<string, string>,
): BOMComponent[] {
  return action.componentLinks.map((c) => {
    const childBomId = idByCodeLower.get(c.componentCode.toLowerCase());
    return {
      id: c.id,
      ...(childBomId ? { childBomId } : {}),
      itemCode: c.componentCode,
      partName: c.partName,
      itemType: c.itemType,
      qtyPer: c.qtyPer,
      uom: c.uom,
      unitCost: c.unitCost,
      scrapPct: c.scrapPct,
      ...(c.refDesignator ? { refDesignator: c.refDesignator } : {}),
    };
  });
}
