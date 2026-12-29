import type {
  BOMComponent,
  BOMItem,
  BOMItemType,
  Division,
  InventoryItem,
  RoutingOperation,
  WorkCenter,
} from '../types/erp';

export interface BomTreeNode {
  key: string;
  level: number;
  itemCode: string;
  partName: string;
  itemType: BOMItemType;
  division?: Division;
  bom?: BOMItem;
  qtyPerParent: number;
  extendedQty: number;
  uom: string;
  scrapPct: number;
  refDesignator?: string;
  unitCost: number;
  materialUnitCost: number;
  routingUnitCost: number;
  totalUnitCost: number;
  extendedCost: number;
  routingHrsPerUnit: number;
  setupHrs: number;
  availableStock: number | null;
  shortageQty: number;
  isCycle?: boolean;
  children: BomTreeNode[];
}

export interface MaterialRequirementRow {
  itemCode: string;
  partName: string;
  itemType: BOMItemType;
  uom: string;
  requiredQty: number;
  unitCost: number;
  extendedCost: number;
  availableStock: number | null;
  shortageQty: number;
  usedIn: string[];
}

export interface SubAssemblyRequirementRow {
  bomId: string;
  itemCode: string;
  partName: string;
  division: Division;
  itemType: BOMItemType;
  level: number;
  requiredQty: number;
  defaultWorkCenter: string;
  routingOpsCount: number;
  totalRoutingHrs: number;
  unitCost: number;
}

export interface RolledUpRoutingRow {
  key: string;
  level: number;
  assemblyCode: string;
  assemblyName: string;
  seq: number;
  operation: string;
  workCenter: string;
  division: Division;
  setupHrs: number;
  runHrsPerUnit: number;
  orderQty: number;
  totalHrs: number;
  hourlyRate: number;
  estimatedCost: number;
  qcRequired: boolean;
  notes?: string;
}

export interface RolledUpCostSummary {
  materialCost: number;
  routingCost: number;
  totalCost: number;
  totalSetupHrs: number;
  totalRunHrs: number;
  maxDepth: number;
  totalLeafParts: number;
  totalSubAssemblies: number;
  totalOperations: number;
}

export function inferItemType(bom: BOMItem): BOMItemType {
  if (bom.itemType) return bom.itemType;
  if (bom.division === 'Automation' || bom.division === 'Machine Assembler') {
    return 'Finished Machine';
  }
  if ((bom.components && bom.components.length > 0) || bom.itemCode.startsWith('SA-')) {
    return 'Sub-Assembly';
  }
  return 'Fabricated Part';
}

export function findBomForComponent(comp: BOMComponent, allBoms: BOMItem[]): BOMItem | undefined {
  if (comp.childBomId) {
    const byId = allBoms.find((b) => b.id === comp.childBomId);
    if (byId) return byId;
  }
  return allBoms.find((b) => b.itemCode.toLowerCase() === comp.itemCode.toLowerCase());
}

export function findWorkCenterRate(workCenterName: string, workCenters: WorkCenter[]): number {
  const wc = workCenters.find(
    (c) => c.name.toLowerCase() === workCenterName.toLowerCase() || c.code.toLowerCase() === workCenterName.toLowerCase(),
  );
  return wc ? wc.hourlyRate : 110;
}

export function findAvailableStock(itemCode: string, inventory: InventoryItem[]): number | null {
  const match = inventory.find((i) => i.sku.toLowerCase() === itemCode.toLowerCase());
  if (!match) return null;
  return Math.max(0, match.onHandQty - match.reservedQty);
}

export function formatRoutingSummary(ops: RoutingOperation[]): string {
  const sorted = [...ops].sort((a, b) => a.seq - b.seq);
  const text = sorted
    .map((o) => o.operation.trim())
    .filter(Boolean)
    .join(' → ');
  return (text || 'Standard Routing').slice(0, 240);
}

