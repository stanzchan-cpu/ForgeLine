import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  History,
  GitBranch,
  ArrowUp,
  ArrowDown,
  Layers,
  Upload,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import {
  BUY_ITEM_CATEGORIES,
  getBuyItemCategory,
  getSimpleItemCategory,
  SIMPLE_ITEM_CATEGORIES,
  type BOMComponent,
  type BOMItem,
  type BOMItemType,
  type BuyItemCategory,
  type DepreciationMethod,
  type Division,
  type RoutingOperation,
  type SimpleItemCategory,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import {
  buildBomTree,
  findWorkCenterRate,
  formatRoutingSummary,
  inferItemType,
  wouldCreateCycle,
} from '../utils/bomTree';
import { MULTI_LEVEL_BOM_SEEDS } from '../utils/multiLevelBomSeed';
import { BomTreeExplorer } from './BomTreeExplorer';
import { DataImportModal } from './DataImportPanel';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  formatCurrency,
  inputCls,
  Modal,
  ModuleTabs,
  ReadOnlyNotice,
  StatusText,
} from './ui/Primitives';

export function EngineeringModule() {
  const {
    boms,
    workCenters,
    inventory,
    materialPrices,
    auditLogs,
    activeDivisions,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    notify,
  } = useErp();
  const editable = canManageMaster('boms');

  const [tab, setTab] = useState<'registry' | 'explorer'>('registry');
  const [selectedBomId, setSelectedBomId] = useState<string>('');
  const [buildQty, setBuildQty] = useState<number>(1);
  const [historyTarget, setHistoryTarget] = useState<BOMItem | null>(null);
  const [search, setSearch] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<'All' | Division>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [upgrading, setUpgrading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'details' | 'components' | 'routing'>('details');
  const [showOptionalBuyDetails, setShowOptionalBuyDetails] = useState(false);
  const [editing, setEditing] = useState<BOMItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    itemCode: '',
    partName: '',
    itemType: 'Finished Machine' as BOMItemType,
    buyCategory: 'Consumable' as BuyItemCategory,
    usefulLifeYears: 5,
    depreciationMethod: 'Straight-Line' as DepreciationMethod,
    division: activeDivisions[0] as Division,
    material: '',
    revision: 'Rev A',
    drawingRef: '',
    routingSteps: '',
    unitCost: 0,
    sellingPrice: 0,
    leadTimeDays: 14,
    componentsCount: 0,
    status: 'Draft' as BOMItem['status'],
    components: [] as BOMComponent[],
    routingOperations: [] as RoutingOperation[],
  });

  // Draft controls for adding a new component row
  const [compPickId, setCompPickId] = useState<string>('');
  const [customComp, setCustomComp] = useState({
    itemCode: '',
    partName: '',
    itemType: 'Purchased Component' as Exclude<BOMItemType, 'Finished Machine'>,
    qtyPer: 1,
    uom: 'pcs',
    unitCost: 0,
    scrapPct: 0,
    refDesignator: '',
  });

  const hasMultiLevelData = useMemo(
    () =>
      boms.some(
        (b) =>
          (b.components && b.components.length > 0) ||
          (b.routingOperations && b.routingOperations.length > 0),
      ),
    [boms],
  );

  useEffect(() => {
    if (divisionFilter !== 'All' && !activeDivisions.includes(divisionFilter)) {
      setDivisionFilter('All');
    }
  }, [activeDivisions, divisionFilter]);

  const sortedForExplorer = useMemo(() => {
    const rank = (t: BOMItemType) => {
      if (t === 'Finished Machine') return 0;
      if (t === 'Sub-Assembly') return 1;
      if (t === 'Fabricated Part') return 2;
      return 3;
    };
    return [...boms].sort(
      (a, b) => rank(inferItemType(a)) - rank(inferItemType(b)) || a.itemCode.localeCompare(b.itemCode),
    );
  }, [boms]);

  const activeExplorerBom = useMemo(() => {
    if (selectedBomId) {
      const found = boms.find((b) => b.id === selectedBomId);
      if (found) return found;
    }
    return sortedForExplorer[0] || null;
  }, [selectedBomId, boms, sortedForExplorer]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return boms.filter((b) => {
      if (divisionFilter !== 'All' && b.division !== divisionFilter) return false;
      if (categoryFilter !== 'All') {
        const cat = getSimpleItemCategory(inferItemType(b));
        if (categoryFilter.startsWith('BUY:')) {
          const targetBuy = categoryFilter.slice(4) as BuyItemCategory;
          if (cat !== 'Buy Item' || getBuyItemCategory(b) !== targetBuy) return false;
        } else if (cat !== categoryFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        b.itemCode.toLowerCase().includes(q) ||
        b.partName.toLowerCase().includes(q) ||
        b.material.toLowerCase().includes(q) ||
        b.drawingRef.toLowerCase().includes(q)
      );
    });
  }, [boms, search, divisionFilter, categoryFilter]);

  const formCategory = getSimpleItemCategory(form.itemType);
  const isBuyItem = formCategory === 'Buy Item';

  const liveRollup = useMemo(() => {
    const fakeBom: BOMItem = {
      id: editing?.id || 'draft-bom',
      ownerId: editing?.ownerId || 'draft',
      itemCode: form.itemCode || 'DRAFT',
      partName: form.partName || 'Draft',
      itemType: form.itemType,
      division: form.division,
      material: form.material,
      revision: form.revision,
      drawingRef: form.drawingRef,
      routingSteps: form.routingSteps,
      components: form.components,
      routingOperations: form.routingOperations,
      unitCost: form.unitCost,
      sellingPrice: form.sellingPrice,
      leadTimeDays: form.leadTimeDays,
      componentsCount: form.components.length,
      status: form.status,
    };
    return buildBomTree(fakeBom, boms, workCenters, inventory, 1);
  }, [editing, form, boms, workCenters, inventory]);

  const openExplorer = (bomId: string) => {
    setSelectedBomId(bomId);
    setTab('explorer');
  };

  const openNew = () => {
    const defaultDiv = activeDivisions[0];
    setEditing(null);
    setModalTab('details');
    setShowOptionalBuyDetails(false);
    setCompPickId('');
    setForm({
      itemCode: `BUY-${100 + boms.length}`,
      partName: '',
      itemType: 'Purchased Component',
      buyCategory: 'Consumable',
      usefulLifeYears: 5,
      depreciationMethod: 'Straight-Line',
      division: defaultDiv,
      material: '',
      revision: '',
      drawingRef: '',
      routingSteps: '',
      unitCost: 0,
      sellingPrice: 0,
      leadTimeDays: 7,
      componentsCount: 0,
      status: 'Released',
      components: [],
      routingOperations: [],
    });
    setModalOpen(true);
  };

  const selectSimpleCategory = (cat: SimpleItemCategory) => {
    if (cat === 'Buy Item') {
      setModalTab('details');
      setForm((prev) => ({
        ...prev,
        itemType:
          prev.itemType === 'Raw Material' ? 'Raw Material' : 'Purchased Component',
        itemCode:
          !editing && /^(EP|HF|SA-ASM)-/.test(prev.itemCode)
            ? `BUY-${100 + boms.length}`
            : prev.itemCode,
        status: !editing ? 'Released' : prev.status,
      }));
    } else if (cat === 'Half Finish') {
      setForm((prev) => ({
        ...prev,
        itemType:
          prev.itemType === 'Fabricated Part' ? 'Fabricated Part' : 'Sub-Assembly',
        itemCode:
          !editing && /^(BUY|EP|SA-ASM)-/.test(prev.itemCode)
            ? `HF-${100 + boms.length}`
            : prev.itemCode,
        revision: prev.revision || 'Rev A',
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        itemType: 'Finished Machine',
        itemCode:
          !editing && /^(BUY|HF|SA-ASM)-/.test(prev.itemCode)
            ? `EP-${100 + boms.length}`
            : prev.itemCode,
        revision: prev.revision || 'Rev A',
      }));
    }
  };

  const openEdit = (b: BOMItem) => {
    const resolvedType = inferItemType(b);
    setEditing(b);
    setModalTab('details');
    setShowOptionalBuyDetails(false);
    setCompPickId('');
    setForm({
      itemCode: b.itemCode,
      partName: b.partName,
      itemType: resolvedType,
      buyCategory: getBuyItemCategory(b),
      usefulLifeYears: typeof b.usefulLifeYears === 'number' ? b.usefulLifeYears : 5,
      depreciationMethod: b.depreciationMethod || 'Straight-Line',
      division: b.division,
      material: b.material,
      revision: b.revision,
      drawingRef: b.drawingRef,
      routingSteps: b.routingSteps,
      unitCost: b.unitCost,
      sellingPrice: b.sellingPrice,
      leadTimeDays: b.leadTimeDays,
      componentsCount: b.components?.length ?? b.componentsCount,
      status: b.status,
      components: b.components ? b.components.map((c) => ({ ...c })) : [],
      routingOperations: b.routingOperations
        ? b.routingOperations.map((o) => ({ ...o })).sort((a, z) => a.seq - z.seq)
        : [],
    });
    setModalOpen(true);
  };

  const addLinkedComponent = () => {
    if (!compPickId) return;
    const child = boms.find((b) => b.id === compPickId);
    if (!child) return;
    if (wouldCreateCycle(editing?.id, child.id, boms)) {
      notify('error', `Cannot link ${child.itemCode}: it would create a circular BOM reference.`);
      return;
    }
    const childType = inferItemType(child);
    const mappedType: Exclude<BOMItemType, 'Finished Machine'> =
      childType === 'Finished Machine' ? 'Sub-Assembly' : childType;
    setForm((prev) => ({
      ...prev,
      components: [
        ...prev.components,
        {
          id: generateDocId('cmp'),
          childBomId: child.id,
          itemCode: child.itemCode,
          partName: child.partName,
          itemType: mappedType,
          qtyPer: 1,
          uom: 'pcs',
          unitCost: child.unitCost,
          scrapPct: 0,
          refDesignator: '',
        },
      ],
    }));
    setCompPickId('');
  };

  const addCustomComponent = () => {
    const code = customComp.itemCode.trim();
    const name = customComp.partName.trim();
    if (!code || !name) {
      notify('error', 'Enter both an Item Code and Part Name for the component.');
      return;
    }
    setForm((prev) => ({
      ...prev,
      components: [
        ...prev.components,
        {
          id: generateDocId('cmp'),
          itemCode: code.slice(0, 40),
          partName: name.slice(0, 140),
          itemType: customComp.itemType,
          qtyPer: Math.max(0.01, Number(customComp.qtyPer) || 1),
          uom: customComp.uom.trim().slice(0, 16) || 'pcs',
          unitCost: Math.max(0, Number(customComp.unitCost) || 0),
          scrapPct: Math.min(50, Math.max(0, Number(customComp.scrapPct) || 0)),
          refDesignator: customComp.refDesignator.trim().slice(0, 40),
        },
      ],
    }));
    setCustomComp({
      itemCode: '',
      partName: '',
      itemType: 'Purchased Component',
      qtyPer: 1,
      uom: 'pcs',
      unitCost: 0,
      scrapPct: 0,
      refDesignator: '',
    });
  };

  const updateComponent = (idx: number, patch: Partial<BOMComponent>) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const removeComponent = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.filter((_, i) => i !== idx),
    }));
  };

  const addRoutingOp = () => {
    const maxSeq = form.routingOperations.reduce((m, o) => Math.max(m, o.seq), 0);
    const defaultWc =
      workCenters.find((w) => w.division === form.division) || workCenters[0];
    setForm((prev) => ({
      ...prev,
      routingOperations: [
        ...prev.routingOperations,
        {
          id: generateDocId('op'),
          seq: maxSeq + 10,
          operation: '',
          workCenter: defaultWc?.name || 'Primary Cell',
          division: defaultWc?.division || prev.division,
          setupHrs: 0.5,
          runHrsPerUnit: 1,
          qcRequired: false,
          notes: '',
        },
      ],
    }));
  };

  const updateRoutingOp = (idx: number, patch: Partial<RoutingOperation>) => {
    setForm((prev) => ({
      ...prev,
      routingOperations: prev.routingOperations.map((o, i) => (i === idx ? { ...o, ...patch } : o)),
    }));
  };

  const moveRoutingOp = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= form.routingOperations.length) return;
    setForm((prev) => {
      const copy = [...prev.routingOperations];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return {
        ...prev,
        routingOperations: copy.map((o, i) => ({ ...o, seq: (i + 1) * 10 })),
      };
    });
  };

  const removeRoutingOp = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      routingOperations: prev.routingOperations
        .filter((_, i) => i !== idx)
        .map((o, i) => ({ ...o, seq: (i + 1) * 10 })),
    }));
  };

  const applyMultiLevelTemplates = async () => {
    setUpgrading(true);
    try {
      for (const def of MULTI_LEVEL_BOM_SEEDS) {
        const { id, ...fields } = def;
        const existing = boms.find((b) => b.id === id);
        if (existing) {
          await updateRecord('boms', id, fields);
        } else {
          await createRecord('boms', id, fields);
        }
      }
      notify('success', 'Loaded 3-level Machine Assembly & Automation BOMs with structured routings.');
      setSelectedBomId('bom-auto-gantry');
      setTab('explorer');
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setUpgrading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const buyMode = getSimpleItemCategory(form.itemType) === 'Buy Item';
      const cleanOps = buyMode
        ? []
        : form.routingOperations
            .filter((o) => o.operation.trim().length > 0)
            .map((o, idx) => ({
              id: o.id || generateDocId('op'),
              seq: Number(o.seq) > 0 ? Number(o.seq) : (idx + 1) * 10,
              operation: o.operation.trim().slice(0, 120),
              workCenter: o.workCenter.trim().slice(0, 120) || 'Primary Cell',
              division: o.division,
              setupHrs: Math.max(0, Number(o.setupHrs) || 0),
              runHrsPerUnit: Math.max(0, Number(o.runHrsPerUnit) || 0),
              qcRequired: Boolean(o.qcRequired),
              notes: (o.notes || '').trim().slice(0, 160),
            }));

      const cleanComps = buyMode
        ? []
        : form.components.map((c) => ({
            id: c.id || generateDocId('cmp'),
            ...(c.childBomId ? { childBomId: c.childBomId } : {}),
            itemCode: c.itemCode.trim().slice(0, 40),
            partName: c.partName.trim().slice(0, 140),
            itemType: c.itemType,
            qtyPer: Math.max(0.01, Number(c.qtyPer) || 1),
            uom: c.uom.trim().slice(0, 16) || 'pcs',
            unitCost: Math.max(0, Number(c.unitCost) || 0),
            scrapPct: Math.min(50, Math.max(0, Number(c.scrapPct) || 0)),
            refDesignator: (c.refDesignator || '').trim().slice(0, 40),
          }));

      const routingSummary = buyMode
        ? ''
        : cleanOps.length > 0
          ? formatRoutingSummary(cleanOps)
          : form.routingSteps.trim().slice(0, 240);

      const stdUnitCost =
        !buyMode && (cleanComps.length > 0 || cleanOps.length > 0)
          ? Math.max(0, liveRollup.totalUnitCost)
          : Math.max(0, Number(form.unitCost) || 0);

      const payload: Record<string, unknown> = {
        itemCode: form.itemCode.trim().slice(0, 40),
        partName: form.partName.trim().slice(0, 160),
        itemType: form.itemType,
        division: form.division || activeDivisions[0],
        material: form.material.trim().slice(0, 100),
        revision: form.revision.trim().slice(0, 16),
        drawingRef: form.drawingRef.trim().slice(0, 60),
        routingSteps: routingSummary,
        components: cleanComps,
        routingOperations: cleanOps,
        unitCost: stdUnitCost,
        sellingPrice: buyMode ? 0 : Math.max(0, Number(form.sellingPrice) || 0),
        leadTimeDays: Math.max(0, Number(form.leadTimeDays) || 0),
        componentsCount: buyMode ? 0 : cleanComps.length > 0 ? cleanComps.length : Math.max(0, Number(form.componentsCount) || 0),
        status: form.status,
      };
      if (buyMode) {
        payload.buyCategory = form.buyCategory;
        if (form.buyCategory === 'Fixed Asset') {
          payload.usefulLifeYears = Math.min(100, Math.max(0, Number(form.usefulLifeYears) || 0));
          payload.depreciationMethod = form.depreciationMethod;
        } else if (editing && typeof editing.usefulLifeYears === 'number') {
          payload.usefulLifeYears = 0;
        }
      }

      if (editing) {
        await updateRecord('boms', editing.id, payload);
        notify('success', `Updated item ${payload.itemCode}.`);
      } else {
        await createRecord('boms', generateDocId('bom'), payload);
        notify('success', `Added ${getSimpleItemCategory(form.itemType)} ${payload.itemCode}.`);
      }
      setModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Items &amp; Engineering</h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage End Products, Half-Finished items, and Buy Items (consumables, raw stock, and purchased parts).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {editable && !hasMultiLevelData && boms.length > 0 && (
            <button
              type="button"
              disabled={upgrading}
              onClick={() => void applyMultiLevelTemplates()}
              className={btnSecondary}
            >
              <Layers className="w-3.5 h-3.5" />
              {upgrading ? 'Applying Templates...' : 'Load Multi-Level Demo BOMs'}
            </button>
          )}
          {editable && (
            <button type="button" onClick={() => setImportOpen(true)} className={btnSecondary}>
              <Upload className="w-3.5 h-3.5" />
              Import Items / BOM
            </button>
          )}
          {editable && (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Add Item
            </button>
          )}
        </div>
      </div>

      {!editable && (
        <ReadOnlyNotice department="Engineering" ownerLabel="Items & BOMs" />
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            { key: 'registry', label: 'Item & BOM Registry', count: boms.length },
            { key: 'explorer', label: 'Multi-Level BOM Explorer' },
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'registry' | 'explorer')}
        />

        {tab === 'registry' ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item or drawing..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-44 sm:w-52"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="All">All Categories</option>
              {SIMPLE_ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
              <optgroup label="Buy Item Usage">
                {BUY_ITEM_CATEGORIES.map((bc) => (
                  <option key={bc.value} value={`BUY:${bc.value}`}>
                    {bc.label}
                  </option>
                ))}
              </optgroup>
            </select>
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value as 'All' | Division)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="All">All Divisions</option>
              {activeDivisions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={activeExplorerBom?.id || ''}
              onChange={(e) => setSelectedBomId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] min-w-[260px]"
            >
              {sortedForExplorer.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.itemCode} — {b.partName} ({inferItemType(b)})
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>Build Qty</span>
              <input
                type="number"
                min={1}
                value={buildQty}
                onChange={(e) => setBuildQty(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </label>
          </div>
        )}
      </div>

      {tab === 'explorer' ? (
        activeExplorerBom ? (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-slate-500">
                  {activeExplorerBom.itemCode} · {activeExplorerBom.revision} · {activeExplorerBom.drawingRef}
                </p>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  {activeExplorerBom.partName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inferItemType(activeExplorerBom)} · {activeExplorerBom.division} · List {formatCurrency(activeExplorerBom.sellingPrice)}
                </p>
              </div>
              {editable && (
                <button
                  type="button"
                  onClick={() => openEdit(activeExplorerBom)}
                  className={btnSecondary}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit BOM & Routing
                </button>
              )}
            </div>
            <BomTreeExplorer
              rootBom={activeExplorerBom}
              allBoms={boms}
              workCenters={workCenters}
              inventory={inventory}
              materialPrices={materialPrices}
              orderQty={buildQty}
            />
          </div>
        ) : (
          <EmptyState
            title="No assemblies available"
            description="Create a Finished Machine, Sub-Assembly, or Fabricated Part to explore its multi-level BOM tree and rolled-up routing."
            actionLabel={editable ? 'Add First BOM Item' : undefined}
            onAction={editable ? openNew : undefined}
          />
        )
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No BOM items registered"
          description="Define multi-level machine assemblies, nested sub-assemblies, fabricated parts, and structured routing operations."
          actionLabel={editable ? 'Add First BOM Item' : undefined}
          onAction={editable ? openNew : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Item Code</th>
                  <th className="py-2.5 px-4">Part & Structure</th>
                  <th className="py-2.5 px-4">Division</th>
                  <th className="py-2.5 px-4">Routing Summary</th>
                  <th className="py-2.5 px-4 text-right">Rolled Cost</th>
                  <th className="py-2.5 px-4 text-right">List Price</th>
                  <th className="py-2.5 px-4 text-right">Margin</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((b) => {
                  const itemType = inferItemType(b);
                  const simpleCat = getSimpleItemCategory(itemType);
                  const isBuy = simpleCat === 'Buy Item';
                  const rolled = isBuy ? null : buildBomTree(b, boms, workCenters, inventory, 1);
                  const effectiveCost = isBuy ? b.unitCost : rolled!.totalUnitCost;
                  const marginPct =
                    !isBuy && b.sellingPrice > 0
                      ? (((b.sellingPrice - effectiveCost) / b.sellingPrice) * 100).toFixed(1)
                      : null;
                  const opsCount = b.routingOperations?.length ?? 0;
                  const compCount = b.components?.length ?? b.componentsCount;
                  return (
                    <tr key={b.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {b.itemCode}
                        {!isBuy && b.revision && (
                          <span className="text-slate-400 ml-1.5">{b.revision}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{b.partName}</div>
                        <div className="text-[11px] text-slate-500">
                          {isBuy
                            ? (() => {
                                const bc = getBuyItemCategory(b);
                                const depNote =
                                  bc === 'Fixed Asset' && b.usefulLifeYears
                                    ? ` · ${b.usefulLifeYears}y ${b.depreciationMethod || 'Straight-Line'}`
                                    : '';
                                return `Buy Item · ${bc}${depNote}${b.material ? ` · ${b.material}` : ''}`;
                              })()
                            : `${simpleCat} · ${compCount} children${b.drawingRef ? ` · ${b.drawingRef}` : ''}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {isBuy ? <span className="text-slate-400">—</span> : b.division}
                      </td>
                      <td className="py-3 px-4 max-w-[240px]">
                        {isBuy ? (
                          <div className="text-slate-400">
                            {b.leadTimeDays > 0 ? `Lead ${b.leadTimeDays}d` : '—'}
                          </div>
                        ) : (
                          <>
                            <div className="text-slate-800 truncate">{b.routingSteps || '—'}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {opsCount > 0 ? `${opsCount} ops · ${rolled!.routingHrsPerUnit}h/u` : b.material || '—'}
                            </div>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {formatCurrency(effectiveCost)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {isBuy && b.sellingPrice <= 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          formatCurrency(b.sellingPrice)
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap ${
                          marginPct !== null && Number(marginPct) < 20 ? 'text-amber-700' : 'text-slate-700'
                        }`}
                      >
                        {marginPct !== null ? `${marginPct}%` : <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={b.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {!isBuy && (
                            <button
                              type="button"
                              onClick={() => openExplorer(b.id)}
                              className="p-1.5 text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              title="Open multi-level BOM tree & routing"
                            >
                              <GitBranch className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(b)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="View audit history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {editable && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(b)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit BOM & routing"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('boms', b.id)
                                    .then(() => notify('success', `Deleted ${b.itemCode}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                title="Delete BOM"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Multi-Tab Item / BOM Editor Modal */}
      <Modal
        open={modalOpen}
        title={
          editing
            ? `Edit ${editing.itemCode} — ${editing.partName}`
            : `New ${formCategory}`
        }
        subtitle={
          isBuyItem
            ? 'Quick entry for purchased parts, raw materials, consumables, or office supplies (only Code and Name are required).'
            : 'Define manufacturing items with optional BOM components, CAD drawings, and routing steps.'
        }
        onClose={() => setModalOpen(false)}
        maxWidth={isBuyItem ? 'max-w-2xl' : 'max-w-4xl'}
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
          {/* Simplified 3-Choice Item Category Selector */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  key: 'End Product' as SimpleItemCategory,
                  desc: 'Finished goods to sell',
                },
                {
                  key: 'Half Finish' as SimpleItemCategory,
                  desc: 'Sub-assembly / WIP part',
                },
                {
                  key: 'Buy Item' as SimpleItemCategory,
                  desc: 'Purchased / supplies / raw',
                },
              ]
            ).map((opt) => {
              const active = formCategory === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => selectSimpleCategory(opt.key)}
                  className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-semibold leading-tight">{opt.key}</p>
                  <p
                    className={`text-[10px] mt-0.5 leading-tight ${
                      active ? 'text-blue-700/80' : 'text-slate-500'
                    }`}
                  >
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {!isBuyItem && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ModuleTabs
                tabs={[
                  { key: 'details', label: 'Details' },
                  { key: 'components', label: 'BOM Components', count: form.components.length },
                  { key: 'routing', label: 'Routing Operations', count: form.routingOperations.length },
                ]}
                active={modalTab}
                onChange={(k) => setModalTab(k as 'details' | 'components' | 'routing')}
              />
              <div className="text-xs font-mono tabular-nums text-slate-600">
                Rolled Cost: <strong className="text-slate-900">{formatCurrency(liveRollup.totalUnitCost)}</strong>
                <span className="text-slate-400 mx-1.5">|</span>
                Mat {formatCurrency(liveRollup.materialUnitCost)} + Ops {formatCurrency(liveRollup.routingUnitCost)}
              </div>
            </div>
          )}

          {(isBuyItem || modalTab === 'details') && isBuyItem && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Item Code" required>
                  <input
                    type="text"
                    required
                    value={form.itemCode}
                    onChange={(e) => setForm({ ...form, itemCode: e.target.value })}
                    placeholder="e.g. BUY-MRK-01"
                    className={`${inputCls} font-mono`}
                  />
                </Field>
                <Field label="Usage / Purpose" required>
                  <select
                    value={form.buyCategory}
                    onChange={(e) => {
                      const nextBuy = e.target.value as BuyItemCategory;
                      setForm((prev) => ({
                        ...prev,
                        buyCategory: nextBuy,
                        itemType:
                          nextBuy === 'Consumable' || nextBuy === 'Fixed Asset'
                            ? 'Purchased Component'
                            : prev.itemType === 'Raw Material'
                              ? 'Raw Material'
                              : 'Purchased Component',
                      }));
                    }}
                    className={inputCls}
                  >
                    {BUY_ITEM_CATEGORIES.map((bc) => (
                      <option key={bc.value} value={bc.value}>
                        {bc.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Status">
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as BOMItem['status'] })}
                    className={inputCls}
                  >
                    <option value="Released">Released (Ready to Order)</option>
                    <option value="Draft">Draft</option>
                    <option value="Obsolete">Obsolete</option>
                  </select>
                </Field>
              </div>
              <p className="text-[11px] text-slate-500 -mt-2">
                {BUY_ITEM_CATEGORIES.find((b) => b.value === form.buyCategory)?.hint}
                {' · '}Description can also be adjusted per PR/PO (e.g. color or model).
              </p>
              <Field label="Item Name / Description" required>
                <input
                  type="text"
                  required
                  value={form.partName}
                  onChange={(e) => setForm({ ...form, partName: e.target.value })}
                  placeholder={
                    form.buyCategory === 'Fixed Asset'
                      ? 'e.g. Office Laptop, Air Compressor, Packaging Machine'
                      : form.buyCategory === 'Consumable'
                        ? 'e.g. Marker Pen, Dust Bin, Sweeper, Safety Gloves'
                        : 'e.g. Cutting Oil, Aluminum Bar, Packaging Tape'
                  }
                  className={inputCls}
                />
              </Field>
              {form.buyCategory === 'Production Material' && (
                <Field label="Material Classification">
                  <select
                    value={form.itemType === 'Raw Material' ? 'Raw Material' : 'Purchased Component'}
                    onChange={(e) => setForm({ ...form, itemType: e.target.value as BOMItemType })}
                    className={inputCls}
                  >
                    <option value="Purchased Component">Purchased Part / Component</option>
                    <option value="Raw Material">Raw Material</option>
                  </select>
                </Field>
              )}
              {form.buyCategory === 'Fixed Asset' && (
                <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/50 space-y-3">
                  <p className="text-xs font-semibold text-slate-900">Asset Depreciation Settings</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Useful Life (Years)">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={form.usefulLifeYears}
                        onChange={(e) =>
                          setForm({ ...form, usefulLifeYears: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </Field>
                    <Field label="Depreciation Method">
                      <select
                        value={form.depreciationMethod}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            depreciationMethod: e.target.value as DepreciationMethod,
                          })
                        }
                        className={inputCls}
                      >
                        <option value="Straight-Line">Straight-Line</option>
                        <option value="Declining Balance">Declining Balance</option>
                      </select>
                    </Field>
                  </div>
                  {Number(form.unitCost) > 0 && Number(form.usefulLifeYears) > 0 && (
                    <p className="text-[11px] font-mono text-slate-700">
                      Est. Annual Depreciation:{' '}
                      <strong>
                        {formatCurrency(
                          (Number(form.unitCost) || 0) / Math.max(1, Number(form.usefulLifeYears) || 1),
                        )}
                        /yr
                      </strong>{' '}
                      ({(100 / Math.max(1, Number(form.usefulLifeYears) || 1)).toFixed(1)}% per year)
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Estimated Unit Cost (Optional)">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.unitCost}
                    onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </Field>
                <Field label="Lead Time in Days (Optional)">
                  <input
                    type="number"
                    min={0}
                    value={form.leadTimeDays}
                    onChange={(e) => setForm({ ...form, leadTimeDays: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </Field>
              </div>
              <div className="border border-slate-200 rounded-lg bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setShowOptionalBuyDetails((v) => !v)}
                  className="w-full px-3.5 py-2 text-left text-[11px] font-medium text-slate-600 hover:text-slate-900 flex items-center justify-between cursor-pointer"
                >
                  <span>Optional details (brand / spec, division, reference code)</span>
                  <span className="text-slate-400">{showOptionalBuyDetails ? 'Hide' : 'Show'}</span>
                </button>
                {showOptionalBuyDetails && (
                  <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-200">
                    <Field label="Brand / Material Spec">
                      <input
                        type="text"
                        value={form.material}
                        onChange={(e) => setForm({ ...form, material: e.target.value })}
                        placeholder="Optional"
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Reference / Drawing No.">
                      <input
                        type="text"
                        value={form.drawingRef}
                        onChange={(e) => setForm({ ...form, drawingRef: e.target.value })}
                        placeholder="Optional"
                        className={`${inputCls} font-mono`}
                      />
                    </Field>
                    <Field label="Division">
                      <select
                        value={form.division}
                        onChange={(e) => setForm({ ...form, division: e.target.value as Division })}
                        className={inputCls}
                      >
                        {editing && !activeDivisions.includes(form.division) && (
                          <option value={form.division}>{form.division} (Inactive)</option>
                        )}
                        {activeDivisions.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                )}
              </div>
            </div>
          )}

          {!isBuyItem && modalTab === 'details' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <Field label="Item Code" required>
                  <input
                    type="text"
                    required
                    value={form.itemCode}
                    onChange={(e) => setForm({ ...form, itemCode: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </Field>
                <Field label={formCategory === 'Half Finish' ? 'Sub-Type' : 'Category'}>
                  {formCategory === 'Half Finish' ? (
                    <select
                      value={form.itemType === 'Fabricated Part' ? 'Fabricated Part' : 'Sub-Assembly'}
                      onChange={(e) => setForm({ ...form, itemType: e.target.value as BOMItemType })}
                      className={inputCls}
                    >
                      <option value="Sub-Assembly">Sub-Assembly</option>
                      <option value="Fabricated Part">Fabricated Part</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      readOnly
                      value="End Product"
                      className={`${inputCls} bg-slate-50 text-slate-600`}
                    />
                  )}
                </Field>
                <Field label="Revision (Optional)">
                  <input
                    type="text"
                    value={form.revision}
                    onChange={(e) => setForm({ ...form, revision: e.target.value })}
                    placeholder="e.g. Rev A"
                    className={`${inputCls} font-mono`}
                  />
                </Field>
                <Field label="Status" required>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as BOMItem['status'] })}
                    className={inputCls}
                  >
                    <option value="Draft">Draft</option>
                    <option value="Released">Released</option>
                    <option value="Obsolete">Obsolete</option>
                  </select>
                </Field>
              </div>
              <Field label="Item / Assembly Name" required>
                <input
                  type="text"
                  required
                  value={form.partName}
                  onChange={(e) => setForm({ ...form, partName: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Manufacturing Division" required>
                  <select
                    value={form.division}
                    onChange={(e) => setForm({ ...form, division: e.target.value as Division })}
                    className={inputCls}
                  >
                    {editing && !activeDivisions.includes(form.division) && (
                      <option value={form.division}>{form.division} (Inactive)</option>
                    )}
                    {activeDivisions.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Material / Build Spec (Optional)">
                  <input
                    type="text"
                    value={form.material}
                    onChange={(e) => setForm({ ...form, material: e.target.value })}
                    placeholder="Optional"
                    className={inputCls}
                  />
                </Field>
                <Field label="CAD Drawing Ref (Optional)">
                  <input
                    type="text"
                    value={form.drawingRef}
                    onChange={(e) => setForm({ ...form, drawingRef: e.target.value })}
                    className={`${inputCls} font-mono`}
                    placeholder="Optional"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field
                  label={
                    form.components.length > 0 || form.routingOperations.length > 0
                      ? 'Base Cost (Auto Rolled-Up)'
                      : 'Std Unit Cost'
                  }
                >
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={form.components.length > 0 || form.routingOperations.length > 0}
                    value={
                      form.components.length > 0 || form.routingOperations.length > 0
                        ? liveRollup.totalUnitCost
                        : form.unitCost
                    }
                    onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums disabled:bg-slate-100`}
                  />
                </Field>
                <Field label="List Selling Price (Optional)">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.sellingPrice}
                    onChange={(e) => setForm({ ...form, sellingPrice: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </Field>
                <Field label="Lead Time (Days)">
                  <input
                    type="number"
                    min={0}
                    value={form.leadTimeDays}
                    onChange={(e) => setForm({ ...form, leadTimeDays: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </Field>
              </div>
            </div>
          )}

          {modalTab === 'components' && (
            <div className="space-y-4">
              {/* Link existing BOM item (Sub-Assembly / Fabricated Part) */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <p className="text-xs font-semibold text-slate-900">
                  Link Existing Sub-Assembly or Fabricated Part (Multi-Level)
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={compPickId}
                    onChange={(e) => setCompPickId(e.target.value)}
                    className={`${inputCls} flex-1`}
                  >
                    <option value="">Choose an existing BOM item...</option>
                    {boms
                      .filter((b) => b.id !== editing?.id)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.itemCode} — {b.partName} ({inferItemType(b)})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={addLinkedComponent}
                    disabled={!compPickId}
                    className={btnSecondary}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Link Child BOM
                  </button>
                </div>
              </div>

              {/* Add custom raw material / bought-out part */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <p className="text-xs font-semibold text-slate-900">
                  Or Add Raw Material / Purchased Component
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <input
                    type="text"
                    placeholder="SKU / Code"
                    value={customComp.itemCode}
                    onChange={(e) => setCustomComp({ ...customComp, itemCode: e.target.value })}
                    className={`${inputCls} font-mono text-xs py-1.5`}
                  />
                  <input
                    type="text"
                    placeholder="Description"
                    value={customComp.partName}
                    onChange={(e) => setCustomComp({ ...customComp, partName: e.target.value })}
                    className={`${inputCls} text-xs py-1.5 col-span-1 sm:col-span-2`}
                  />
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    placeholder="Qty"
                    value={customComp.qtyPer}
                    onChange={(e) => setCustomComp({ ...customComp, qtyPer: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums text-xs py-1.5`}
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="Unit $"
                    value={customComp.unitCost}
                    onChange={(e) => setCustomComp({ ...customComp, unitCost: Number(e.target.value) })}
                    className={`${inputCls} font-mono tabular-nums text-xs py-1.5`}
                  />
                  <button
                    type="button"
                    onClick={addCustomComponent}
                    className={btnSecondary}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              </div>

              {form.components.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6 border border-dashed border-slate-200 rounded-lg">
                  No child components added. Add sub-assemblies, fabricated parts, or raw materials above.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500 font-medium">
                          <th className="py-2 px-3">Code & Ref</th>
                          <th className="py-2 px-3">Description</th>
                          <th className="py-2 px-3 text-right">Qty/Parent</th>
                          <th className="py-2 px-3">UOM</th>
                          <th className="py-2 px-3 text-right">Scrap %</th>
                          <th className="py-2 px-3 text-right">Cost</th>
                          <th className="py-2 px-3" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {form.components.map((c, idx) => (
                          <tr key={c.id || idx}>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <div className="font-mono font-medium text-slate-900">
                                {c.itemCode}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {c.childBomId ? 'Linked Sub-BOM' : c.itemType}
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="text-slate-900">{c.partName}</div>
                              <input
                                type="text"
                                placeholder="Ref designator (e.g. Axis-Z)"
                                value={c.refDesignator || ''}
                                onChange={(e) => updateComponent(idx, { refDesignator: e.target.value })}
                                className="mt-1 px-2 py-0.5 text-[11px] border border-slate-200 rounded w-full max-w-[180px]"
                              />
                            </td>
                            <td className="py-2 px-3 text-right">
                              <input
                                type="number"
                                min={0.01}
                                step="0.01"
                                value={c.qtyPer}
                                onChange={(e) => updateComponent(idx, { qtyPer: Number(e.target.value) })}
                                className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={c.uom}
                                onChange={(e) => updateComponent(idx, { uom: e.target.value })}
                                className="w-14 px-2 py-1 text-xs border border-slate-300 rounded"
                              />
                            </td>
                            <td className="py-2 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                max={50}
                                step="0.5"
                                value={c.scrapPct}
                                onChange={(e) => updateComponent(idx, { scrapPct: Number(e.target.value) })}
                                className="w-14 px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {c.childBomId ? (
                                <span className="text-slate-500">Auto</span>
                              ) : (
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={c.unitCost}
                                  onChange={(e) => updateComponent(idx, { unitCost: Number(e.target.value) })}
                                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded"
                                />
                              )}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => removeComponent(idx)}
                                className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {modalTab === 'routing' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Define sequential operations for fabricating, wiring, integrating, and testing this item.
                </p>
                <button type="button" onClick={addRoutingOp} className={btnSecondary}>
                  <Plus className="w-3.5 h-3.5" />
                  Add Operation
                </button>
              </div>

              {form.routingOperations.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6 border border-dashed border-slate-200 rounded-lg">
                  No routing operations yet. Click "Add Operation" to build the step-by-step manufacturing route.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {form.routingOperations.map((op, idx) => {
                    const rate = findWorkCenterRate(op.workCenter, workCenters);
                    const estRunCost = (Number(op.runHrsPerUnit) || 0) * rate;
                    return (
                      <div
                        key={op.id || idx}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5"
                      >
                        <div className="grid grid-cols-12 gap-2 items-center">
                          <input
                            type="number"
                            min={1}
                            value={op.seq}
                            onChange={(e) => updateRoutingOp(idx, { seq: Number(e.target.value) })}
                            className="col-span-2 sm:col-span-1 px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                            title="Sequence"
                          />
                          <input
                            type="text"
                            placeholder="Operation name (e.g. Harness Wiring)"
                            value={op.operation}
                            onChange={(e) => updateRoutingOp(idx, { operation: e.target.value })}
                            className="col-span-10 sm:col-span-5 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                          />
                          <select
                            value={op.workCenter}
                            onChange={(e) => {
                              const picked = workCenters.find((w) => w.name === e.target.value);
                              updateRoutingOp(idx, {
                                workCenter: e.target.value,
                                ...(picked ? { division: picked.division } : {}),
                              });
                            }}
                            className="col-span-8 sm:col-span-4 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                          >
                            {workCenters.map((wc) => (
                              <option key={wc.id} value={wc.name}>
                                {wc.name} ({formatCurrency(wc.hourlyRate)}/h)
                              </option>
                            ))}
                            {!workCenters.some((wc) => wc.name === op.workCenter) && (
                              <option value={op.workCenter}>{op.workCenter}</option>
                            )}
                          </select>
                          <div className="col-span-4 sm:col-span-2 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => moveRoutingOp(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-slate-400 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveRoutingOp(idx, 1)}
                              disabled={idx === form.routingOperations.length - 1}
                              className="p-1 text-slate-400 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeRoutingOp(idx)}
                              className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center text-xs">
                          <label className="sm:col-span-2 flex items-center gap-1.5 text-slate-600">
                            <span>Setup</span>
                            <input
                              type="number"
                              min={0}
                              step="0.25"
                              value={op.setupHrs}
                              onChange={(e) => updateRoutingOp(idx, { setupHrs: Number(e.target.value) })}
                              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                            />
                            <span>h</span>
                          </label>
                          <label className="sm:col-span-3 flex items-center gap-1.5 text-slate-600">
                            <span>Run/u</span>
                            <input
                              type="number"
                              min={0}
                              step="0.25"
                              value={op.runHrsPerUnit}
                              onChange={(e) => updateRoutingOp(idx, { runHrsPerUnit: Number(e.target.value) })}
                              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                            />
                            <span>h ({formatCurrency(estRunCost)})</span>
                          </label>
                          <label className="sm:col-span-2 inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={op.qcRequired}
                              onChange={(e) => updateRoutingOp(idx, { qcRequired: e.target.checked })}
                              className="rounded border-slate-300"
                            />
                            QC Gate
                          </label>
                          <input
                            type="text"
                            placeholder="Work instructions / tolerance note"
                            value={op.notes || ''}
                            onChange={(e) => updateRoutingOp(idx, { notes: e.target.value })}
                            className="col-span-2 sm:col-span-5 px-2.5 py-1 text-xs bg-white border border-slate-300 rounded"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving
                ? 'Saving...'
                : editing
                  ? isBuyItem
                    ? 'Update Item'
                    : 'Update BOM & Routing'
                  : isBuyItem
                    ? 'Save Buy Item'
                    : 'Save BOM & Routing'}
            </button>
          </div>
        </form>
      </Modal>

      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.itemCode}` : ''}
        logs={
          historyTarget
            ? auditLogs.filter((l) => l.entityType === 'boms' && l.recordId === historyTarget.id)
            : []
        }
        onClose={() => setHistoryTarget(null)}
      />
      <DataImportModal
        open={importOpen}
        defaultDataset="multiLevelBom"
        title="Import Items & Multi-Level BOM"
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
}
