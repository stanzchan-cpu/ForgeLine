import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, AlertTriangle, CheckCircle2, Wrench } from 'lucide-react';
import type { BOMItem, InventoryItem, MaterialPriceQuote, WorkCenter } from '../types/erp';
import {
  buildBomTree,
  flattenMaterialRequirements,
  flattenRolledUpRouting,
  flattenSubAssemblies,
  summarizeBomTree,
  type BomTreeNode,
  type SubAssemblyRequirementRow,
} from '../utils/bomTree';
import { formatCurrency, ModuleTabs, StatusText } from './ui/Primitives';

interface BomTreeExplorerProps {
  rootBom: BOMItem;
  allBoms: BOMItem[];
  workCenters: WorkCenter[];
  inventory: InventoryItem[];
  materialPrices?: MaterialPriceQuote[];
  orderQty: number;
  defaultSubTab?: 'tree' | 'materials' | 'routing';
  onPlanSubWo?: (sub: SubAssemblyRequirementRow) => void;
}

export function BomTreeExplorer({
  rootBom,
  allBoms,
  workCenters,
  inventory,
  materialPrices = [],
  orderQty,
  defaultSubTab = 'tree',
  onPlanSubWo,
}: BomTreeExplorerProps) {
  const [subTab, setSubTab] = useState<'tree' | 'materials' | 'routing'>(defaultSubTab);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const { tree, materials, subAssemblies, routingRows, summary } = useMemo(() => {
    const built = buildBomTree(rootBom, allBoms, workCenters, inventory, Math.max(1, orderQty));
    const mats = flattenMaterialRequirements(built, inventory);
    const subs = flattenSubAssemblies(built, workCenters);
    const ops = flattenRolledUpRouting(built, workCenters);
    const sum = summarizeBomTree(built, ops, mats, subs);
    return {
      tree: built,
      materials: mats,
      subAssemblies: subs,
      routingRows: ops,
      summary: sum,
    };
  }, [rootBom, allBoms, workCenters, inventory, orderQty]);

  const quoteByCode = useMemo(() => {
    const map = new Map<string, MaterialPriceQuote>();
    const rank = (q: MaterialPriceQuote) => {
      if (q.isPreferred && q.status === 'Awarded') return 4;
      if (q.status === 'Awarded') return 3;
      if (q.isPreferred && q.unitPrice > 0) return 2;
      if (q.unitPrice > 0) return 1;
      return 0;
    };
    for (const q of materialPrices) {
      const key = q.materialCode.toUpperCase();
      const existing = map.get(key);
      if (!existing || rank(q) > rank(existing)) {
        map.set(key, q);
      }
    }
    return map;
  }, [materialPrices]);

  const toggleNode = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderTreeRows = (node: BomTreeNode): React.ReactNode[] => {
    const hasKids = node.children.length > 0;
    const isCollapsed = collapsed.has(node.key);
    const indentPx = node.level * 20;

    const row = (
      <tr
        key={node.key}
        className={`hover:bg-slate-50 transition-colors ${
          node.level === 0 ? 'bg-slate-50/70 font-medium' : ''
        }`}
      >
        <td className="py-2.5 px-4 whitespace-nowrap">
          <div className="flex items-center gap-1.5" style={{ paddingLeft: `${indentPx}px` }}>
            {hasKids ? (
              <button
                type="button"
                onClick={() => toggleNode(node.key)}
                className="p-0.5 text-slate-400 hover:text-slate-900 rounded cursor-pointer"
                aria-label={isCollapsed ? 'Expand node' : 'Collapse node'}
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 inline-block text-center text-slate-300 font-mono text-[10px]">
                ·
              </span>
            )}
            <span className="font-mono text-[10px] text-slate-400 w-5 shrink-0">
              L{node.level}
            </span>
            <span className="font-mono text-xs text-slate-900">{node.itemCode}</span>
          </div>
        </td>
        <td className="py-2.5 px-4">
          <div className={`text-xs ${node.isCycle ? 'text-red-700' : 'text-slate-900'}`}>
            {node.partName}
          </div>
          <div className="text-[11px] text-slate-500">
            {node.itemType}
            {node.division ? ` · ${node.division}` : ''}
            {node.refDesignator ? ` · ${node.refDesignator}` : ''}
          </div>
        </td>
        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-xs text-slate-600 whitespace-nowrap">
          {node.level === 0 ? '—' : `${node.qtyPerParent} ${node.uom}`}
        </td>
        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-xs text-slate-900 font-medium whitespace-nowrap">
          {node.extendedQty} {node.uom}
        </td>
        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-xs text-slate-600 whitespace-nowrap">
          {node.bom && node.bom.routingOperations && node.bom.routingOperations.length > 0
            ? `${node.bom.routingOperations.length} ops`
            : '—'}
        </td>
        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-xs text-slate-900 whitespace-nowrap">
          {formatCurrency(node.totalUnitCost)}
        </td>
        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-xs text-slate-900 whitespace-nowrap">
          {formatCurrency(node.extendedCost)}
        </td>
        <td className="py-2.5 px-4 text-right whitespace-nowrap text-xs">
          {node.availableStock === null ? (
            <span className="text-slate-400">Non-stock</span>
          ) : node.shortageQty > 0 ? (
            <span className="inline-flex items-center gap-1 text-red-700 font-mono tabular-nums">
              <AlertTriangle className="w-3 h-3" />
              -{node.shortageQty}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-emerald-700 font-mono tabular-nums">
              <CheckCircle2 className="w-3 h-3" />
              {node.availableStock} avail
            </span>
          )}
        </td>
      </tr>
    );

    if (!hasKids || isCollapsed) return [row];
    return [row, ...node.children.flatMap((c) => renderTreeRows(c))];
  };

  const shortageCount = materials.filter((m) => m.shortageQty > 0).length;
  const totalRoutingCost = routingRows.reduce((s, r) => s + r.estimatedCost, 0);

  return (
    <div className="space-y-4">
      {/* Compact Roll-up Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">BOM Depth</p>
          <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {summary.maxDepth + 1} Levels
          </p>
          <p className="text-[11px] text-slate-500">
            {summary.totalSubAssemblies} sub-asm · {summary.totalLeafParts} parts
          </p>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">Material / Unit</p>
          <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(summary.materialCost)}
          </p>
          <p className="text-[11px] text-slate-500">Recursive leaf rollup</p>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">Routing / Unit</p>
          <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(summary.routingCost)}
          </p>
          <p className="text-[11px] text-slate-500">
            {summary.totalOperations} ops · {(summary.totalSetupHrs + summary.totalRunHrs).toFixed(1)}h total
          </p>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">Rolled-Up Total</p>
          <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(summary.totalCost * Math.max(1, orderQty))}
          </p>
          <p className="text-[11px] text-slate-500">
            {formatCurrency(summary.totalCost)}/unit × {Math.max(1, orderQty)}
          </p>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">Stock Readiness</p>
          <p
            className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${
              shortageCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {shortageCount > 0 ? `${shortageCount} Shortages` : 'Ready'}
          </p>
          <p className="text-[11px] text-slate-500">vs. warehouse on-hand</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            { key: 'tree', label: 'Indented BOM Tree', count: summary.totalSubAssemblies + summary.totalLeafParts },
            { key: 'routing', label: 'Rolled-Up Routing', count: routingRows.length },
            { key: 'materials', label: 'Consolidated Materials', count: materials.length },
          ]}
          active={subTab}
          onChange={(k) => setSubTab(k as 'tree' | 'materials' | 'routing')}
        />
        {subTab === 'tree' && collapsed.size > 0 && (
          <button
            type="button"
            onClick={() => setCollapsed(new Set())}
            className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Expand All
          </button>
        )}
      </div>

      {subTab === 'tree' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Level / Code</th>
                    <th className="py-2.5 px-4">Part & Type</th>
                    <th className="py-2.5 px-4 text-right">Qty / Parent</th>
                    <th className="py-2.5 px-4 text-right">Ext Qty</th>
                    <th className="py-2.5 px-4 text-right">Routing</th>
                    <th className="py-2.5 px-4 text-right">Unit Cost</th>
                    <th className="py-2.5 px-4 text-right">Ext Cost</th>
                    <th className="py-2.5 px-4 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">{renderTreeRows(tree)}</tbody>
              </table>
            </div>
          </div>

          {onPlanSubWo && subAssemblies.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <p className="text-xs font-semibold text-slate-900">
                  Sub-Assembly Work Order Explosion ({subAssemblies.length})
                </p>
                <span className="text-[11px] text-slate-500">
                  Bottom-up build order (L{summary.maxDepth} → L1)
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {subAssemblies.map((sub) => (
                  <div
                    key={sub.bomId}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-medium text-slate-900">
                        L{sub.level} · {sub.itemCode} × {sub.requiredQty}
                      </p>
                      <p className="text-xs text-slate-600 truncate">
                        {sub.partName} ({sub.division}) · {sub.routingOpsCount} ops / {sub.totalRoutingHrs}h
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPlanSubWo(sub)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Wrench className="w-3 h-3" />
                      Plan Sub-WO
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : subTab === 'routing' ? (
        routingRows.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl py-8 px-4 text-center text-xs text-slate-500">
            No structured routing operations defined yet for this assembly or its sub-assemblies. Edit the BOM to add routing operations.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Assembly</th>
                    <th className="py-2.5 px-4">Seq</th>
                    <th className="py-2.5 px-4">Operation</th>
                    <th className="py-2.5 px-4">Work Center</th>
                    <th className="py-2.5 px-4 text-right">Setup</th>
                    <th className="py-2.5 px-4 text-right">Run / Unit</th>
                    <th className="py-2.5 px-4 text-right">Qty</th>
                    <th className="py-2.5 px-4 text-right">Total Hrs</th>
                    <th className="py-2.5 px-4 text-right">Est Cost</th>
                    <th className="py-2.5 px-4">QC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {routingRows.map((r) => (
                    <tr key={r.key} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono text-slate-900">
                          L{r.level} · {r.assemblyCode}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                          {r.assemblyName}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{r.seq}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{r.operation}</div>
                        {r.notes && <div className="text-[11px] text-slate-500">{r.notes}</div>}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="text-slate-800">{r.workCenter}</div>
                        <div className="text-[11px] text-slate-500">{r.division}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600">
                        {r.setupHrs}h
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600">
                        {r.runHrsPerUnit}h
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                        {r.orderQty}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 font-medium">
                        {r.totalHrs}h
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                        {formatCurrency(r.estimatedCost)}
                      </td>
                      <td className="py-2.5 px-4">
                        {r.qcRequired ? <StatusText status="QA Inspection" /> : <span className="text-slate-400">—</span>}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-medium text-xs">
                    <td colSpan={7} className="py-2.5 px-4 text-slate-700 text-right">
                      Total Bottom-Up Routing
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                      {(summary.totalSetupHrs + summary.totalRunHrs).toFixed(2)}h
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                      {formatCurrency(totalRoutingCost)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : materials.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl py-8 px-4 text-center text-xs text-slate-500">
          No child components defined yet. Add sub-assemblies, fabricated parts, or raw materials in the BOM editor.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Part Code</th>
                  <th className="py-2.5 px-4">Description & Type</th>
                  <th className="py-2.5 px-4">Used In</th>
                  <th className="py-2.5 px-4 text-right">Required</th>
                  <th className="py-2.5 px-4 text-right">On-Hand Avail</th>
                  <th className="py-2.5 px-4 text-right">Shortage</th>
                  <th className="py-2.5 px-4">Sourced Supplier</th>
                  <th className="py-2.5 px-4 text-right">Ext Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {materials.map((m) => {
                  const quote = quoteByCode.get(m.itemCode.toUpperCase());
                  const hasQuoteDiff =
                    quote &&
                    quote.unitPrice > 0 &&
                    Math.abs(quote.unitPrice - m.unitCost) >= 0.01;
                  return (
                    <tr key={m.itemCode} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {m.itemCode}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="text-slate-900">{m.partName}</div>
                        <div className="text-[11px] text-slate-500">{m.itemType}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                        {m.usedIn.join(', ') || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 font-medium whitespace-nowrap">
                        {m.requiredQty} {m.uom}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                        {m.availableStock !== null ? `${m.availableStock} ${m.uom}` : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                        {m.availableStock === null ? (
                          <span className="text-slate-400">Buy / Unstocked</span>
                        ) : m.shortageQty > 0 ? (
                          <span className="text-red-700 font-medium">-{m.shortageQty} {m.uom}</span>
                        ) : (
                          <span className="text-emerald-700">OK</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {quote ? (
                          quote.unitPrice > 0 ? (
                            <div>
                              <div className="text-slate-800">{quote.vendorName}</div>
                              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                                {formatCurrency(quote.unitPrice, quote.currency)}/{quote.uom}
                                {hasQuoteDiff && (
                                  <span
                                    className={`ml-1.5 ${
                                      quote.unitPrice > m.unitCost
                                        ? 'text-red-700'
                                        : 'text-emerald-700'
                                    }`}
                                  >
                                    (BOM {formatCurrency(m.unitCost)})
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-amber-700 font-medium">RFQ Open</span>
                          )
                        ) : (
                          <span className="text-slate-400">Not quoted</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatCurrency(m.extendedCost)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