export function wouldCreateCycle(
  parentBomId: string | undefined,
  candidateChildBomId: string,
  allBoms: BOMItem[],
): boolean {
  if (!parentBomId) return false;
  if (parentBomId === candidateChildBomId) return true;

  const visited = new Set<string>();
  const stack: string[] = [candidateChildBomId];

  while (stack.length > 0) {
    const currId = stack.pop()!;
    if (currId === parentBomId) return true;
    if (visited.has(currId)) continue;
    visited.add(currId);

    const curr = allBoms.find((b) => b.id === currId);
    if (!curr || !curr.components) continue;
    for (const comp of curr.components) {
      const child = findBomForComponent(comp, allBoms);
      if (child) stack.push(child.id);
    }
  }
  return false;
}

export function buildBomTree(
  rootBom: BOMItem,
  allBoms: BOMItem[],
  workCenters: WorkCenter[],
  inventory: InventoryItem[],
  orderQty = 1,
  maxDepth = 6,
): BomTreeNode {
  const walk = (
    bom: BOMItem,
    level: number,
    qtyPerParent: number,
    extendedQty: number,
    ancestors: Set<string>,
    refDesignator?: string,
    scrapPct = 0,
    pathKey = bom.id,
  ): BomTreeNode => {
    const ops = bom.routingOperations || [];
    const setupHrs = ops.reduce((sum, o) => sum + (Number(o.setupHrs) || 0), 0);
    const runHrsPerUnit = ops.reduce((sum, o) => sum + (Number(o.runHrsPerUnit) || 0), 0);
    const ownRoutingCost = ops.reduce((sum, o) => {
      const rate = findWorkCenterRate(o.workCenter, workCenters);
      return sum + (Number(o.runHrsPerUnit) || 0) * rate;
    }, 0);

    const comps = bom.components || [];
    const children: BomTreeNode[] = [];
    let materialUnitCost = 0;
    let routingUnitCost = ownRoutingCost;

    if (level < maxDepth && comps.length > 0) {
      comps.forEach((comp, idx) => {
        const linked = findBomForComponent(comp, allBoms);
        const factor = (Number(comp.qtyPer) || 0) * (1 + (Number(comp.scrapPct) || 0) / 100);
        const childExtQty = Math.round(extendedQty * factor * 1000) / 1000;
        const childKey = `${pathKey}/${comp.id || idx}`;

        if (linked) {
          if (ancestors.has(linked.id)) {
            children.push({
              key: childKey,
              level: level + 1,
              itemCode: linked.itemCode,
              partName: `${linked.partName} (Cycle detected)`,
              itemType: inferItemType(linked),
              division: linked.division,
              bom: linked,
              qtyPerParent: comp.qtyPer,
              extendedQty: childExtQty,
              uom: comp.uom || 'pcs',
              scrapPct: comp.scrapPct || 0,
              refDesignator: comp.refDesignator,
              unitCost: 0,
              materialUnitCost: 0,
              routingUnitCost: 0,
              totalUnitCost: 0,
              extendedCost: 0,
              routingHrsPerUnit: 0,
              setupHrs: 0,
              availableStock: null,
              shortageQty: 0,
              isCycle: true,
              children: [],
            });
            return;
          }
          const nextAncestors = new Set(ancestors);
          nextAncestors.add(linked.id);
          const childNode = walk(
            linked,
            level + 1,
            comp.qtyPer,
            childExtQty,
            nextAncestors,
            comp.refDesignator,
            comp.scrapPct || 0,
            childKey,
          );
          children.push(childNode);
          materialUnitCost += childNode.materialUnitCost * factor;
          routingUnitCost += childNode.routingUnitCost * factor;
        } else {
          const leafCost = Math.max(0, Number(comp.unitCost) || 0);
          const avail = findAvailableStock(comp.itemCode, inventory);
          const shortage = avail !== null ? Math.max(0, Math.round((childExtQty - avail) * 100) / 100) : 0;
          children.push({
            key: childKey,
            level: level + 1,
            itemCode: comp.itemCode,
            partName: comp.partName,
            itemType: comp.itemType || 'Purchased Component',
            qtyPerParent: comp.qtyPer,
            extendedQty: childExtQty,
            uom: comp.uom || 'pcs',
            scrapPct: comp.scrapPct || 0,
            refDesignator: comp.refDesignator,
            unitCost: leafCost,
            materialUnitCost: leafCost,
            routingUnitCost: 0,
            totalUnitCost: leafCost,
            extendedCost: Math.round(leafCost * childExtQty * 100) / 100,
            routingHrsPerUnit: 0,
            setupHrs: 0,
            availableStock: avail,
            shortageQty: shortage,
            children: [],
          });
          materialUnitCost += leafCost * factor;
        }
      });
    } else {
      materialUnitCost = Math.max(0, Number(bom.unitCost) || 0);
    }

    const totalUnitCost = Math.round((materialUnitCost + routingUnitCost) * 100) / 100;
    const avail = findAvailableStock(bom.itemCode, inventory);
    const shortage = avail !== null ? Math.max(0, Math.round((extendedQty - avail) * 100) / 100) : 0;

    return {
      key: pathKey,
      level,
      itemCode: bom.itemCode,
      partName: bom.partName,
      itemType: inferItemType(bom),
      division: bom.division,
      bom,
      qtyPerParent,
      extendedQty,
      uom: 'pcs',
      scrapPct,
      refDesignator,
      unitCost: Math.max(0, Number(bom.unitCost) || 0),
      materialUnitCost: Math.round(materialUnitCost * 100) / 100,
      routingUnitCost: Math.round(routingUnitCost * 100) / 100,
      totalUnitCost,
      extendedCost: Math.round(totalUnitCost * extendedQty * 100) / 100,
      routingHrsPerUnit: Math.round(runHrsPerUnit * 100) / 100,
      setupHrs: Math.round(setupHrs * 100) / 100,
      availableStock: avail,
      shortageQty: shortage,
      children,
    };
  };

  const initialAncestors = new Set<string>([rootBom.id]);
  return walk(rootBom, 0, 1, Math.max(1, orderQty), initialAncestors);
}

