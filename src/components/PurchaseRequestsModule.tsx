import React, { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import {
  getBuyItemCategory,
  getPrLines,
  isBuyItemType,
  summarizePrDescription,
  type CompanyCurrency,
  type PurchaseRequisition,
  type PurchaseRequisitionLine,
} from '../types/erp';
import { inferItemType } from '../utils/bomTree';
import { getTodayIsoDate } from '../utils/leadTimeCheck';
import { subtractDaysIso } from '../utils/materialDemand';
import { formatUserFriendlyError } from '../firebase/errors';
import {
  findEngineeringItemByCode,
  MaterialCodeLookupField,
} from './MaterialCodeLookupField';
import {
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  formatCurrency,
  inputCls,
  Modal,
  ModuleTabs,
  StatusText,
} from './ui/Primitives';

export function PurchaseRequestsModule({
  onOpenEngineering,
}: {
  onOpenEngineering?: () => void;
}) {
  const {
    user,
    profile,
    activeCompany,
    purchaseRequisitions,
    boms,
    vendors,
    materialPrices,
    isRealAdmin,
    canManage,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    previewNextDocumentNumber,
    consumeDocumentNumber,
    notify,
  } = useErp();

  const canSeeAllPrs =
    isRealAdmin || canManage('planning_head') || canManage('purchasing_head');
  const canEditBoms = canManageMaster('boms');
  const canManageAllPending = isRealAdmin || canManage('planning_head');
  const defaultCurrency = (activeCompany?.currency || 'USD') as CompanyCurrency;

  const [scopeTab, setScopeTab] = useState<'mine' | 'all'>('mine');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const makeBlankLine = (lineNo: number): PurchaseRequisitionLine => ({
    id: generateDocId('prl'),
    lineNo,
    itemCode: '',
    materialName: '',
    uom: 'PCS',
    requiredQty: 0,
    suggestedOrderQty: 1,
    shortageQty: 0,
    estimatedUnitPrice: 0,
    lineTotal: 0,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPr, setEditingPr] = useState<PurchaseRequisition | null>(null);
  const [form, setForm] = useState({
    prNumber: '',
    requiredDate: getTodayIsoDate(),
    leadTimeDays: 7,
    preferredVendorId: '',
    preferredVendorName: '',
    currency: defaultCurrency,
    isUrgent: false,
    notes: '',
    lines: [makeBlankLine(1)] as PurchaseRequisitionLine[],
  });

  const myPrs = useMemo(
    () =>
      purchaseRequisitions.filter(
        (pr) => pr.ownerId && user?.uid && pr.ownerId === user.uid,
      ),
    [purchaseRequisitions, user?.uid],
  );

  const visibleBasePrs = useMemo(() => {
    const source = canSeeAllPrs && scopeTab === 'all' ? purchaseRequisitions : myPrs;
    return [...source].sort((a, b) => {
      if (a.status === 'Pending PO' && b.status !== 'Pending PO') return -1;
      if (a.status !== 'Pending PO' && b.status === 'Pending PO') return 1;
      return (a.suggestedOrderByDate || '').localeCompare(b.suggestedOrderByDate || '');
    });
  }, [canSeeAllPrs, scopeTab, purchaseRequisitions, myPrs]);

  const filteredPrs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleBasePrs.filter((pr) => {
      if (statusFilter !== 'All' && pr.status !== statusFilter) return false;
      if (!q) return true;
      const lines = getPrLines(pr);
      return (
        pr.prNumber.toLowerCase().includes(q) ||
        pr.itemCode.toLowerCase().includes(q) ||
        pr.materialName.toLowerCase().includes(q) ||
        (pr.preferredVendorName || '').toLowerCase().includes(q) ||
        (pr.requestedBy || '').toLowerCase().includes(q) ||
        (pr.notes || '').toLowerCase().includes(q) ||
        lines.some(
          (l) =>
            l.itemCode.toLowerCase().includes(q) ||
            l.materialName.toLowerCase().includes(q) ||
            (l.notes || '').toLowerCase().includes(q),
        )
      );
    });
  }, [visibleBasePrs, statusFilter, search]);

  const openNewPr = () => {
    setEditingPr(null);
    setForm({
      prNumber: previewNextDocumentNumber('purchaseRequisition').number,
      requiredDate: getTodayIsoDate(),
      leadTimeDays: 7,
      preferredVendorId: '',
      preferredVendorName: '',
      currency: defaultCurrency,
      isUrgent: false,
      notes: '',
      lines: [makeBlankLine(1)],
    });
    setModalOpen(true);
  };

  const openEditPr = (pr: PurchaseRequisition) => {
    setEditingPr(pr);
    setForm({
      prNumber: pr.prNumber,
      requiredDate: pr.requiredDate || getTodayIsoDate(),
      leadTimeDays: Number(pr.leadTimeDays) || 0,
      preferredVendorId: pr.preferredVendorId || '',
      preferredVendorName: pr.preferredVendorName || '',
      currency: (pr.currency || defaultCurrency) as CompanyCurrency,
      isUrgent: Boolean(pr.isUrgent),
      notes: pr.notes || '',
      lines: getPrLines(pr).map((l, idx) => ({ ...l, lineNo: idx + 1 })),
    });
    setModalOpen(true);
  };

  const addLine = () => {
    setForm((prev) => {
      if (prev.lines.length >= 50) return prev;
      return { ...prev, lines: [...prev.lines, makeBlankLine(prev.lines.length + 1)] };
    });
  };

  const updateLine = (lineId: string, patch: Partial<PurchaseRequisitionLine>) => {
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => {
        if (l.id !== lineId) return l;
        const next = { ...l, ...patch };
        next.lineTotal =
          Math.round(
            Math.max(0, Number(next.suggestedOrderQty) || 0) *
              Math.max(0, Number(next.estimatedUnitPrice) || 0) *
              100,
          ) / 100;
        return next;
      }),
    }));
  };

  const removeLine = (lineId: string) => {
    setForm((prev) => {
      if (prev.lines.length <= 1) return prev;
      return {
        ...prev,
        lines: prev.lines
          .filter((l) => l.id !== lineId)
          .map((l, idx) => ({ ...l, lineNo: idx + 1 })),
      };
    });
  };

  const savePr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.lines.length === 0) {
      notify('error', 'Add at least one PR line item.');
      return;
    }

    const normalizedLines: PurchaseRequisitionLine[] = [];
    for (let i = 0; i < form.lines.length; i += 1) {
      const line = form.lines[i];
      const verifiedBom = findEngineeringItemByCode(line.itemCode, boms);
      if (!verifiedBom) {
        notify(
          'error',
          `Line ${i + 1}: Item code "${line.itemCode.trim() || '(blank)'}" was not found in Engineering Items.`,
        );
        return;
      }
      const isBuy = isBuyItemType(inferItemType(verifiedBom));
      const qty = Math.max(1, Math.ceil(Number(line.suggestedOrderQty) || 1));
      const unitPrice = Math.max(0, Number(line.estimatedUnitPrice) || 0);
      const finalName = isBuy
        ? (line.materialName.trim() || verifiedBom.partName.trim()).slice(0, 160)
        : verifiedBom.partName.trim().slice(0, 160);
      normalizedLines.push({
        id: line.id || generateDocId('prl'),
        lineNo: i + 1,
        itemCode: verifiedBom.itemCode.trim().slice(0, 40),
        materialName: finalName,
        uom: (line.uom || 'PCS').trim().slice(0, 16) || 'PCS',
        requiredQty: Math.max(0, Number(line.requiredQty) || 0),
        suggestedOrderQty: qty,
        shortageQty: Math.max(0, Number(line.shortageQty) || 0),
        estimatedUnitPrice: unitPrice,
        lineTotal: Math.round(qty * unitPrice * 100) / 100,
        ...(line.notes?.trim() ? { notes: line.notes.trim().slice(0, 240) } : {}),
      });
    }

    setSaving(true);
    try {
      const firstLine = normalizedLines[0];
      const totalRequiredQty =
        Math.round(normalizedLines.reduce((s, l) => s + l.requiredQty, 0) * 100) / 100;
      const totalShortageQty =
        Math.round(normalizedLines.reduce((s, l) => s + l.shortageQty, 0) * 100) / 100;
      const totalOrderQty = normalizedLines.reduce((s, l) => s + l.suggestedOrderQty, 0);
      const estimatedTotal =
        Math.round(normalizedLines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
      const leadDays = Math.max(0, Math.ceil(Number(form.leadTimeDays) || 0));
      const orderBy = subtractDaysIso(form.requiredDate, leadDays);
      const selectedVendor = vendors.find((v) => v.id === form.preferredVendorId);

      const commonPayload = {
        itemCode: firstLine.itemCode,
        materialName: summarizePrDescription(normalizedLines),
        uom: normalizedLines.length === 1 ? firstLine.uom : 'LINES',
        requiredQty: totalRequiredQty,
        suggestedOrderQty: Math.max(1, totalOrderQty),
        shortageQty: totalShortageQty,
        requiredDate: form.requiredDate.trim().slice(0, 32),
        suggestedOrderByDate: orderBy.slice(0, 32),
        leadTimeDays: leadDays,
        preferredVendorId: selectedVendor?.id || form.preferredVendorId || '',
        preferredVendorName: (
          selectedVendor?.companyName ||
          form.preferredVendorName ||
          'Unassigned Supplier'
        ).slice(0, 140),
        estimatedUnitPrice: firstLine.estimatedUnitPrice,
        estimatedTotal,
        currency: form.currency,
        isUrgent: Boolean(form.isUrgent),
        notes: form.notes.trim().slice(0, 400),
        lines: normalizedLines,
      };

      if (editingPr) {
        await updateRecord('purchaseRequisitions', editingPr.id, commonPayload);
        notify('success', `Updated ${editingPr.prNumber}.`);
      } else {
        const finalPrNumber = await consumeDocumentNumber('purchaseRequisition', form.prNumber);
        await createRecord('purchaseRequisitions', generateDocId('pr'), {
          prNumber: finalPrNumber.trim().slice(0, 40),
          linkedWoId: '',
          linkedWoNumber: '',
          salesOrderNumber: '',
          ...commonPayload,
          requestedBy: (profile?.displayName || user?.email || 'Employee').slice(0, 120),
          convertedPoId: '',
          convertedPoNumber: '',
          status: 'Pending PO',
        });
        notify(
          'success',
          `Raised ${finalPrNumber} (${normalizedLines.length} line${normalizedLines.length === 1 ? '' : 's'}). Purchasing can now convert it to a PO.`,
        );
      }
      setModalOpen(false);
      setEditingPr(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const canModifyPr = (pr: PurchaseRequisition) =>
    pr.status === 'Pending PO' &&
    (canManageAllPending || (Boolean(user?.uid) && pr.ownerId === user?.uid));

  const pendingCount = visibleBasePrs.filter((p) => p.status === 'Pending PO').length;
  const convertedCount = visibleBasePrs.filter((p) => p.status === 'Converted to PO').length;
  const estTotal = form.lines.reduce((s, l) => s + (Number(l.lineTotal) || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Purchase Requests (PR)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Raise multi-line purchase requisitions for materials, consumables, or assets — Purchasing will convert them into POs.
          </p>
        </div>
        <button type="button" onClick={openNewPr} className={btnPrimary}>
          <Plus className="w-3.5 h-3.5" />
          Raise PR
        </button>
      </div>

      {/* Compact status counts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">
            {canSeeAllPrs && scopeTab === 'all' ? 'All Requests' : 'My Requests'}
          </p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
            {visibleBasePrs.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Pending PO</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-0.5">
            {pendingCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Converted to PO</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
            {convertedCount}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {canSeeAllPrs ? (
          <ModuleTabs
            tabs={[
              { key: 'mine', label: 'My Requests', count: myPrs.length },
              { key: 'all', label: 'All Company PRs', count: purchaseRequisitions.length },
            ]}
            active={scopeTab}
            onChange={(k) => setScopeTab(k as 'mine' | 'all')}
          />
        ) : (
          <div />
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="All">All Statuses</option>
            <option value="Pending PO">Pending PO</option>
            <option value="Converted to PO">Converted to PO</option>
            <option value="Cancelled">Cancelled</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search PR, item, spec..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-56"
            />
          </div>
        </div>
      </div>

      {filteredPrs.length === 0 ? (
        <EmptyState
          title="No purchase requests found"
          description="Need office consumables, tools, assets, or production materials? Raise a PR and Purchasing will handle the order."
          actionLabel="Raise First PR"
          onAction={openNewPr}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">PR Number</th>
                  <th className="py-2.5 px-4">Requested By</th>
                  <th className="py-2.5 px-4">Items / Specs</th>
                  <th className="py-2.5 px-4">Preferred Vendor</th>
                  <th className="py-2.5 px-4">Required Date</th>
                  <th className="py-2.5 px-4 text-right">Est. Total</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredPrs.map((pr) => {
                  const lines = getPrLines(pr);
                  const editable = canModifyPr(pr);
                  return (
                    <tr key={pr.id} className="hover:bg-slate-50 align-top">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {pr.isUrgent && (
                            <span title="Urgent PR">
                              <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            </span>
                          )}
                          <span>{pr.prNumber}</span>
                        </div>
                        {pr.linkedWoNumber && (
                          <div className="text-[10px] font-normal text-slate-400 mt-0.5">
                            WO: {pr.linkedWoNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {pr.requestedBy || '—'}
                      </td>
                      <td className="py-3 px-4 max-w-sm">
                        <div className="space-y-1">
                          {lines.slice(0, 3).map((l) => (
                            <div key={l.id} className="leading-snug">
                              <span className="font-mono text-[11px] font-medium text-slate-700">
                                {l.itemCode}
                              </span>{' '}
                              <span className="text-slate-900">{l.materialName}</span>
                              <span className="text-slate-500 font-mono text-[11px]">
                                {' '}
                                × {l.suggestedOrderQty} {l.uom}
                              </span>
                              {l.notes && (
                                <div className="text-[11px] text-blue-700">
                                  Spec: {l.notes}
                                </div>
                              )}
                            </div>
                          ))}
                          {lines.length > 3 && (
                            <p className="text-[11px] text-slate-400">
                              +{lines.length - 3} more line{lines.length - 3 === 1 ? '' : 's'}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {pr.preferredVendorName || 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{pr.requiredDate || '—'}</div>
                        {pr.suggestedOrderByDate && (
                          <div className="text-[10px] text-amber-700">
                            Order by {pr.suggestedOrderByDate}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatCurrency(pr.estimatedTotal || 0, pr.currency || defaultCurrency)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={pr.status} />
                        {pr.convertedPoNumber && (
                          <div className="text-[10px] font-mono text-emerald-700 mt-0.5 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {pr.convertedPoNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {editable ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditPr(pr)}
                              className="p-1.5 text-slate-500 hover:text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              title="Edit PR"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void updateRecord('purchaseRequisitions', pr.id, {
                                  status: 'Cancelled',
                                }).then(() => notify('info', `Cancelled ${pr.prNumber}.`))
                                  .catch((err) => notify('error', formatUserFriendlyError(err)))
                              }
                              className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded cursor-pointer"
                              title="Cancel PR"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void deleteRecord('purchaseRequisitions', pr.id)
                                  .then(() => notify('success', `Deleted ${pr.prNumber}.`))
                                  .catch((err) => notify('error', formatUserFriendlyError(err)))
                              }
                              className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
                              title="Delete PR"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Raise / Edit PR Modal */}
      <Modal
        open={modalOpen}
        maxWidth="max-w-4xl"
        title={editingPr ? `Edit ${editingPr.prNumber}` : 'Raise Purchase Requisition (PR)'}
        subtitle="Add one or more line items to submit to Purchasing for PO conversion."
        onClose={() => {
          setModalOpen(false);
          setEditingPr(null);
        }}
      >
        <form onSubmit={(e) => void savePr(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Field label="PR Number" required>
              <input
                type="text"
                required
                disabled={Boolean(editingPr)}
                value={form.prNumber}
                onChange={(e) => setForm({ ...form, prNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Currency">
              <select
                value={form.currency}
                onChange={(e) =>
                  setForm({ ...form, currency: e.target.value as CompanyCurrency })
                }
                className={inputCls}
              >
                {(['USD', 'MYR', 'SGD', 'EUR', 'JPY'] as CompanyCurrency[]).map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Preferred Supplier">
              <select
                value={form.preferredVendorId}
                onChange={(e) => {
                  const v = vendors.find((item) => item.id === e.target.value);
                  setForm({
                    ...form,
                    preferredVendorId: e.target.value,
                    preferredVendorName: v?.companyName || '',
                    leadTimeDays: v?.leadTimeDays ?? form.leadTimeDays,
                  });
                }}
                className={inputCls}
              >
                <option value="">Unassigned</option>
                {vendors
                  .filter((v) => v.status !== 'Blocked')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.companyName} ({v.leadTimeDays}d)
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Required Date" required>
              <input
                type="date"
                required
                value={form.requiredDate}
                onChange={(e) => setForm({ ...form, requiredDate: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Lead Time (Days)" required>
              <input
                type="number"
                min={0}
                required
                value={form.leadTimeDays}
                onChange={(e) =>
                  setForm({ ...form, leadTimeDays: Math.max(0, Number(e.target.value) || 0) })
                }
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Order By Date (Backward)">
              <input
                type="text"
                disabled
                value={subtractDaysIso(form.requiredDate, form.leadTimeDays)}
                className={`${inputCls} font-mono bg-amber-50 border-amber-200 text-amber-900 font-semibold`}
              />
            </Field>
          </div>

          {/* Multi-Line PR Items */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  PR Line Items ({form.lines.length})
                </p>
                <p className="text-[11px] text-slate-500">
                  Buy Item descriptions can be edited per line (e.g. color, size, brand, or model).
                </p>
              </div>
              <button
                type="button"
                onClick={addLine}
                disabled={form.lines.length >= 50}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 rounded-md hover:bg-blue-50 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add PR Line
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {form.lines.map((line, idx) => {
                const matched = findEngineeringItemByCode(line.itemCode, boms);
                const isLineBuy = Boolean(matched && isBuyItemType(inferItemType(matched)));
                const lineAmount =
                  Math.max(0, Number(line.suggestedOrderQty) || 0) *
                  Math.max(0, Number(line.estimatedUnitPrice) || 0);
                return (
                  <div key={line.id} className="p-3.5 space-y-2.5 bg-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-semibold text-slate-500">
                        Line {idx + 1}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono text-slate-700">
                          Subtotal:{' '}
                          <strong className="text-slate-900">
                            {formatCurrency(lineAmount, form.currency)}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeLine(line.id)}
                          disabled={form.lines.length <= 1}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Remove line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <MaterialCodeLookupField
                      datalistId={`my-pr-items-${line.id}`}
                      label="Material Code (Engineering Item)"
                      value={line.itemCode}
                      boms={boms}
                      canCreateEngineeringItem={canEditBoms}
                      onOpenEngineering={() => {
                        setModalOpen(false);
                        onOpenEngineering?.();
                      }}
                      documentLabel="PR"
                      onChange={(nextCode, found) => {
                        if (found) {
                          const bestQuote = materialPrices.find(
                            (mp) =>
                              mp.materialCode.trim().toLowerCase() ===
                                found.itemCode.trim().toLowerCase() && mp.status !== 'Expired',
                          );
                          updateLine(line.id, {
                            itemCode: nextCode,
                            materialName: found.partName,
                            estimatedUnitPrice:
                              line.estimatedUnitPrice === 0
                                ? bestQuote?.unitPrice || found.unitCost || 0
                                : line.estimatedUnitPrice,
                          });
                          if (!form.preferredVendorId && bestQuote?.vendorId) {
                            setForm((prev) => ({
                              ...prev,
                              preferredVendorId: bestQuote.vendorId,
                              preferredVendorName: bestQuote.vendorName || '',
                              leadTimeDays: bestQuote.leadTimeDays || prev.leadTimeDays,
                            }));
                          }
                        } else {
                          updateLine(line.id, { itemCode: nextCode, materialName: '' });
                        }
                      }}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-6">
                        <Field
                          label={isLineBuy ? 'Description (Editable)' : 'Description (Auto-filled)'}
                          required
                        >
                          <input
                            type="text"
                            required
                            readOnly={!isLineBuy}
                            maxLength={160}
                            value={line.materialName}
                            onChange={(e) => {
                              if (isLineBuy) updateLine(line.id, { materialName: e.target.value });
                            }}
                            placeholder={
                              line.itemCode.trim()
                                ? isLineBuy
                                  ? 'e.g. Marker Pen - Red'
                                  : 'Waiting for valid Engineering Item code...'
                                : 'Enter Material Code above'
                            }
                            className={
                              isLineBuy
                                ? inputCls
                                : `${inputCls} bg-slate-50 text-slate-700 cursor-not-allowed`
                            }
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-2">
                        <Field label="UOM" required>
                          <input
                            type="text"
                            required
                            maxLength={16}
                            value={line.uom}
                            onChange={(e) => updateLine(line.id, { uom: e.target.value })}
                            placeholder="PCS"
                            className={`${inputCls} font-mono uppercase`}
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-2">
                        <Field label="Order Qty" required>
                          <input
                            type="number"
                            min={1}
                            required
                            value={line.suggestedOrderQty}
                            onChange={(e) =>
                              updateLine(line.id, { suggestedOrderQty: Number(e.target.value) })
                            }
                            className={`${inputCls} font-mono tabular-nums`}
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-2">
                        <Field label="Est. Price" required>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            required
                            value={line.estimatedUnitPrice}
                            onChange={(e) =>
                              updateLine(line.id, { estimatedUnitPrice: Number(e.target.value) })
                            }
                            className={`${inputCls} font-mono tabular-nums`}
                          />
                        </Field>
                      </div>
                    </div>
                    <Field
                      label={
                        isLineBuy && matched && getBuyItemCategory(matched) === 'Fixed Asset'
                          ? 'Brand / Model / Spec (Optional)'
                          : 'Variant / Color / Spec (Optional)'
                      }
                    >
                      <input
                        type="text"
                        maxLength={240}
                        value={line.notes || ''}
                        onChange={(e) => updateLine(line.id, { notes: e.target.value })}
                        placeholder={
                          isLineBuy && matched && getBuyItemCategory(matched) === 'Fixed Asset'
                            ? 'e.g. Dell Latitude 5440, Intel i7, 16GB RAM, 512GB SSD, 3Y warranty'
                            : isLineBuy && matched && getBuyItemCategory(matched) === 'Consumable'
                              ? 'e.g. Black, Red, or Blue (or size / packing)'
                              : 'e.g. Color, brand, model, grade, or specification'
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                );
              })}
            </div>
          </div>

          <Field label="Notes for Purchasing">
            <textarea
              rows={2}
              maxLength={400}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Purpose, department, delivery location, or urgency details..."
              className={inputCls}
            />
          </Field>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isUrgent}
                onChange={(e) => setForm({ ...form, isUrgent: e.target.checked })}
                className="rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              Mark as Urgent Request
            </label>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500">
                Est. Total:{' '}
                <strong className="font-mono text-slate-900">
                  {formatCurrency(estTotal, form.currency)}
                </strong>
              </span>
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? 'Submitting...' : editingPr ? 'Save Changes' : 'Submit PR'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
