import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, DollarSign, FileText, History, Download } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import { resolveSalesOrderCurrency, type FinanceTerm, type Invoice, type InvoiceStatus, type SalesOrder } from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  formatCurrency,
  inputCls,
  KpiBlock,
  Modal,
  ModuleTabs,
  ReadOnlyNotice,
  StatusText,
} from './ui/Primitives';

export function FinanceModule() {
  const {
    invoices,
    financeTerms,
    salesOrders,
    customers,
    shipments,
    auditLogs,
    canManage,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    previewNextDocumentNumber,
    consumeDocumentNumber,
    canExportCsv,
    notify,
  } = useErp();

  const canBill = canManage('finance_head');
  const canEditTerms = canManageMaster('financeTerms');
  const [historyTarget, setHistoryTarget] = useState<FinanceTerm | null>(null);
  const [tab, setTab] = useState<'invoices' | 'terms'>(() =>
    canBill ? 'invoices' : 'terms',
  );
  useEffect(() => {
    if (tab === 'invoices' && !canBill && canEditTerms) setTab('terms');
    else if (tab === 'terms' && !canEditTerms && canBill) setTab('invoices');
  }, [tab, canBill, canEditTerms]);
  const [saving, setSaving] = useState(false);

  // Invoice Modal
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invForm, setInvForm] = useState({
    invoiceNumber: '',
    salesOrderId: '',
    invoiceDate: '2027-01-05',
    dueDate: '2027-02-04',
    taxRatePct: 9,
  });

  // Payment Modal
  const [payInv, setPayInv] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState(0);

  // Terms Modal
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [editingTerm, setEditingTerm] = useState<FinanceTerm | null>(null);
  const [termForm, setTermForm] = useState({
    code: '',
    name: '',
    termType: 'Payment Term' as FinanceTerm['termType'],
    netDays: 30,
    ratePct: 0,
    glAccount: '1200-AR',
    status: 'Active' as FinanceTerm['status'],
  });

  const billableSOs = useMemo(
    () =>
      salesOrders.filter(
        (s) =>
          (s.status === 'Shipped' || s.status === 'Ready to Ship') &&
          !invoices.some((i) => i.salesOrderId === s.id),
      ),
    [salesOrders, invoices],
  );

  const summary = useMemo(() => {
    const totalBilled = invoices.reduce((sum, i) => sum + i.totalAmount, 0);
    const totalCollected = invoices.reduce((sum, i) => sum + i.paidAmount, 0);
    const totalOpen = Math.max(0, totalBilled - totalCollected);
    const overdueCount = invoices.filter((i) => i.status === 'Overdue').length;
    return { totalBilled, totalCollected, totalOpen, overdueCount };
  }, [invoices]);

  const openNewInvoice = (fromSo?: SalesOrder) => {
    const defaultTax = financeTerms.find((t) => t.termType === 'Tax Code')?.ratePct ?? 9;
    setInvForm({
      invoiceNumber: previewNextDocumentNumber('invoice').number,
      salesOrderId: fromSo?.id || billableSOs[0]?.id || salesOrders[0]?.id || '',
      invoiceDate: '2027-01-05',
      dueDate: '2027-02-04',
      taxRatePct: defaultTax,
    });
    setInvModalOpen(true);
  };

  const saveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const so = salesOrders.find((s) => s.id === invForm.salesOrderId);
    if (!so) {
      notify('error', 'Select a Sales Order to bill.');
      return;
    }
    const sh = shipments.find((s) => s.salesOrderId === so.id);
    const subtotal = so.totalAmount;
    const taxAmount = Math.round(subtotal * ((Number(invForm.taxRatePct) || 0) / 100) * 100) / 100;
    const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;

    setSaving(true);
    try {
      const finalInvNo = await consumeDocumentNumber('invoice', invForm.invoiceNumber);
      await createRecord('invoices', generateDocId('inv'), {
        invoiceNumber: finalInvNo.trim().slice(0, 40),
        salesOrderId: so.id,
        salesOrderNumber: so.orderNumber,
        shipmentId: sh?.id || '',
        customerId: so.customerId,
        customerName: so.customerName,
        division: so.division,
        invoiceDate: invForm.invoiceDate,
        dueDate: invForm.dueDate,
        subtotal,
        taxAmount,
        totalAmount,
        paidAmount: 0,
        status: 'Issued' as InvoiceStatus,
      });
      await updateRecord('salesOrders', so.id, { status: 'Invoiced' });
      notify('success', `Issued ${finalInvNo} for ${so.orderNumber}.`);
      setInvModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const openPayment = (inv: Invoice) => {
    setPayInv(inv);
    setPayAmount(Math.max(0, Math.round((inv.totalAmount - inv.paidAmount) * 100) / 100));
  };

  const savePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInv) return;
    const addAmt = Math.max(0, Number(payAmount) || 0);
    const nextPaid = Math.min(payInv.totalAmount, Math.round((payInv.paidAmount + addAmt) * 100) / 100);
    const nextStatus: InvoiceStatus = nextPaid >= payInv.totalAmount ? 'Paid' : nextPaid > 0 ? 'Partial' : payInv.status;
    setSaving(true);
    try {
      await updateRecord('invoices', payInv.id, {
        paidAmount: nextPaid,
        status: nextStatus,
      });
      if (nextStatus === 'Paid') {
        await updateRecord('salesOrders', payInv.salesOrderId, { status: 'Paid' });
      }
      notify('success', `Recorded payment of ${formatCurrency(addAmt)} on ${payInv.invoiceNumber}.`);
      setPayInv(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const openNewTerm = () => {
    setEditingTerm(null);
    setTermForm({
      code: '',
      name: '',
      termType: 'Payment Term',
      netDays: 30,
      ratePct: 0,
      glAccount: '1200-AR',
      status: 'Active',
    });
    setTermModalOpen(true);
  };

  const openEditTerm = (t: FinanceTerm) => {
    setEditingTerm(t);
    setTermForm({
      code: t.code,
      name: t.name,
      termType: t.termType,
      netDays: t.netDays,
      ratePct: t.ratePct,
      glAccount: t.glAccount,
      status: t.status,
    });
    setTermModalOpen(true);
  };

  const saveTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: termForm.code.trim().slice(0, 32),
        name: termForm.name.trim().slice(0, 120),
        termType: termForm.termType,
        netDays: Math.max(0, Number(termForm.netDays) || 0),
        ratePct: Math.min(100, Math.max(0, Number(termForm.ratePct) || 0)),
        glAccount: termForm.glAccount.trim().slice(0, 40),
        status: termForm.status,
      };
      if (editingTerm) {
        await updateRecord('financeTerms', editingTerm.id, payload);
        notify('success', `Updated ${payload.code}.`);
      } else {
        await createRecord('financeTerms', generateDocId('fin'), payload);
        notify('success', `Added ${payload.code}.`);
      }
      setTermModalOpen(false);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Finance</h1>
          <p className="text-sm text-slate-500 mt-1">
            Accounts receivable invoicing, cash receipt settlement, payment terms, tax codes, and cost centers.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {canExportCsv &&
            ((tab === 'invoices' && invoices.length > 0) ||
              (tab === 'terms' && financeTerms.length > 0)) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'invoices') {
                  downloadCsv(
                    'forgeline-ar-invoices',
                    ['Invoice No', 'Sales Order', 'Customer', 'Division', 'Invoice Date', 'Due Date', 'Subtotal', 'Tax', 'Total', 'Paid', 'Balance', 'Status'],
                    invoices.map((inv) => [
                      inv.invoiceNumber,
                      inv.salesOrderNumber,
                      inv.customerName,
                      inv.division,
                      inv.invoiceDate,
                      inv.dueDate,
                      inv.subtotal,
                      inv.taxAmount,
                      inv.totalAmount,
                      inv.paidAmount,
                      Math.max(0, inv.totalAmount - inv.paidAmount),
                      inv.status,
                    ]),
                  );
                } else {
                  downloadCsv(
                    'forgeline-finance-terms',
                    ['Code', 'Name', 'Type', 'Net Days', 'Rate %', 'GL Account', 'Status'],
                    financeTerms.map((t) => [
                      t.code,
                      t.name,
                      t.termType,
                      t.netDays,
                      t.ratePct,
                      t.glAccount,
                      t.status,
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
          {(tab === 'invoices' ? canBill : canEditTerms) && (
            <button
              type="button"
              onClick={() => (tab === 'invoices' ? openNewInvoice() : openNewTerm())}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              {tab === 'invoices' ? 'Issue AR Invoice' : 'Add Finance Master'}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiBlock label="Total Invoiced" value={formatCurrency(summary.totalBilled)} meta={`${invoices.length} AR invoices`} />
        <KpiBlock label="Cash Collected" value={formatCurrency(summary.totalCollected)} meta="Settled receipts" tone="positive" />
        <KpiBlock label="Open Receivables" value={formatCurrency(summary.totalOpen)} meta="Pending payment" tone={summary.totalOpen > 0 ? 'warning' : 'neutral'} />
        <KpiBlock label="Overdue Invoices" value={String(summary.overdueCount)} meta="Require follow-up" tone={summary.overdueCount > 0 ? 'critical' : 'neutral'} />
      </div>

      {canBill && billableSOs.length > 0 && tab === 'invoices' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-slate-900 mb-3">
            Orders Ready to Invoice ({billableSOs.length})
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {billableSOs.map((so) => (
              <div
                key={so.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium text-slate-900">
                    {so.orderNumber} · {formatCurrency(so.totalAmount, resolveSalesOrderCurrency(so, customers))}
                  </p>
                  <p className="text-xs text-slate-600 truncate">{so.customerName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => openNewInvoice(so)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Bill
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <ModuleTabs
        tabs={[
          ...(canBill
            ? [{ key: 'invoices', label: 'AR Invoices & Receipts', count: invoices.length }]
            : []),
          ...(canEditTerms
            ? [{ key: 'terms', label: 'Terms, Tax & Cost Centers', count: financeTerms.length }]
            : []),
        ]}
        active={tab}
        onChange={(k) => setTab(k as 'invoices' | 'terms')}
      />

      {tab === 'invoices' ? (
        invoices.length === 0 ? (
          <EmptyState
            title="No AR invoices issued"
            description="Generate invoices from shipped Sales Orders and record cash receipts to close the Order-to-Cash cycle."
            actionLabel={canBill ? 'Issue First Invoice' : undefined}
            onAction={canBill ? () => openNewInvoice() : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Invoice No</th>
                    <th className="py-2.5 px-4">Sales Order</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Due Date</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                    <th className="py-2.5 px-4 text-right">Paid</th>
                    <th className="py-2.5 px-4 text-right">Balance</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canBill && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {invoices.map((inv) => {
                    const balance = Math.max(0, inv.totalAmount - inv.paidAmount);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono font-medium text-slate-900">{inv.invoiceNumber}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">{inv.salesOrderNumber}</td>
                        <td className="py-3 px-4 text-slate-800">{inv.customerName}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{inv.dueDate}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                          {formatCurrency(inv.totalAmount)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-emerald-700">
                          {formatCurrency(inv.paidAmount)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 font-medium">
                          {formatCurrency(balance)}
                        </td>
                        <td className="py-3 px-4"><StatusText status={inv.status} /></td>
                        {canBill && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {inv.status !== 'Paid' && (
                                <button
                                  type="button"
                                  onClick={() => openPayment(inv)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-700 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 rounded cursor-pointer"
                                >
                                  <DollarSign className="w-3 h-3" />
                                  Record Cash
                                </button>
                              )}
                              {inv.status === 'Draft' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void deleteRecord('invoices', inv.id)
                                      .then(() => notify('success', `Deleted ${inv.invoiceNumber}.`))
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : financeTerms.length === 0 ? (
        <EmptyState
          title="No finance master entries"
          description="Only authorized editors granted Terms & Tax Codes access by Admin can edit payment terms, tax rates, and GL cost centers."
          actionLabel={canEditTerms ? 'Add First Entry' : undefined}
          onAction={canEditTerms ? openNewTerm : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4 text-right">Net Days</th>
                  <th className="py-2.5 px-4 text-right">Rate %</th>
                  <th className="py-2.5 px-4">GL Account</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {financeTerms.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900">{t.code}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{t.name}</td>
                    <td className="py-3 px-4 text-slate-600">{t.termType}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">{t.netDays}d</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">{t.ratePct}%</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{t.glAccount}</td>
                    <td className="py-3 px-4"><StatusText status={t.status} /></td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(t)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                          title="View audit history"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {canEditTerms && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditTerm(t)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              title="Edit entry"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void deleteRecord('financeTerms', t.id)
                                  .then(() => notify('success', `Deleted ${t.code}.`))
                                  .catch((e) => notify('error', formatUserFriendlyError(e)))
                              }
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Delete entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Invoice Modal */}
      <Modal
        open={invModalOpen}
        title="Issue AR Invoice"
        subtitle="Issuing an invoice advances the linked Sales Order to Invoiced."
        onClose={() => setInvModalOpen(false)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void saveInvoice(e)} className="space-y-4">
          <Field label="Invoice Number" required>
            <input
              type="text"
              required
              value={invForm.invoiceNumber}
              onChange={(e) => setInvForm({ ...invForm, invoiceNumber: e.target.value })}
              className={`${inputCls} font-mono`}
            />
          </Field>
          <Field label="Sales Order" required>
            <select
              required
              value={invForm.salesOrderId}
              onChange={(e) => setInvForm({ ...invForm, salesOrderId: e.target.value })}
              className={inputCls}
            >
              <option value="">Select sales order...</option>
              {salesOrders.map((so) => (
                <option key={so.id} value={so.id}>
                  {so.orderNumber} — {so.customerName} ({formatCurrency(so.totalAmount, resolveSalesOrderCurrency(so, customers))})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Invoice Date" required>
              <input
                type="date"
                required
                value={invForm.invoiceDate}
                onChange={(e) => setInvForm({ ...invForm, invoiceDate: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Due Date" required>
              <input
                type="date"
                required
                value={invForm.dueDate}
                onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Tax Rate %" required>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                required
                value={invForm.taxRatePct}
                onChange={(e) => setInvForm({ ...invForm, taxRatePct: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setInvModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Issuing...' : 'Issue Invoice'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Cash Receipt Modal */}
      <Modal
        open={Boolean(payInv)}
        title={payInv ? `Record Cash Receipt — ${payInv.invoiceNumber}` : ''}
        subtitle={
          payInv
            ? `Remaining balance: ${formatCurrency(Math.max(0, payInv.totalAmount - payInv.paidAmount))}`
            : ''
        }
        onClose={() => setPayInv(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={(e) => void savePayment(e)} className="space-y-4">
          <Field label="Payment Amount (USD)" required>
            <input
              type="number"
              min={0.01}
              step="0.01"
              max={payInv ? Math.max(0.01, payInv.totalAmount - payInv.paidAmount) : undefined}
              required
              value={payAmount}
              onChange={(e) => setPayAmount(Number(e.target.value))}
              className={`${inputCls} font-mono tabular-nums`}
            />
          </Field>
          <p className="text-xs text-slate-500">
            Paying the full balance marks both the Invoice and Sales Order as Paid, completing Order-to-Cash.
          </p>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setPayInv(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Posting...' : 'Confirm Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Finance Term Modal */}
      <Modal
        open={termModalOpen}
        title={editingTerm ? `Edit ${editingTerm.code}` : 'Add Finance Master Entry'}
        subtitle="Only authorized editors granted Terms & Tax Codes access by Admin can edit. Changes are audit logged."
        onClose={() => setTermModalOpen(false)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void saveTerm(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Code" required>
              <input
                type="text"
                required
                value={termForm.code}
                onChange={(e) => setTermForm({ ...termForm, code: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Type" required>
              <select
                value={termForm.termType}
                onChange={(e) =>
                  setTermForm({ ...termForm, termType: e.target.value as FinanceTerm['termType'] })
                }
                className={inputCls}
              >
                <option value="Payment Term">Payment Term</option>
                <option value="Tax Code">Tax Code</option>
                <option value="Cost Center">Cost Center</option>
              </select>
            </Field>
          </div>
          <Field label="Name / Description" required>
            <input
              type="text"
              required
              value={termForm.name}
              onChange={(e) => setTermForm({ ...termForm, name: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Net Days" required>
              <input
                type="number"
                min={0}
                required
                value={termForm.netDays}
                onChange={(e) => setTermForm({ ...termForm, netDays: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Rate %" required>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                required
                value={termForm.ratePct}
                onChange={(e) => setTermForm({ ...termForm, ratePct: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="GL Account" required>
              <input
                type="text"
                required
                value={termForm.glAccount}
                onChange={(e) => setTermForm({ ...termForm, glAccount: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setTermModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingTerm ? 'Update Entry' : 'Save Entry'}
            </button>
          </div>
        </form>
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.code}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'financeTerms' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