export function flattenMaterialRequirements(
  tree: BomTreeNode,
  inventory: InventoryItem[],
): MaterialRequirementRow[] {
  const map = new Map<string, MaterialRequirementRow>();

  const visit = (node: BomTreeNode, parentLabel: string) => {
    if (node.isCycle) return;
    if (node.children.length === 0 && node.level > 0) {
      const codeKey = node.itemCode.toUpperCase();
      const existing = map.get(codeKey);
      const avail = findAvailableStock(node.itemCode, inventory);
      if (existing) {
        existing.requiredQty = Math.round((existing.requiredQty + node.extendedQty) * 100) / 100;
        existing.extendedCost = Math.round(existing.requiredQty * existing.unitCost * 100) / 100;
        if (avail !== null) {
          existing.availableStock = avail;
          existing.shortageQty = Math.max(0, Math.round((existing.requiredQty - avail) * 100) / 100);
        }
        if (parentLabel && !existing.usedIn.includes(parentLabel)) {
          existing.usedIn.push(parentLabel);
        }
      } else {
        const req = Math.round(node.extendedQty * 100) / 100;
        const unitCost = node.totalUnitCost;
        map.set(codeKey, {
          itemCode: node.itemCode,
          partName: node.partName,
          itemType: node.itemType,
          uom: node.uom,
          requiredQty: req,
          unitCost,
          extendedCost: Math.round(req * unitCost * 100) / 100,
          availableStock: avail,
          shortageQty: avail !== null ? Math.max(0, Math.round((req - avail) * 100) / 100) : 0,
          usedIn: parentLabel ? [parentLabel] : [],
        });
      }
      return;
    }
    for (const child of node.children) {
      visit(child, node.itemCode);
    }
  };

  visit(tree, '');
  return Array.from(map.values()).sort((a, b) => b.shortageQty - a.shortageQty || a.itemCode.localeCompare(b.itemCode));
}

