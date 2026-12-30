import React, { useMemo, useState } from 'react';
import {
  DollarSign,
  History,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Database,
  Download,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import {
  MATERIAL_PRICE_CATEGORIES,
  type BOMItem,
  type MaterialPriceCategory,
  type MaterialPriceQuote,
  type MaterialPriceStatus,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { MATERIAL_PRICE_SEEDS } from '../utils/materialPriceSeed';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  formatCurrency,
  inputCls,
  Modal,
  StatusText,
} from './ui/Primitives';

interface SourcingCandidate {
  code: string;
  name: string;
  category: MaterialPriceCategory;
  uom: string;
  refCost: number;
  source: string;
}

interface MaterialSourcingTabProps {
  canEditSourcing: boolean;
  canPo: boolean;
  openCreateSignal: number;
  onCreatePoFromQuote: (quote: MaterialPriceQuote) => void;
}

function getDefaultValidUntil(): string {
  const d = new Date();
  d.setDate(d.getDate() + 90);
  return d.toISOString().slice(0, 10);
}

export function MaterialSourcingTab({
  canEditSourcing,
  canPo,
  openCreateSignal,
  onCreatePoFromQuote,
}: MaterialSourcingTabProps) {
  const {
    materialPrices,
    vendors,
    inventory,
    boms,
    auditLogs,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    canExportCsv,
    notify,
  } = useErp();

  const canSyncBoms = canManageMaster('boms');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | MaterialPriceStatus>('All');
  const [preferredOnly, setPreferredOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seedingQuotes, setSeedingQuotes] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<MaterialPriceQuote | null>(null);

  // Full quote editor modal
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<MaterialPriceQuote | null>(null);
  const [syncInvOnSave, setSyncInvOnSave] = useState(true);
  const [syncBomOnSave, setSyncBomOnSave] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    materialCode: '',
    materialName: '',
    category: 'Raw Material' as MaterialPriceCategory,
    uom: 'pcs',
    vendorId: '',
    quoteRef: '',
    unitPrice: 0,
    currency: 'USD' as MaterialPriceQuote['currency'],
    moq: 1,
    leadTimeDays: 10,
    validUntil: getDefaultValidUntil(),
    isPreferred: false,
    status: 'Quoted' as MaterialPriceStatus,
    notes: '',
  });

  // Focused "Update Purchase Price" modal
  const [priceModalTarget, setPriceModalTarget] = useState<MaterialPriceQuote | null>(null);
  const [priceForm, setPriceForm] = useState({
    newUnitPrice: 0,
    quoteRef: '',
    leadTimeDays: 10,
    validUntil: getDefaultValidUntil(),
    status: 'Awarded' as MaterialPriceStatus,
    setPreferred: true,
    syncInventory: true,
    syncBoms: true,
    notes: '',
  });

  // React to header "+ Add Quote / RFQ" click
  const [lastSignal, setLastSignal] = useState(openCreateSignal);
  if (openCreateSignal !== lastSignal) {
    setLastSignal(openCreateSignal);
    setEditingQuote(null);
    setSyncInvOnSave(true);
    setSyncBomOnSave(false);
    setQuoteForm({
      materialCode: '',
      materialName: '',
      category: 'Raw Material',
      uom: 'pcs',
      vendorId: vendors[0]?.id || '',
      quoteRef: `RFQ-2027-${840 + materialPrices.length}`,
      unitPrice: 0,
      currency: 'USD',
      moq: 1,
      leadTimeDays: vendors[0]?.leadTimeDays || 10,
      validUntil: getDefaultValidUntil(),
      isPreferred: true,
      status: 'Quoted',
      notes: '',
    });
    setQuoteModalOpen(true);
  }

  // Build deduplicated list of raw materials & purchased components from Inventory + BOM leaves
  const sourcingCandidates = useMemo<SourcingCandidate[]>(() => {
    const map = new Map<string, SourcingCandidate>();
    for (const inv of inventory) {
      if (inv.category === 'Finished Good' || inv.category === 'Sub-Assembly') continue;
      const key = inv.sku.toUpperCase();
      map.set(key, {
        code: inv.sku,
        name: inv.itemName,
        category: inv.category === 'Fastener' ? 'Fastener' : inv.category === 'Component' ? 'Purchased Component' : 'Raw Material',
        uom: inv.uom,
        refCost: inv.unitCost,
        source: 'Inventory',
      });
    }
    for (const bom of boms) {
      for (const comp of bom.components || []) {
        if (comp.childBomId) continue;
        if (comp.itemType === 'Sub-Assembly' || comp.itemType === 'Fabricated Part') continue;
        const key = comp.itemCode.toUpperCase();
        if (!map.has(key)) {
          map.set(key, {
            code: comp.itemCode,
            name: comp.partName,
            category: comp.itemType === 'Raw Material' ? 'Raw Material' : 'Purchased Component',
            uom: comp.uom || 'pcs',
            refCost: comp.unitCost,
            source: bom.itemCode,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [inventory, boms]);

  const unquotedCandidates = useMemo(() => {
    const quotedCodes = new Set(materialPrices.map((m) => m.materialCode.toUpperCase()));
    return sourcingCandidates.filter((c) => !quotedCodes.has(c.code.toUpperCase()));
  }, [sourcingCandidates, materialPrices]);

  const stats = useMemo(() => {
    const awardedCount = materialPrices.filter((m) => m.status === 'Awarded').length;
    const distinctMaterials = new Set(
      materialPrices.filter((m) => m.status === 'Awarded').map((m) => m.materialCode.toUpperCase()),
    ).size;
    const openRfqCount = materialPrices.filter((m) => m.status === 'RFQ Open' || m.status === 'Quoted').length;
    return {
      awardedCount,
      distinctMaterials,
      openRfqCount,
      unquotedCount: unquotedCandidates.length,
    };
  }, [materialPrices, unquotedCandidates]);

  const filteredQuotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...materialPrices]
      .filter((m) => {
        if (statusFilter !== 'All' && m.status !== statusFilter) return false;
        if (preferredOnly && !m.isPreferred) return false;
        if (!q) return true;
        return (
          m.materialCode.toLowerCase().includes(q) ||
          m.materialName.toLowerCase().includes(q) ||
          m.vendorName.toLowerCase().includes(q) ||
          m.quoteRef.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const cmp = a.materialCode.localeCompare(b.materialCode);
        if (cmp !== 0) return cmp;
        return Number(b.isPreferred) - Number(a.isPreferred);
      });
  }, [materialPrices, search, statusFilter, preferredOnly]);

  const openNewQuote = (candidate?: SourcingCandidate) => {
    setEditingQuote(null);
    setSyncInvOnSave(true);
    setSyncBomOnSave(false);
    setQuoteForm({
      materialCode: candidate?.code || '',
      materialName: candidate?.name || '',
      category: candidate?.category || 'Raw Material',
      uom: candidate?.uom || 'pcs',
      vendorId: vendors[0]?.id || '',
      quoteRef: `RFQ-2027-${840 + materialPrices.length}`,
      unitPrice: candidate?.refCost || 0,
      currency: 'USD',
      moq: 1,
      leadTimeDays: vendors[0]?.leadTimeDays || 10,
      validUntil: getDefaultValidUntil(),
      isPreferred: true,
      status: candidate ? 'RFQ Open' : 'Quoted',
      notes: candidate ? `Sourced from ${candidate.source}` : '',
    });
    setQuoteModalOpen(true);
  };

  const openEditQuote = (m: MaterialPriceQuote) => {
    setEditingQuote(m);
    setSyncInvOnSave(m.status === 'Awarded' && m.isPreferred);
    setSyncBomOnSave(false);
    setQuoteForm({
      materialCode: m.materialCode,
      materialName: m.materialName,
      category: m.category,
      uom: m.uom,
      vendorId: m.vendorId,
      quoteRef: m.quoteRef,
      unitPrice: m.unitPrice,
      currency: m.currency,
      moq: m.moq,
      leadTimeDays: m.leadTimeDays,
      validUntil: m.validUntil,
      isPreferred: m.isPreferred,
      status: m.status,
      notes: m.notes,
    });
    setQuoteModalOpen(true);
  };

  const openUpdatePrice = (m: MaterialPriceQuote) => {
    setPriceModalTarget(m);
    setPriceForm({
      newUnitPrice: m.unitPrice > 0 ? m.unitPrice : m.previousPrice || 0,
      quoteRef: m.quoteRef,
      leadTimeDays: m.leadTimeDays,
      validUntil: m.validUntil || getDefaultValidUntil(),
      status: 'Awarded',
      setPreferred: true,
      syncInventory: true,
      syncBoms: canSyncBoms,
      notes: m.notes,
    });
  };

  const syncDownstreamPrices = async (
    materialCode: string,
    newUnitPrice: number,
    doInventory: boolean,
    doBoms: boolean,
  ): Promise<{ invUpdated: number; bomUpdated: number }> => {
    let invUpdated = 0;
    let bomUpdated = 0;
    const codeUpper = materialCode.trim().toUpperCase();

    if (doInventory) {
      const matchedInv = inventory.filter((i) => i.sku.toUpperCase() === codeUpper);
      for (const inv of matchedInv) {
        if (Math.abs(inv.unitCost - newUnitPrice) >= 0.001) {
          await updateRecord('inventory', inv.id, { unitCost: newUnitPrice });
          invUpdated += 1;
        }
      }
    }

    if (doBoms && canSyncBoms) {
      const affectedBoms: BOMItem[] = boms.filter((b) =>
        (b.components || []).some((c) => !c.childBomId && c.itemCode.toUpperCase() === codeUpper),
      );
      for (const bom of affectedBoms) {
        const nextComponents = (bom.components || []).map((c) =>
          !c.childBomId && c.itemCode.toUpperCase() === codeUpper
            ? { ...c, unitCost: newUnitPrice }
            : c,
        );
        await updateRecord('boms', bom.id, { components: nextComponents });
        bomUpdated += 1;
      }
    }

    return { invUpdated, bomUpdated };
  };

  const demoteCompetingPreferred = async (materialCode: string, excludeId?: string) => {
    const codeUpper = materialCode.trim().toUpperCase();
    const competitors = materialPrices.filter(
      (m) => m.id !== excludeId && m.isPreferred && m.materialCode.toUpperCase() === codeUpper,
    );
    for (const comp of competitors) {
      await updateRecord('materialPrices', comp.id, { isPreferred: false });
    }
  };

  const saveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const vendor = vendors.find((v) => v.id === quoteForm.vendorId);
    if (!vendor) {
      notify('error', 'Select a supplier from the Vendors Master registry.');
      return;
    }
    const cleanCode = quoteForm.materialCode.trim().slice(0, 40).toUpperCase();
    if (!cleanCode) {
      notify('error', 'Enter a material code / SKU.');
      return;
    }
    setSaving(true);
    try {
      const nextPrice = Math.max(0, Math.round((Number(quoteForm.unitPrice) || 0) * 100) / 100);
      const prevPrice = editingQuote
        ? editingQuote.unitPrice > 0 && Math.abs(editingQuote.unitPrice - nextPrice) >= 0.001
          ? editingQuote.unitPrice
          : editingQuote.previousPrice
        : nextPrice;

      const targetId = editingQuote ? editingQuote.id : generateDocId('mp');
      const payload = {
        materialCode: cleanCode,
        materialName: quoteForm.materialName.trim().slice(0, 160),
        category: quoteForm.category,
        uom: quoteForm.uom.trim().slice(0, 16) || 'pcs',
        vendorId: vendor.id,
        vendorName: vendor.companyName,
        quoteRef: quoteForm.quoteRef.trim().slice(0, 48),
        unitPrice: nextPrice,
        previousPrice: prevPrice,
        currency: quoteForm.currency,
        moq: Math.max(0, Number(quoteForm.moq) || 0),
        leadTimeDays: Math.max(0, Number(quoteForm.leadTimeDays) || 0),
        validUntil: quoteForm.validUntil.trim().slice(0, 32),
        isPreferred: Boolean(quoteForm.isPreferred),
        status: quoteForm.status,
        notes: quoteForm.notes.trim().slice(0, 240),
      };

      if (payload.isPreferred) {
        await demoteCompetingPreferred(cleanCode, editingQuote?.id);
      }

      if (editingQuote) {
        await updateRecord('materialPrices', targetId, payload);
      } else {
        await createRecord('materialPrices', targetId, payload);
      }

      let syncNote = '';
      if (payload.status === 'Awarded' && payload.isPreferred && nextPrice > 0 && (syncInvOnSave || syncBomOnSave)) {
        const res = await syncDownstreamPrices(cleanCode, nextPrice, syncInvOnSave, syncBomOnSave);
        const parts: string[] = [];
        if (res.invUpdated > 0) parts.push(`${res.invUpdated} inventory SKU`);
        if (res.bomUpdated > 0) parts.push(`${res.bomUpdated} BOM`);
        if (parts.length > 0) syncNote = ` Synced to ${parts.join(' & ')}.`;
      }

      notify(
        'success',
        `${editingQuote ? 'Updated' : 'Recorded'} supplier quote for ${cleanCode}.${syncNote}`,
      );
      setQuoteModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmUpdatePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceModalTarget) return;
    const nextPrice = Math.max(0, Math.round((Number(priceForm.newUnitPrice) || 0) * 100) / 100);
    setSaving(true);
    try {
      if (priceForm.setPreferred) {
        await demoteCompetingPreferred(priceModalTarget.materialCode, priceModalTarget.id);
      }

      const prevPrice =
        priceModalTarget.unitPrice > 0
          ? priceModalTarget.unitPrice
          : priceModalTarget.previousPrice;

      await updateRecord('materialPrices', priceModalTarget.id, {
        unitPrice: nextPrice,
        previousPrice: prevPrice,
        quoteRef: priceForm.quoteRef.trim().slice(0, 48),
        leadTimeDays: Math.max(0, Number(priceForm.leadTimeDays) || 0),
        validUntil: priceForm.validUntil.trim().slice(0, 32),
        status: priceForm.status,
        isPreferred: priceForm.setPreferred,
        notes: priceForm.notes.trim().slice(0, 240),
      });

      const shouldSync = priceForm.status === 'Awarded' && priceForm.setPreferred && nextPrice > 0;
      const syncRes = shouldSync
        ? await syncDownstreamPrices(
            priceModalTarget.materialCode,
            nextPrice,
            priceForm.syncInventory,
            priceForm.syncBoms,
          )
        : { invUpdated: 0, bomUpdated: 0 };

      const parts: string[] = [];
      if (syncRes.invUpdated > 0) parts.push(`${syncRes.invUpdated} inventory item`);
      if (syncRes.bomUpdated > 0) parts.push(`${syncRes.bomUpdated} BOM`);

      notify(
        'success',
        `Updated ${priceModalTarget.materialCode} purchase price to ${formatCurrency(nextPrice, priceModalTarget.currency)}.${
          parts.length > 0 ? ` Synced to ${parts.join(' and ')}.` : ''
        }`,
      );
      setPriceModalTarget(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const loadSampleQuotes = async () => {
    if (vendors.length === 0) {
      notify('error', 'Add at least one vendor first before loading sample quotes.');
      return;
    }
    setSeedingQuotes(true);
    try {
      let created = 0;
      const existingIds = new Set(materialPrices.map((m) => m.id));
      for (const seed of MATERIAL_PRICE_SEEDS) {
        if (existingIds.has(seed.id)) continue;
        const matchedVendor =
          vendors.find((v) => v.id === seed.vendorId) ||
          vendors.find((v) => v.companyName === seed.vendorName) ||
          vendors[0];
        const { id, ...fields } = seed;
        await createRecord('materialPrices', id, {
          ...fields,
          vendorId: matchedVendor.id,
          vendorName: matchedVendor.companyName,
        });
        created += 1;
      }
      notify('success', `Loaded ${created} sample raw material supplier quotes.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSeedingQuotes(false);
    }
  };

  const matchedInvForPriceModal = useMemo(() => {
    if (!priceModalTarget) return [];
    const code = priceModalTarget.materialCode.toUpperCase();
    return inventory.filter((i) => i.sku.toUpperCase() === code);
  }, [priceModalTarget, inventory]);

  const matchedBomsForPriceModal = useMemo(() => {
    if (!priceModalTarget) return [];
    const code = priceModalTarget.materialCode.toUpperCase();
    return boms.filter((b) =>
      (b.components || []).some((c) => !c.childBomId && c.itemCode.toUpperCase() === code),
    );
  }, [priceModalTarget, boms]);

  const priceVariancePreview = useMemo(() => {
    if (!priceModalTarget) return null;
    const base = priceModalTarget.unitPrice > 0 ? priceModalTarget.unitPrice : priceModalTarget.previousPrice;
    const next = Number(priceForm.newUnitPrice) || 0;
    if (base <= 0) return null;
    const diff = next - base;
    const pct = (diff / base) * 100;
    return { base, diff, pct };
  }, [priceModalTarget, priceForm.newUnitPrice]);

  return (
    <div className="space-y-4">
      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Awarded Purchase Prices</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {stats.awardedCount}
          </p>
          <p className="text-[11px] text-slate-500">
            Covering {stats.distinctMaterials} unique raw materials / parts
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Pending RFQs / Quotes</p>
          <p
            className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${
              stats.openRfqCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {stats.openRfqCount}
          </p>
          <p className="text-[11px] text-slate-500">Awaiting supplier price or award</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Unquoted BOM Materials</p>
          <p
            className={`text-xl font-semibold font-mono tabular-nums mt-0.5 ${
              stats.unquotedCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {stats.unquotedCount}
          </p>
          <p className="text-[11px] text-slate-500">From multi-level BOMs &amp; inventory</p>
        </div>
      </div>

      {/* Actionable Unquoted BOM Materials Strip */}
      {canEditSourcing && unquotedCandidates.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs font-semibold text-slate-900">
              BOM Materials Needing Supplier Quotes ({unquotedCandidates.length})
            </p>
            <span className="text-[11px] text-slate-500">
              Create an RFQ or record negotiated purchase price
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {unquotedCandidates.slice(0, 6).map((c) => (
              <div
                key={c.code}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium text-slate-900 truncate">
                    {c.code}
                  </p>
                  <p className="text-[11px] text-slate-600 truncate">{c.name}</p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    Ref est: {formatCurrency(c.refCost)} / {c.uom}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openNewQuote(c)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Source
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, supplier, RFQ..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-56"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'All' | MaterialPriceStatus)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="All">All Statuses</option>
            <option value="Awarded">Awarded</option>
            <option value="Quoted">Quoted</option>
            <option value="RFQ Open">RFQ Open</option>
            <option value="Expired">Expired</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={preferredOnly}
              onChange={(e) => setPreferredOnly(e.target.checked)}
              className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
            />
            Preferred suppliers only
          </label>
        </div>

        <div className="flex items-center gap-2.5">
          {canExportCsv && filteredQuotes.length > 0 && (
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'forgeline-material-prices',
                  ['Material Code', 'Description', 'Category', 'UOM', 'Supplier', 'Quote Ref', 'MOQ', 'Lead Time (d)', 'Unit Price', 'Previous Price', 'Currency', 'Preferred', 'Valid Until', 'Status'],
                  filteredQuotes.map((m) => [
                    m.materialCode,
                    m.materialName,
                    m.category,
                    m.uom,
                    m.vendorName,
                    m.quoteRef,
                    m.moq,
                    m.leadTimeDays,
                    m.unitPrice,
                    m.previousPrice,
                    m.currency,
                    m.isPreferred ? 'Yes' : 'No',
                    m.validUntil,
                    m.status,
                  ]),
                )
              }
              className={btnSecondary}
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {canEditSourcing && materialPrices.length === 0 && vendors.length > 0 && (
            <button
              type="button"
              disabled={seedingQuotes}
              onClick={() => void loadSampleQuotes()}
              className={btnSecondary}
            >
              <Database className="w-3.5 h-3.5" />
              {seedingQuotes ? 'Loading...' : 'Load Sample Material Quotes'}
            </button>
          )}
        </div>
      </div>

      {/* Material Price Catalog Table */}
      {filteredQuotes.length === 0 ? (
        <EmptyState
          title="No raw material quotes found"
          description="Track supplier RFQs, compare vendor quotes, update negotiated purchase prices, and sync approved costs directly into Inventory and BOMs."
          actionLabel={canEditSourcing ? 'Add Supplier Quote' : undefined}
          onAction={canEditSourcing ? () => openNewQuote() : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Material / SKU</th>
                  <th className="py-2.5 px-4">Supplier</th>
                  <th className="py-2.5 px-4">Quote Ref &amp; Valid</th>
                  <th className="py-2.5 px-4 text-right">MOQ / Lead</th>
                  <th className="py-2.5 px-4 text-right">Unit Purchase Price</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredQuotes.map((m) => {
                  const hasPrev = m.previousPrice > 0 && m.unitPrice > 0 && Math.abs(m.unitPrice - m.previousPrice) >= 0.01;
                  const diff = m.unitPrice - m.previousPrice;
                  const pct = m.previousPrice > 0 ? (diff / m.previousPrice) * 100 : 0;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono font-medium text-slate-900 whitespace-nowrap">
                          {m.materialCode}
                        </div>
                        <div className="text-slate-700 truncate max-w-[230px]">{m.materialName}</div>
                        <div className="text-[11px] text-slate-400">
                          {m.category} · per {m.uom}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-slate-900">{m.vendorName}</div>
                        {m.isPreferred && (
                          <div className="text-[11px] font-medium text-emerald-700">
                            Preferred Supplier
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-slate-800">{m.quoteRef || '—'}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          Valid: {m.validUntil}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        <div>
                          {m.moq} {m.uom}
                        </div>
                        <div className="text-[11px] text-slate-500">{m.leadTimeDays}d lead</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                        {m.unitPrice <= 0 && m.status === 'RFQ Open' ? (
                          <span className="text-amber-700 font-sans font-medium">Awaiting price</span>
                        ) : (
                          <>
                            <div className="font-semibold text-slate-900">
                              {formatCurrency(m.unitPrice, m.currency)}
                            </div>
                            {hasPrev && (
                              <div
                                className={`text-[10px] ${
                                  diff > 0 ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {diff > 0 ? '+' : ''}
                                {formatCurrency(diff, m.currency)} ({diff > 0 ? '+' : ''}
                                {pct.toFixed(1)}%)
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={m.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canEditSourcing && (
                            <button
                              type="button"
                              onClick={() => openUpdatePrice(m)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              title="Update supplier purchase price & sync to system"
                            >
                              <DollarSign className="w-3 h-3" />
                              Update Price
                            </button>
                          )}
                          {canPo && m.unitPrice > 0 && (
                            <button
                              type="button"
                              onClick={() => onCreatePoFromQuote(m)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              title="Create draft Purchase Order from this quote"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              PO
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(m)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="View price audit history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {canEditSourcing && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditQuote(m)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit quote details"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('materialPrices', m.id)
                                    .then(() =>
                                      notify('success', `Removed quote for ${m.materialCode}.`),
                                    )
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                title="Delete quote"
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

      {/* Focused Update Purchase Price Modal */}
      <Modal
        open={Boolean(priceModalTarget)}
        title={
          priceModalTarget
            ? `Update Purchase Price — ${priceModalTarget.materialCode}`
            : ''
        }
        subtitle={
          priceModalTarget
            ? `${priceModalTarget.materialName} · Supplier: ${priceModalTarget.vendorName}`
            : undefined
        }
        onClose={() => setPriceModalTarget(null)}
        maxWidth="max-w-lg"
      >
        {priceModalTarget && (
          <form onSubmit={(e) => void confirmUpdatePrice(e)} className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between text-xs">
              <div>
                <p className="text-slate-500">Current Recorded Price</p>
                <p className="font-mono text-base font-semibold text-slate-900 mt-0.5">
                  {priceModalTarget.unitPrice > 0
                    ? formatCurrency(priceModalTarget.unitPrice, priceModalTarget.currency)
                    : 'Not quoted yet'}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {priceModalTarget.uom}
                  </span>
                </p>
              </div>
              <StatusText status={priceModalTarget.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={`New Purchase Price (${priceModalTarget.currency})`} required>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={priceForm.newUnitPrice}
                  onChange={(e) =>
                    setPriceForm({ ...priceForm, newUnitPrice: Number(e.target.value) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                />
                {priceVariancePreview && (
                  <p
                    className={`text-[11px] font-mono mt-1 ${
                      priceVariancePreview.diff > 0
                        ? 'text-red-700'
                        : priceVariancePreview.diff < 0
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {priceVariancePreview.diff === 0
                      ? 'No price change'
                      : `${priceVariancePreview.diff > 0 ? '+' : ''}${formatCurrency(
                          priceVariancePreview.diff,
                          priceModalTarget.currency,
                        )} (${priceVariancePreview.diff > 0 ? '+' : ''}${priceVariancePreview.pct.toFixed(
                          1,
                        )}%) vs ${formatCurrency(
                          priceVariancePreview.base,
                          priceModalTarget.currency,
                        )}`}
                  </p>
                )}
              </Field>
              <Field label="Supplier Quote Ref" required>
                <input
                  type="text"
                  required
                  maxLength={48}
                  value={priceForm.quoteRef}
                  onChange={(e) => setPriceForm({ ...priceForm, quoteRef: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Lead Time (Days)" required>
                <input
                  type="number"
                  min={0}
                  required
                  value={priceForm.leadTimeDays}
                  onChange={(e) =>
                    setPriceForm({ ...priceForm, leadTimeDays: Number(e.target.value) })
                  }
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field label="Valid Until" required>
                <input
                  type="date"
                  required
                  value={priceForm.validUntil}
                  onChange={(e) => setPriceForm({ ...priceForm, validUntil: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Quote Status" required>
                <select
                  value={priceForm.status}
                  onChange={(e) =>
                    setPriceForm({ ...priceForm, status: e.target.value as MaterialPriceStatus })
                  }
                  className={inputCls}
                >
                  <option value="Awarded">Awarded</option>
                  <option value="Quoted">Quoted</option>
                  <option value="RFQ Open">RFQ Open</option>
                  <option value="Expired">Expired</option>
                </select>
              </Field>
            </div>

            <Field label="Price Update Notes">
              <input
                type="text"
                maxLength={240}
                value={priceForm.notes}
                onChange={(e) => setPriceForm({ ...priceForm, notes: e.target.value })}
                placeholder="Reason for price change, MOQ break, contract ref..."
                className={inputCls}
              />
            </Field>

            <div className="space-y-2.5 pt-2 border-t border-slate-200 text-xs">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={priceForm.setPreferred}
                  onChange={(e) =>
                    setPriceForm({ ...priceForm, setPreferred: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    Set as Preferred Supplier for {priceModalTarget.materialCode}
                  </span>
                  <span className="block text-slate-500 text-[11px]">
                    Demotes competing quotes for this SKU so POs and BOMs use this price.
                  </span>
                </span>
              </label>

              <label
                className={`flex items-start gap-2 ${
                  matchedInvForPriceModal.length === 0 ? 'opacity-50' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={matchedInvForPriceModal.length === 0}
                  checked={priceForm.syncInventory && matchedInvForPriceModal.length > 0}
                  onChange={(e) =>
                    setPriceForm({ ...priceForm, syncInventory: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    Sync unit cost to Inventory Master
                  </span>
                  <span className="block text-slate-500 text-[11px]">
                    {matchedInvForPriceModal.length > 0
                      ? `Updates ${matchedInvForPriceModal.map((i) => `${i.sku} ($${i.unitCost} → $${priceForm.newUnitPrice || 0})`).join(', ')}.`
                      : 'No matching SKU found in warehouse Inventory.'}
                  </span>
                </span>
              </label>

              <label
                className={`flex items-start gap-2 ${
                  !canSyncBoms || matchedBomsForPriceModal.length === 0
                    ? 'opacity-50'
                    : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!canSyncBoms || matchedBomsForPriceModal.length === 0}
                  checked={
                    canSyncBoms &&
                    priceForm.syncBoms &&
                    matchedBomsForPriceModal.length > 0
                  }
                  onChange={(e) =>
                    setPriceForm({ ...priceForm, syncBoms: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    Sync unit cost into BOM components
                  </span>
                  <span className="block text-slate-500 text-[11px]">
                    {matchedBomsForPriceModal.length === 0
                      ? 'This SKU is not referenced as a direct leaf item in any BOM.'
                      : !canSyncBoms
                        ? `Requires Items & BOMs permission to overwrite ${matchedBomsForPriceModal.length} BOM(s); live preferred price will still display in BOM Explorer.`
                        : `Updates component cost inside ${matchedBomsForPriceModal.map((b) => b.itemCode).join(', ')}.`}
                  </span>
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setPriceModalTarget(null)}
                className={btnSecondary}
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? 'Updating...' : 'Save & Update Price'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Full Add / Edit Material Quote Modal */}
      <Modal
        open={quoteModalOpen}
        title={
          editingQuote
            ? `Edit Quote — ${editingQuote.materialCode}`
            : 'Add Raw Material Quote / RFQ'
        }
        subtitle="Record supplier quotation details, pricing, MOQ, and lead time. All changes are audit logged."
        onClose={() => setQuoteModalOpen(false)}
      >
        <form onSubmit={(e) => void saveQuote(e)} className="space-y-4">
          {!editingQuote && sourcingCandidates.length > 0 && (
            <Field label="Pre-fill from BOM / Inventory Item (Optional)">
              <select
                value=""
                onChange={(e) => {
                  const picked = sourcingCandidates.find((c) => c.code === e.target.value);
                  if (!picked) return;
                  setQuoteForm({
                    ...quoteForm,
                    materialCode: picked.code,
                    materialName: picked.name,
                    category: picked.category,
                    uom: picked.uom,
                    unitPrice: picked.refCost,
                  });
                }}
                className={inputCls}
              >
                <option value="">Choose an existing raw material or part...</option>
                {sourcingCandidates.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name} ({formatCurrency(c.refCost)}/{c.uom})
                  </option>
                ))}
              </select>
            </Field>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Material Code / SKU" required>
              <input
                type="text"
                required
                maxLength={40}
                value={quoteForm.materialCode}
                onChange={(e) =>
                  setQuoteForm({ ...quoteForm, materialCode: e.target.value.toUpperCase() })
                }
                placeholder="RM-AL6061-100"
                className={`${inputCls} font-mono`}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Material / Part Description" required>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={quoteForm.materialName}
                  onChange={(e) => setQuoteForm({ ...quoteForm, materialName: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Category" required>
              <select
                value={quoteForm.category}
                onChange={(e) =>
                  setQuoteForm({
                    ...quoteForm,
                    category: e.target.value as MaterialPriceCategory,
                  })
                }
                className={inputCls}
              >
                {MATERIAL_PRICE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="UOM" required>
              <input
                type="text"
                required
                maxLength={16}
                value={quoteForm.uom}
                onChange={(e) => setQuoteForm({ ...quoteForm, uom: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Quote Ref">
              <input
                type="text"
                maxLength={48}
                value={quoteForm.quoteRef}
                onChange={(e) => setQuoteForm({ ...quoteForm, quoteRef: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Supplier (Vendors Master)" required>
              <select
                required
                value={quoteForm.vendorId}
                onChange={(e) => {
                  const v = vendors.find((item) => item.id === e.target.value);
                  setQuoteForm({
                    ...quoteForm,
                    vendorId: e.target.value,
                    leadTimeDays: v ? v.leadTimeDays : quoteForm.leadTimeDays,
                  });
                }}
                className={inputCls}
              >
                <option value="">Select vendor...</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} — {v.companyName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status" required>
              <select
                value={quoteForm.status}
                onChange={(e) =>
                  setQuoteForm({
                    ...quoteForm,
                    status: e.target.value as MaterialPriceStatus,
                  })
                }
                className={inputCls}
              >
                <option value="RFQ Open">RFQ Open</option>
                <option value="Quoted">Quoted</option>
                <option value="Awarded">Awarded</option>
                <option value="Expired">Expired</option>
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <Field label="Currency" required>
              <select
                value={quoteForm.currency}
                onChange={(e) =>
                  setQuoteForm({
                    ...quoteForm,
                    currency: e.target.value as MaterialPriceQuote['currency'],
                  })
                }
                className={inputCls}
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="SGD">SGD</option>
                <option value="MYR">MYR</option>
                <option value="JPY">JPY</option>
              </select>
            </Field>
            <Field label="Unit Price" required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={quoteForm.unitPrice}
                onChange={(e) =>
                  setQuoteForm({ ...quoteForm, unitPrice: Number(e.target.value) })
                }
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="MOQ" required>
              <input
                type="number"
                min={0}
                required
                value={quoteForm.moq}
                onChange={(e) => setQuoteForm({ ...quoteForm, moq: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Lead (Days)" required>
              <input
                type="number"
                min={0}
                required
                value={quoteForm.leadTimeDays}
                onChange={(e) =>
                  setQuoteForm({ ...quoteForm, leadTimeDays: Number(e.target.value) })
                }
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Valid Until" required>
              <input
                type="date"
                required
                value={quoteForm.validUntil}
                onChange={(e) => setQuoteForm({ ...quoteForm, validUntil: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <Field label="Sourcing Notes">
            <input
              type="text"
              maxLength={240}
              value={quoteForm.notes}
              onChange={(e) => setQuoteForm({ ...quoteForm, notes: e.target.value })}
              placeholder="Certs included, blanket agreement, freight terms..."
              className={inputCls}
            />
          </Field>

          <div className="space-y-2 pt-2 border-t border-slate-200 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={quoteForm.isPreferred}
                onChange={(e) => setQuoteForm({ ...quoteForm, isPreferred: e.target.checked })}
                className="rounded border-slate-300 text-[#1D4ED8]"
              />
              <span className="text-slate-800">
                Mark as Preferred Supplier for this material code
              </span>
            </label>
            {quoteForm.status === 'Awarded' && quoteForm.isPreferred && quoteForm.unitPrice > 0 && (
              <>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncInvOnSave}
                    onChange={(e) => setSyncInvOnSave(e.target.checked)}
                    className="rounded border-slate-300 text-[#1D4ED8]"
                  />
                  <span className="text-slate-800">
                    Sync awarded price to matching Inventory SKU unit cost
                  </span>
                </label>
                {canSyncBoms && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncBomOnSave}
                      onChange={(e) => setSyncBomOnSave(e.target.checked)}
                      className="rounded border-slate-300 text-[#1D4ED8]"
                    />
                    <span className="text-slate-800">
                      Sync awarded price into matching BOM component costs
                    </span>
                  </label>
                )}
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setQuoteModalOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingQuote ? 'Update Quote' : 'Save Quote'}
            </button>
          </div>
        </form>
      </Modal>

      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={
          historyTarget
            ? `Price History — ${historyTarget.materialCode} (${historyTarget.vendorName})`
            : ''
        }
        logs={
          historyTarget
            ? auditLogs.filter(
                (l) => l.entityType === 'materialPrices' && l.recordId === historyTarget.id,
              )
            : []
        }
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
