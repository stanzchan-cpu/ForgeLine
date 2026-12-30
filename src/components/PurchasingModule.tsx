import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Search, Send, History, Check, X, Download } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import type { MaterialPriceQuote, PurchaseOrder, PurchaseOrderStatus, Vendor } from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { MaterialSourcingTab } from './MaterialSourcingTab';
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

export function PurchasingModule() {
  const {
    purchaseOrders,
    vendors,
    materialPrices,
    workOrders,
    auditLogs,
    profile,
    isRealAdmin,
    previewRole,
    canManage,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    approvePartyRecord,
    previewNextDocumentNumber,
    consumeDocumentNumber,
    notify,
  } = useErp();

  const canPo = canManage('purchasing_head');
  const canEditVendors = canManageMaster('vendors');
  const isApprover = isRealAdmin && !previewRole;
  const [historyTarget, setHistoryTarget] = useState<Vendor | null>(null);
  const [tab, setTab] = useState<'pos' | 'sourcing' | 'vendors'>('pos');
  const [openQuoteSignal, setOpenQuoteSignal] = useState(0);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // PO Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [poForm, setPoForm] = useState({
    poNumber: '',
    vendorId: '',
    linkedWoId: '',
    materialDesc: '',
    quantity: 10,
    unitPrice: 50,
    expectedDate: '2027-01-18',
    status: 'Draft' as PurchaseOrderStatus,
  });

  // Vendor Modal
  const [vendModalOpen, setVendModalOpen] = useState(false);
  const [editingVend, setEditingVend] = useState<Vendor | null>(null);
  const [vendForm, setVendForm] = useState({
    code: '',
    companyName: '',
    category: 'Raw Aluminum & Steel',
    contactPerson: '',
    email: '',
    phone: '',
    paymentTerms: 'Net 30',
    leadTimeDays: 7,
    rating: 4.5,
    status: 'Approved' as Vendor['status'],
  });

  const filteredPOs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseOrders.filter((p) => {
      if (!q) return true;
      return (
        p.poNumber.toLowerCase().includes(q) ||
        p.vendorName.toLowerCase().includes(q) ||
        p.materialDesc.toLowerCase().includes(q) ||
        p.linkedWoNumber.toLowerCase().includes(q)
      );
    });
  }, [purchaseOrders, search]);

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors.filter((v) => {
      if (!q) return true;
      return (
        v.code.toLowerCase().includes(q) ||
        v.companyName.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q)
      );
    });
  }, [vendors, search]);

  const openNewPo = () => {
    setEditingPo(null);
    setPoForm({
      poNumber: previewNextDocumentNumber('purchaseOrder').number,
      vendorId: vendors[0]?.id || '',
      linkedWoId: '',
      materialDesc: '',
      quantity: 10,
      unitPrice: 100,
      expectedDate: '2027-01-20',
      status: 'Draft',
    });
    setPoModalOpen(true);
  };

  const openPoFromQuote = (quote: MaterialPriceQuote) => {
    const eta = new Date();
    eta.setDate(eta.getDate() + Math.max(1, quote.leadTimeDays || 7));
    setEditingPo(null);
    setPoForm({
      poNumber: previewNextDocumentNumber('purchaseOrder').number,
      vendorId: quote.vendorId,
      linkedWoId: '',
      materialDesc: `${quote.materialCode} — ${quote.materialName}`.slice(0, 180),
      quantity: Math.max(1, quote.moq || 1),
      unitPrice: quote.unitPrice,
      expectedDate: eta.toISOString().slice(0, 10),
      status: 'Draft',
    });
    setPoModalOpen(true);
  };

  const openEditPo = (p: PurchaseOrder) => {
    setEditingPo(p);
    setPoForm({
      poNumber: p.poNumber,
      vendorId: p.vendorId,
      linkedWoId: p.linkedWoId,
      materialDesc: p.materialDesc,
      quantity: p.quantity,
      unitPrice: p.unitPrice,
      expectedDate: p.expectedDate,
      status: p.status,
    });
    setPoModalOpen(true);
  };

  const savePo = async (e: React.FormEvent) => {
    e.preventDefault();
    const vendor = vendors.find((v) => v.id === poForm.vendorId);
    if (!vendor) {
      notify('error', 'Select an approved vendor from the Vendors Master registry.');
      return;
    }
    const wo = workOrders.find((w) => w.id === poForm.linkedWoId);
    setSaving(true);
    try {
      const qty = Math.max(1, Number(poForm.quantity) || 1);
      const unitPrice = Math.max(0, Number(poForm.unitPrice) || 0);
      const payload = {
        vendorId: vendor.id,
        vendorName: vendor.companyName,
        linkedWoId: wo?.id || '',
        linkedWoNumber: wo?.woNumber || '',
        materialDesc: poForm.materialDesc.trim().slice(0, 180),
        quantity: qty,
        unitPrice,
        totalAmount: Math.round(qty * unitPrice * 100) / 100,
        expectedDate: poForm.expectedDate.trim().slice(0, 32),
        status: poForm.status,
      };
      if (editingPo) {
        await updateRecord('purchaseOrders', editingPo.id, payload);
        notify('success', `Updated ${editingPo.poNumber}.`);
      } else {
        const finalPoNumber = await consumeDocumentNumber('purchaseOrder', poForm.poNumber);
        await createRecord('purchaseOrders', generateDocId('po'), {
          poNumber: finalPoNumber.trim().slice(0, 40),
          ...payload,
        });
        notify('success', `Created ${finalPoNumber}.`);
      }
      setPoModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const issuePo = async (p: PurchaseOrder) => {
    try {
      await updateRecord('purchaseOrders', p.id, { status: 'Issued' });
      notify('success', `${p.poNumber} issued to ${p.vendorName}.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const openNewVend = () => {
    setEditingVend(null);
    setVendForm({
      code: previewNextDocumentNumber('vendor').number,
      companyName: '',
      category: 'Raw Aluminum & Steel',
      contactPerson: '',
      email: '',
      phone: '',
      paymentTerms: 'Net 30',
      leadTimeDays: 7,
      rating: 4.5,
      status: 'Approved',
    });
    setVendModalOpen(true);
  };

  const openEditVend = (v: Vendor) => {
    setEditingVend(v);
    setVendForm({
      code: v.code,
      companyName: v.companyName,
      category: v.category,
      contactPerson: v.contactPerson,
      email: v.email,
      phone: v.phone,
      paymentTerms: v.paymentTerms,
      leadTimeDays: v.leadTimeDays,
      rating: v.rating,
      status: v.status,
    });
    setVendModalOpen(true);
  };

  const saveVend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: vendForm.code.trim().slice(0, 32),
        companyName: vendForm.companyName.trim().slice(0, 140),
        category: vendForm.category.trim().slice(0, 60),
        contactPerson: vendForm.contactPerson.trim().slice(0, 120),
        email: vendForm.email.trim().slice(0, 180),
        phone: vendForm.phone.trim().slice(0, 40),
        paymentTerms: vendForm.paymentTerms.trim().slice(0, 40),
        leadTimeDays: Math.max(0, Number(vendForm.leadTimeDays) || 0),
        rating: Math.min(5, Math.max(0, Number(vendForm.rating) || 0)),
        status: vendForm.status,
      };
      if (editingVend) {
        await updateRecord('vendors', editingVend.id, payload);
        notify('success', `Updated vendor ${payload.companyName}.`);
      } else {
        const finalCode = await consumeDocumentNumber('vendor', vendForm.code);
        await createRecord('vendors', generateDocId('vend'), {
          ...payload,
          code: finalCode.trim().slice(0, 32),
          approvalStatus: isApprover ? 'Approved' : 'Pending Approval',
          approvedBy: isApprover ? (profile?.displayName || 'System Admin') : '',
        });
        notify(
          'success',
          isApprover
            ? `Added and approved vendor ${payload.companyName} (${finalCode}).`
            : `Submitted ${payload.companyName} (${finalCode}) for Admin approval.`,
        );
      }
      setVendModalOpen(false);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Purchasing</h1>
          <p className="text-sm text-slate-500 mt-1">
            Source raw materials from suppliers, update purchase prices, issue Purchase Orders, and govern vendor master data.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {((tab === 'pos' && filteredPOs.length > 0) ||
            (tab === 'vendors' && filteredVendors.length > 0)) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'pos') {
                  downloadCsv(
                    'forgeline-purchase-orders',
                    ['PO No', 'Vendor', 'Material Description', 'Linked WO', 'Qty', 'Unit Price', 'Total', 'ETA', 'Status'],
                    filteredPOs.map((p) => [
                      p.poNumber,
                      p.vendorName,
                      p.materialDesc,
                      p.linkedWoNumber,
                      p.quantity,
                      p.unitPrice,
                      p.totalAmount,
                      p.expectedDate,
                      p.status,
                    ]),
                  );
                } else {
                  downloadCsv(
                    'forgeline-vendors',
                    ['Code', 'Company', 'Category', 'Contact Person', 'Email', 'Phone', 'Terms', 'Lead Time (d)', 'Rating', 'Approval', 'Status'],
                    filteredVendors.map((v) => [
                      v.code,
                      v.companyName,
                      v.category,
                      v.contactPerson,
                      v.email,
                      v.phone,
                      v.paymentTerms,
                      v.leadTimeDays,
                      v.rating,
                      v.approvalStatus || 'Approved',
                      v.status,
                    ]),
                  );
                }
              }}
              className={btnSecondary}
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {(tab === 'pos' ? canPo : canEditVendors) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'pos') openNewPo();
                else if (tab === 'sourcing') setOpenQuoteSignal((n) => n + 1);
                else openNewVend();
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              {tab === 'pos'
                ? 'New Purchase Order'
                : tab === 'sourcing'
                  ? 'Add Material Quote'
                  : 'Add Vendor'}
            </button>
          )}
        </div>
      </div>

      {tab === 'pos' && !canPo && (
        <ReadOnlyNotice department="Purchase Orders" ownerLabel="Purchasing Dept Head" />
      )}
      {tab === 'sourcing' && !canEditVendors && (
        <ReadOnlyNotice department="Raw Material Sourcing & Prices" ownerLabel="Vendors Master" />
      )}
      {tab === 'vendors' && !canEditVendors && (
        <ReadOnlyNotice department="Vendors Master" ownerLabel="Vendors Master" />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            { key: 'pos', label: 'Purchase Orders', count: purchaseOrders.length },
            { key: 'sourcing', label: 'Raw Material Sourcing', count: materialPrices.length },
            { key: 'vendors', label: 'Vendors Master', count: vendors.length },
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'pos' | 'sourcing' | 'vendors')}
        />
        {tab !== 'sourcing' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-52"
            />
          </div>
        )}
      </div>

      {tab === 'sourcing' ? (
        <MaterialSourcingTab
          canEditSourcing={canEditVendors}
          canPo={canPo}
          openCreateSignal={openQuoteSignal}
          onCreatePoFromQuote={openPoFromQuote}
        />
      ) : tab === 'pos' ? (
        filteredPOs.length === 0 ? (
          <EmptyState
            title="No purchase orders found"
            description="Issue purchase orders for raw stock, CNC billet, sheet metal, servo kits, or subcontract finishing."
            actionLabel={canPo ? 'Create Purchase Order' : undefined}
            onAction={canPo ? openNewPo : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">PO No</th>
                    <th className="py-2.5 px-4">Vendor</th>
                    <th className="py-2.5 px-4">Material Description</th>
                    <th className="py-2.5 px-4">Linked WO</th>
                    <th className="py-2.5 px-4 text-right">Qty</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                    <th className="py-2.5 px-4">ETA</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canPo && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPOs.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {p.poNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-800 whitespace-nowrap">{p.vendorName}</td>
                      <td className="py-3 px-4 text-slate-700 max-w-[240px] truncate">{p.materialDesc}</td>
                      <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {p.linkedWoNumber || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                        {p.quantity}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 font-medium whitespace-nowrap">
                        {formatCurrency(p.totalAmount)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {p.expectedDate}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={p.status} />
                      </td>
                      {canPo && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {p.status === 'Draft' && (
                              <button
                                type="button"
                                onClick={() => void issuePo(p)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              >
                                <Send className="w-3 h-3" />
                                Issue
                              </button>
                            )}
                            {p.status !== 'Closed' && (
                              <button
                                type="button"
                                onClick={() => openEditPo(p)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {p.status === 'Draft' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('purchaseOrders', p.id)
                                    .then(() => notify('success', `Deleted ${p.poNumber}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredVendors.length === 0 ? (
        <EmptyState
          title="No vendors registered"
          description="Only authorized editors can create or modify vendor contacts. New entries start pending Admin approval."
          actionLabel={canEditVendors ? 'Add First Vendor' : undefined}
          onAction={canEditVendors ? openNewVend : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Company & Category</th>
                  <th className="py-2.5 px-4">Contact</th>
                  <th className="py-2.5 px-4">Terms</th>
                  <th className="py-2.5 px-4 text-right">Lead Time</th>
                  <th className="py-2.5 px-4 text-right">Rating</th>
                  <th className="py-2.5 px-4">Approval</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredVendors.map((v) => {
                  const approval = v.approvalStatus || 'Approved';
                  return (
                    <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {v.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{v.companyName}</div>
                        <div className="text-slate-500">{v.category}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{v.contactPerson}</div>
                        <div className="text-slate-500">{v.email} · {v.phone}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{v.paymentTerms}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {v.leadTimeDays}d
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {v.rating.toFixed(1)} / 5
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={approval} />
                        {v.approvedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[120px]">
                            by {v.approvedBy}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={v.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isApprover && approval !== 'Approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                void approvePartyRecord('vendors', v.id, 'Approved').catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              title="Approve vendor"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isApprover && approval === 'Pending Approval' && (
                            <button
                              type="button"
                              onClick={() =>
                                void approvePartyRecord('vendors', v.id, 'Rejected').catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Reject vendor"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(v)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="View audit history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {canEditVendors && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditVend(v)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit vendor"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('vendors', v.id)
                                    .then(() => notify('success', `Deleted ${v.companyName}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                title="Delete vendor"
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

      {/* PO Modal */}
      <Modal
        open={poModalOpen}
        title={editingPo ? `Edit ${editingPo.poNumber}` : 'New Purchase Order'}
        subtitle="Select an approved vendor from the Purchasing master registry."
        onClose={() => setPoModalOpen(false)}
      >
        <form onSubmit={(e) => void savePo(e)} className="space-y-4">
          {!editingPo && materialPrices.some((m) => m.unitPrice > 0) && (
            <Field label="Apply Sourced Material Price (Optional)">
              <select
                value=""
                onChange={(e) => {
                  const picked = materialPrices.find((m) => m.id === e.target.value);
                  if (!picked) return;
                  const eta = new Date();
                  eta.setDate(eta.getDate() + Math.max(1, picked.leadTimeDays || 7));
                  setPoForm({
                    ...poForm,
                    vendorId: picked.vendorId,
                    materialDesc: `${picked.materialCode} — ${picked.materialName}`.slice(0, 180),
                    unitPrice: picked.unitPrice,
                    quantity: Math.max(1, picked.moq || poForm.quantity),
                    expectedDate: eta.toISOString().slice(0, 10),
                  });
                }}
                className={inputCls}
              >
                <option value="">Pick an awarded / quoted raw material price...</option>
                {[...materialPrices]
                  .filter((m) => m.unitPrice > 0)
                  .sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.materialCode} — {m.vendorName} · {formatCurrency(m.unitPrice, m.currency)}/{m.uom}
                      {m.isPreferred ? ' (Preferred)' : ''}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="PO Number" required>
              <input
                type="text"
                required
                disabled={Boolean(editingPo)}
                value={poForm.poNumber}
                onChange={(e) => setPoForm({ ...poForm, poNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Approved Vendor" required>
              <select
                required
                value={poForm.vendorId}
                onChange={(e) => setPoForm({ ...poForm, vendorId: e.target.value })}
                className={inputCls}
              >
                <option value="">Select vendor...</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} — {v.companyName}
                    {v.approvalStatus && v.approvalStatus !== 'Approved' ? ` (${v.approvalStatus})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Material / Subcontract Description" required>
            <input
              type="text"
              required
              maxLength={180}
              value={poForm.materialDesc}
              onChange={(e) => setPoForm({ ...poForm, materialDesc: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Link Work Order (Optional)">
              <select
                value={poForm.linkedWoId}
                onChange={(e) => setPoForm({ ...poForm, linkedWoId: e.target.value })}
                className={inputCls}
              >
                <option value="">General Stock Replenishment</option>
                {workOrders.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.woNumber} — {w.partName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Expected Delivery Date" required>
              <input
                type="date"
                required
                value={poForm.expectedDate}
                onChange={(e) => setPoForm({ ...poForm, expectedDate: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Quantity" required>
              <input
                type="number"
                min={1}
                required
                value={poForm.quantity}
                onChange={(e) => setPoForm({ ...poForm, quantity: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Unit Price (USD)" required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={poForm.unitPrice}
                onChange={(e) => setPoForm({ ...poForm, unitPrice: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Status" required>
              <select
                value={poForm.status}
                onChange={(e) => setPoForm({ ...poForm, status: e.target.value as PurchaseOrderStatus })}
                className={inputCls}
              >
                <option value="Draft">Draft</option>
                <option value="Issued">Issued</option>
                <option value="Partially Received">Partially Received</option>
                <option value="Received">Received</option>
                <option value="Closed">Closed</option>
              </select>
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setPoModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingPo ? 'Update PO' : 'Create PO'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Vendor Modal */}
      <Modal
        open={vendModalOpen}
        title={editingVend ? `Edit ${editingVend.companyName}` : 'Add Vendor Master Record'}
        subtitle="Only authorized editors granted Vendors Master access can edit. New records require Admin approval and all changes are audit logged."
        onClose={() => setVendModalOpen(false)}
      >
        <form onSubmit={(e) => void saveVend(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Vendor Code" required>
              <input
                type="text"
                required
                value={vendForm.code}
                onChange={(e) => setVendForm({ ...vendForm, code: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Company Name" required>
              <input
                type="text"
                required
                value={vendForm.companyName}
                onChange={(e) => setVendForm({ ...vendForm, companyName: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Supply Category" required>
              <input
                type="text"
                required
                value={vendForm.category}
                onChange={(e) => setVendForm({ ...vendForm, category: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Contact Person" required>
              <input
                type="text"
                required
                value={vendForm.contactPerson}
                onChange={(e) => setVendForm({ ...vendForm, contactPerson: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email" required>
              <input
                type="email"
                required
                value={vendForm.email}
                onChange={(e) => setVendForm({ ...vendForm, email: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Phone" required>
              <input
                type="text"
                required
                value={vendForm.phone}
                onChange={(e) => setVendForm({ ...vendForm, phone: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="Terms" required>
              <input
                type="text"
                required
                value={vendForm.paymentTerms}
                onChange={(e) => setVendForm({ ...vendForm, paymentTerms: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Lead (Days)" required>
              <input
                type="number"
                min={0}
                required
                value={vendForm.leadTimeDays}
                onChange={(e) => setVendForm({ ...vendForm, leadTimeDays: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Rating (0–5)" required>
              <input
                type="number"
                min={0}
                max={5}
                step="0.1"
                required
                value={vendForm.rating}
                onChange={(e) => setVendForm({ ...vendForm, rating: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Status" required>
              <select
                value={vendForm.status}
                onChange={(e) => setVendForm({ ...vendForm, status: e.target.value as Vendor['status'] })}
                className={inputCls}
              >
                <option value="Approved">Approved</option>
                <option value="Conditional">Conditional</option>
                <option value="Blocked">Blocked</option>
              </select>
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setVendModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingVend ? 'Update Vendor' : 'Save Vendor'}
            </button>
          </div>
        </form>
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.companyName}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'vendors' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