export function flattenSubAssemblies(
  tree: BomTreeNode,
  workCenters: WorkCenter[],
): SubAssemblyRequirementRow[] {
  const map = new Map<string, SubAssemblyRequirementRow>();

  const visit = (node: BomTreeNode) => {
    if (node.isCycle) return;
    if (node.level > 0 && node.bom) {
      const bom = node.bom;
      const key = bom.id;
      const ops = bom.routingOperations || [];
      const sortedOps = [...ops].sort((a, b) => a.seq - b.seq);
      const defaultWc =
        sortedOps[0]?.workCenter ||
        workCenters.find((c) => c.division === bom.division)?.name ||
        workCenters[0]?.name ||
        'Primary Cell';
      const existing = map.get(key);
      if (existing) {
        existing.requiredQty = Math.round((existing.requiredQty + node.extendedQty) * 100) / 100;
        existing.level = Math.max(existing.level, node.level);
      } else {
        const hrs = ops.reduce((s, o) => s + (Number(o.setupHrs) || 0) + (Number(o.runHrsPerUnit) || 0) * node.extendedQty, 0);
        map.set(key, {
          bomId: bom.id,
          itemCode: bom.itemCode,
          partName: bom.partName,
          division: bom.division,
          itemType: inferItemType(bom),
          level: node.level,
          requiredQty: Math.round(node.extendedQty * 100) / 100,
          defaultWorkCenter: defaultWc,
          routingOpsCount: ops.length,
          totalRoutingHrs: Math.round(hrs * 100) / 100,
          unitCost: node.totalUnitCost,
        });
      }
    }
    for (const child of node.children) {
      visit(child);
    }
  };

  visit(tree);
  return Array.from(map.values()).sort((a, b) => b.level - a.level || a.itemCode.localeCompare(b.itemCode));
}

export function flattenRolledUpRouting(
  tree: BomTreeNode,
  workCenters: WorkCenter[],
): RolledUpRoutingRow[] {
  const rows: RolledUpRoutingRow[] = [];

  // Bottom-up post-order traversal: build Level 2 -> Level 1 -> Level 0!
  const visit = (node: BomTreeNode) => {
    if (node.isCycle) return;
    for (const child of node.children) {
      visit(child);
    }
    if (!node.bom || !node.bom.routingOperations || node.bom.routingOperations.length === 0) {
      return;
    }
    const sorted = [...node.bom.routingOperations].sort((a, b) => a.seq - b.seq);
    sorted.forEach((op, idx) => {
      const setup = Number(op.setupHrs) || 0;
      const run = Number(op.runHrsPerUnit) || 0;
      const totalHrs = Math.round((setup + run * node.extendedQty) * 100) / 100;
      const rate = findWorkCenterRate(op.workCenter, workCenters);
      rows.push({
        key: `${node.key}-op-${op.id || idx}`,
        level: node.level,
        assemblyCode: node.itemCode,
        assemblyName: node.partName,
        seq: op.seq,
        operation: op.operation,
        workCenter: op.workCenter,
        division: op.division,
        setupHrs: setup,
        runHrsPerUnit: run,
        orderQty: node.extendedQty,
        totalHrs,
        hourlyRate: rate,
        estimatedCost: Math.round(totalHrs * rate * 100) / 100,
        qcRequired: Boolean(op.qcRequired),
        notes: op.notes,
      });
    });
  };

  visit(tree);
  return rows;
}

export function summarizeBomTree(
  tree: BomTreeNode,
  routingRows: RolledUpRoutingRow[],
  leafRows: MaterialRequirementRow[],
  subAssemblies: SubAssemblyRequirementRow[],
): RolledUpCostSummary {
  let maxDepth = 0;
  const walkDepth = (n: BomTreeNode) => {
    if (n.level > maxDepth) maxDepth = n.level;
    n.children.forEach(walkDepth);
  };
  walkDepth(tree);

  const totalSetupHrs = Math.round(routingRows.reduce((s, r) => s + r.setupHrs, 0) * 100) / 100;
  const totalRunHrs = Math.round(routingRows.reduce((s, r) => s + r.runHrsPerUnit * r.orderQty, 0) * 100) / 100;

  return {
    materialCost: tree.materialUnitCost,
    routingCost: tree.routingUnitCost,
    totalCost: tree.totalUnitCost,
    totalSetupHrs,
    totalRunHrs,
    maxDepth,
    totalLeafParts: leafRows.length,
    totalSubAssemblies: subAssemblies.length,
    totalOperations: routingRows.length,
  };
}
