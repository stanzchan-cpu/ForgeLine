import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  Search,
  History,
  Check,
  X,
  Download,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Upload,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import {
  evaluateSalesOrderLeadTime,
  getSalesOrderEntryDate,
  getTodayIsoDate,
} from '../utils/leadTimeCheck';
import {
  resolveSalesOrderCurrency,
  type CompanyCurrency,
  type Customer,
  type Division,
  type SalesOrder,
  type SalesOrderStatus,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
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

export function SalesModule() {
  const {
    customers,
    salesOrders,
    boms,
    inventory,
    materialPrices,
    vendors,
    workOrders,
    workCenters,
    auditLogs,
    activeDivisions,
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
    canExportCsv,
    notify,
  } = useErp();

  const canOrder = canManage('sales_head');
  const canEditCustomers = canManageMaster('customers');
  const isApprover = isRealAdmin && !previewRole;
  const [historyTarget, setHistoryTarget] = useState<Customer | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [tab, setTab] = useState<'orders' | 'customers'>(() =>
    canOrder ? 'orders' : 'customers',
  );
  useEffect(() => {
    if (tab === 'orders' && !canOrder && canEditCustomers) setTab('customers');
    else if (tab === 'customers' && !canEditCustomers && canOrder) setTab('orders');
  }, [tab, canOrder, canEditCustomers]);
  const [search, setSearch] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<'All' | Division>('All');

  // Sales Order Modal State
  const [soModalOpen, setSoModalOpen] = useState(false);
  const [editingSo, setEditingSo] = useState<SalesOrder | null>(null);
  const [soForm, setSoForm] = useState({
    orderNumber: '',
    customerId: '',
    itemCode: '',
    partName: '',
    division: activeDivisions[0] as Division,
    quantity: 1,
    unitPrice: 0,
    currency: 'USD' as CompanyCurrency,
    deliveryDate: getTodayIsoDate(),
    notes: '',
    status: 'Quote' as SalesOrderStatus,
  });
  const [leadTimeAck, setLeadTimeAck] = useState(false);
  const [showMatBreakdown, setShowMatBreakdown] = useState(false);

  // Customer Modal State
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCust, setEditingCust] = useState<Customer | null>(null);
  const [custForm, setCustForm] = useState({
    code: '',
    companyName: '',
    contactPerson: '',
    email: '',
    phone: '',
    city: '',
    paymentTerms: 'Net 30',
    creditLimit: 100000,
    currency: 'USD' as Customer['currency'],
    divisionFocus: activeDivisions[0] as Division,
    status: 'Active' as Customer['status'],
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (divisionFilter !== 'All' && !activeDivisions.includes(divisionFilter)) {
      setDivisionFilter('All');
    }
  }, [activeDivisions, divisionFilter]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return salesOrders.filter((so) => {
      if (divisionFilter !== 'All' && so.division !== divisionFilter) return false;
      if (!q) return true;
      return (
        so.orderNumber.toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q) ||
        so.partName.toLowerCase().includes(q) ||
        so.itemCode.toLowerCase().includes(q)
      );
    });
  }, [salesOrders, search, divisionFilter]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (divisionFilter !== 'All' && c.divisionFocus !== divisionFilter) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.companyName.toLowerCase().includes(q) ||
        c.contactPerson.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    });
  }, [customers, search, divisionFilter]);

  const soEntryDate = useMemo(
    () => (editingSo ? getSalesOrderEntryDate(editingSo) : getTodayIsoDate()),
    [editingSo],
  );

  const leadTimeCheck = useMemo(
    () =>
      evaluateSalesOrderLeadTime({
        itemCode: soForm.itemCode,
        quantity: soForm.quantity,
        orderDate: soEntryDate,
        deliveryDate: soForm.deliveryDate,
        boms,
        inventory,
        materialPrices,
        vendors,
        workOrders,
        workCenters,
        excludeSoId: editingSo?.id,
      }),
    [
      soForm.itemCode,
      soForm.quantity,
      soForm.deliveryDate,
      soEntryDate,
      boms,
      inventory,
      materialPrices,
      vendors,
      workOrders,
      workCenters,
      editingSo?.id,
    ],
  );

  const openNewSo = () => {
    const defaultCust = customers[0];
    const defaultBom = boms.find((b) => activeDivisions.includes(b.division)) || boms[0];
    const defaultDiv =
      defaultBom && activeDivisions.includes(defaultBom.division)
        ? defaultBom.division
        : activeDivisions[0];
    setEditingSo(null);
    setLeadTimeAck(false);
    setShowMatBreakdown(false);
    setSoForm({
      orderNumber: previewNextDocumentNumber('salesOrder').number,
      customerId: defaultCust?.id || '',
      itemCode: defaultBom?.itemCode || 'FG-CNC-001',
      partName: defaultBom?.partName || '',
      division: defaultDiv,
      quantity: 1,
      unitPrice: defaultBom?.sellingPrice || 500,
      currency: defaultCust?.currency || 'USD',
      deliveryDate: '2027-02-15',
      notes: '',
      status: 'Quote',
    });
    setSoModalOpen(true);
  };

  const openEditSo = (so: SalesOrder) => {
    setEditingSo(so);
    setLeadTimeAck(Boolean(so.leadTimeAcknowledged));
    setShowMatBreakdown(false);
    setSoForm({
      orderNumber: so.orderNumber,
      customerId: so.customerId,
      itemCode: so.itemCode,
      partName: so.partName,
      division: so.division,
      quantity: so.quantity,
      unitPrice: so.unitPrice,
      currency: resolveSalesOrderCurrency(so, customers),
      deliveryDate: so.deliveryDate,
      notes: so.notes,
      status: so.status,
    });
    setSoModalOpen(true);
  };

  const handleBomPick = (code: string) => {
    setLeadTimeAck(false);
    const found = boms.find((b) => b.itemCode === code);
    if (found) {
      setSoForm((prev) => ({
        ...prev,
        itemCode: found.itemCode,
        partName: found.partName,
        division: activeDivisions.includes(found.division) ? found.division : activeDivisions[0],
        unitPrice: found.sellingPrice,
      }));
    } else {
      setSoForm((prev) => ({ ...prev, itemCode: code }));
    }
  };

  const saveSo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = customers.find((c) => c.id === soForm.customerId);
    if (!cust) {
      notify('error', 'Select an active customer from the Sales master registry first.');
      return;
    }
    if (leadTimeCheck.isShort && !leadTimeAck) {
      notify('error', 'Please acknowledge the lead time alert before saving this delivery date.');
      return;
    }
    setSaving(true);
    try {
      const qty = Math.max(1, Number(soForm.quantity) || 1);
      const unitPrice = Math.max(0, Number(soForm.unitPrice) || 0);
      const totalAmount = Math.round(qty * unitPrice * 100) / 100;
      const payload = {
        customerId: cust.id,
        customerName: cust.companyName,
        itemCode: soForm.itemCode.trim().slice(0, 40),
        partName: soForm.partName.trim().slice(0, 160),
        division: soForm.division,
        quantity: qty,
        unitPrice,
        currency: cust.currency,
        totalAmount,
        deliveryDate: soForm.deliveryDate.trim().slice(0, 32),
        notes: soForm.notes.trim().slice(0, 400),
        leadTimeAlert: leadTimeCheck.isShort,
        leadTimeAlertRemark: leadTimeCheck.isShort ? leadTimeCheck.alertRemark : '',
        leadTimeAcknowledged: leadTimeCheck.isShort ? leadTimeAck : false,
        status: soForm.status,
      };
      if (editingSo) {
        await updateRecord('salesOrders', editingSo.id, payload);
        notify(
          'success',
          leadTimeCheck.isShort
            ? `Updated ${editingSo.orderNumber} with lead time alert remark.`
            : `Updated ${editingSo.orderNumber}.`,
        );
      } else {
        const finalOrderNumber = await consumeDocumentNumber('salesOrder', soForm.orderNumber);
        await createRecord('salesOrders', generateDocId('so'), {
          orderNumber: finalOrderNumber.trim().slice(0, 40),
          ...payload,
        });
        notify(
          'success',
          leadTimeCheck.isShort
            ? `Created ${finalOrderNumber} with lead time alert for downstream departments.`
            : `Created ${finalOrderNumber}.`,
        );
      }
      setSoModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmOrder = async (so: SalesOrder) => {
    try {
      await updateRecord('salesOrders', so.id, { status: 'Confirmed' });
      notify('success', `${so.orderNumber} confirmed and ready for Planning.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const openNewCust = () => {
    setEditingCust(null);
    setCustForm({
      code: previewNextDocumentNumber('customer').number,
      companyName: '',
      contactPerson: '',
      email: '',
      phone: '',
      city: '',
      paymentTerms: 'Net 30',
      creditLimit: 100000,
      currency: 'USD',
      divisionFocus: activeDivisions[0],
      status: 'Active',
    });
    setCustModalOpen(true);
  };

  const openEditCust = (c: Customer) => {
    setEditingCust(c);
    setCustForm({
      code: c.code,
      companyName: c.companyName,
      contactPerson: c.contactPerson,
      email: c.email,
      phone: c.phone,
      city: c.city,
      paymentTerms: c.paymentTerms,
      creditLimit: c.creditLimit,
      currency: c.currency,
      divisionFocus: c.divisionFocus,
      status: c.status,
    });
    setCustModalOpen(true);
  };

  const saveCust = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: custForm.code.trim().slice(0, 32),
        companyName: custForm.companyName.trim().slice(0, 140),
        contactPerson: custForm.contactPerson.trim().slice(0, 120),
        email: custForm.email.trim().slice(0, 180),
        phone: custForm.phone.trim().slice(0, 40),
        city: custForm.city.trim().slice(0, 80),
        paymentTerms: custForm.paymentTerms.trim().slice(0, 40),
        creditLimit: Math.max(0, Number(custForm.creditLimit) || 0),
        currency: custForm.currency,
        divisionFocus: custForm.divisionFocus,
        status: custForm.status,
      };
      if (editingCust) {
        await updateRecord('customers', editingCust.id, payload);
        notify('success', `Updated customer ${payload.companyName}.`);
      } else {
        const finalCode = await consumeDocumentNumber('customer', custForm.code);
        await createRecord('customers', generateDocId('cust'), {
          ...payload,
          code: finalCode.trim().slice(0, 32),
          approvalStatus: isApprover ? 'Approved' : 'Pending Approval',
          approvedBy: isApprover ? (profile?.displayName || 'System Admin') : '',
        });
        notify(
          'success',
          isApprover
            ? `Added and approved customer ${payload.companyName} (${finalCode}).`
            : `Submitted ${payload.companyName} (${finalCode}) for Admin approval.`,
        );
      }
      setCustModalOpen(false);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Sales</h1>
          <p className="text-sm text-slate-500 mt-1">
            Quotations, confirmed sales orders, and customer master data registry.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {canExportCsv &&
            ((tab === 'orders' && filteredOrders.length > 0) ||
              (tab === 'customers' && filteredCustomers.length > 0)) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'orders') {
                  downloadCsv(
                    'forgeline-sales-orders',
                    ['Order No', 'Customer', 'Item Code', 'Part Name', 'Division', 'Qty', 'Currency', 'Unit Price', 'Total', 'Due Date', 'Status', 'Lead Time Remark'],
                    filteredOrders.map((so) => [
                      so.orderNumber,
                      so.customerName,
                      so.itemCode,
                      so.partName,
                      so.division,
                      so.quantity,
                      resolveSalesOrderCurrency(so, customers),
                      so.unitPrice,
                      so.totalAmount,
                      so.deliveryDate,
                      so.status,
                      so.leadTimeAlertRemark || '',
                    ]),
                  );
                } else {
                  downloadCsv(
                    'forgeline-customers',
                    ['Code', 'Company', 'Contact Person', 'Email', 'Phone', 'City', 'Division Focus', 'Terms', 'Credit Limit', 'Currency', 'Approval', 'Status'],
                    filteredCustomers.map((c) => [
                      c.code,
                      c.companyName,
                      c.contactPerson,
                      c.email,
                      c.phone,
                      c.city,
                      c.divisionFocus,
                      c.paymentTerms,
                      c.creditLimit,
                      c.currency,
                      c.approvalStatus || 'Approved',
                      c.status,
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
          {tab === 'customers' && canEditCustomers && (
            <button type="button" onClick={() => setImportOpen(true)} className={btnSecondary}>
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
          )}
          {(tab === 'orders' ? canOrder : canEditCustomers) && (
            <button
              type="button"
              onClick={tab === 'orders' ? openNewSo : openNewCust}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              {tab === 'orders' ? 'New Quote / Order' : 'Add Customer'}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            ...(canOrder
              ? [{ key: 'orders', label: 'Quotations & Orders', count: salesOrders.length }]
              : []),
            ...(canEditCustomers
              ? [{ key: 'customers', label: 'Customers Master', count: customers.length }]
              : []),
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'orders' | 'customers')}
        />

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search records..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-48 sm:w-56"
            />
          </div>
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
      </div>

      {tab === 'orders' ? (
        filteredOrders.length === 0 ? (
          <EmptyState
            title="No sales orders found"
            description="Create a quotation or sales order linked to a customer master record to start the Order-to-Cash flow."
            actionLabel={canOrder ? 'New Quote / Order' : undefined}
            onAction={canOrder ? openNewSo : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Order No</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Item / Part</th>
                    <th className="py-2.5 px-4">Division</th>
                    <th className="py-2.5 px-4 text-right">Qty</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                    <th className="py-2.5 px-4">Due</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canOrder && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredOrders.map((so) => (
                    <tr key={so.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {so.orderNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-800 whitespace-nowrap">{so.customerName}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{so.partName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{so.itemCode}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{so.division}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                        {so.quantity}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 font-medium whitespace-nowrap">
                        {formatCurrency(so.totalAmount, resolveSalesOrderCurrency(so, customers))}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        <div>{so.deliveryDate}</div>
                        {so.leadTimeAlert && (
                          <div
                            className="inline-flex items-center gap-1 text-[10px] font-sans font-medium text-amber-700 mt-0.5"
                            title={so.leadTimeAlertRemark || 'Delivery date is shorter than required lead time'}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Lead Time Alert</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={so.status} />
                      </td>
                      {canOrder && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {so.status === 'Quote' && (
                              <button
                                type="button"
                                onClick={() => void confirmOrder(so)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                                title="Confirm Sales Order"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Confirm
                              </button>
                            )}
                            {so.status !== 'Paid' && so.status !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => openEditSo(so)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit order"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(so.status === 'Quote' || so.status === 'Cancelled') && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('salesOrders', so.id)
                                    .then(() => notify('success', `Deleted ${so.orderNumber}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                title="Delete order"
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
      ) : filteredCustomers.length === 0 ? (
        <EmptyState
          title="No customers registered"
          description="Only authorized editors can create or modify customer contacts. New entries start pending Admin approval."
          actionLabel={canEditCustomers ? 'Add First Customer' : undefined}
          onAction={canEditCustomers ? openNewCust : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4">Primary Contact</th>
                  <th className="py-2.5 px-4">Division Focus</th>
                  <th className="py-2.5 px-4">Terms</th>
                  <th className="py-2.5 px-4 text-right">Credit Limit</th>
                  <th className="py-2.5 px-4">Approval</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredCustomers.map((c) => {
                  const approval = c.approvalStatus || 'Approved';
                  return (
                    <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {c.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{c.companyName}</div>
                        <div className="text-slate-500">{c.city}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{c.contactPerson}</div>
                        <div className="text-slate-500">{c.email} · {c.phone}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{c.divisionFocus}</td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{c.paymentTerms}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatCurrency(c.creditLimit, c.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={approval} />
                        {c.approvedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[120px]">
                            by {c.approvedBy}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={c.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isApprover && approval !== 'Approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                void approvePartyRecord('customers', c.id, 'Approved').catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              title="Approve customer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isApprover && approval === 'Pending Approval' && (
                            <button
                              type="button"
                              onClick={() =>
                                void approvePartyRecord('customers', c.id, 'Rejected').catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Reject customer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(c)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="View audit history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {canEditCustomers && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditCust(c)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit customer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('customers', c.id)
                                    .then(() => notify('success', `Removed ${c.companyName}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                title="Delete customer"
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

      {/* Sales Order Modal */}
      <Modal
        open={soModalOpen}
        title={editingSo ? `Edit ${editingSo.orderNumber}` : 'New Quotation / Sales Order'}
        subtitle="Select a registered customer and BOM item or enter custom line details."
        onClose={() => setSoModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={(e) => void saveSo(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Order Number" required>
              <input
                type="text"
                required
                disabled={Boolean(editingSo)}
                value={soForm.orderNumber}
                onChange={(e) => setSoForm({ ...soForm, orderNumber: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Customer" required>
              <select
                required
                value={soForm.customerId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const picked = customers.find((c) => c.id === nextId);
                  setSoForm((prev) => ({
                    ...prev,
                    customerId: nextId,
                    currency: picked?.currency || 'USD',
                  }));
                }}
                className={inputCls}
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.companyName} · {c.currency}
                    {c.approvalStatus && c.approvalStatus !== 'Approved' ? ` (${c.approvalStatus})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="BOM Item Code" required>
              <input
                list="bom-codes-list"
                type="text"
                required
                value={soForm.itemCode}
                onChange={(e) => handleBomPick(e.target.value)}
                className={inputCls}
              />
              <datalist id="bom-codes-list">
                {boms.map((b) => (
                  <option key={b.id} value={b.itemCode}>{b.partName}</option>
                ))}
              </datalist>
            </Field>
            <Field label="Division" required>
              <select
                value={soForm.division}
                onChange={(e) => setSoForm({ ...soForm, division: e.target.value as Division })}
                className={inputCls}
              >
                {editingSo && !activeDivisions.includes(soForm.division) && (
                  <option value={soForm.division}>{soForm.division} (Inactive)</option>
                )}
                {activeDivisions.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Part / Machine Description" required>
            <input
              type="text"
              required
              value={soForm.partName}
              onChange={(e) => setSoForm({ ...soForm, partName: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Quantity" required>
              <input
                type="number"
                min={1}
                required
                value={soForm.quantity}
                onChange={(e) => {
                  setLeadTimeAck(false);
                  setSoForm({ ...soForm, quantity: Number(e.target.value) });
                }}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label={`Unit Price (${soForm.currency})`} required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={soForm.unitPrice}
                onChange={(e) => setSoForm({ ...soForm, unitPrice: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Delivery Date" required>
              <input
                type="date"
                required
                value={soForm.deliveryDate}
                onChange={(e) => {
                  setLeadTimeAck(false);
                  setSoForm({ ...soForm, deliveryDate: e.target.value });
                }}
                className={inputCls}
              />
            </Field>
          </div>

          {/* Live Lead Time & Stock Check */}
          {leadTimeCheck.hasBom ? (
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-2.5 ${
                leadTimeCheck.isShort
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {leadTimeCheck.isShort ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {leadTimeCheck.isShort
                        ? `Lead Time Alert: Delivery in ${leadTimeCheck.availableDays}d is shorter than ${leadTimeCheck.totalRequiredDays}d required (short ${leadTimeCheck.shortfallDays}d)`
                        : `Delivery Window OK: ${leadTimeCheck.availableDays}d available vs ${leadTimeCheck.totalRequiredDays}d required`}
                    </p>
                    <p className="text-[11px] opacity-90 mt-0.5">
                      SO date <span className="font-mono">{leadTimeCheck.orderDate}</span> → Due{' '}
                      <span className="font-mono">{leadTimeCheck.deliveryDate}</span> · Raw Mat:{' '}
                      <span className="font-mono font-semibold">{leadTimeCheck.materialLeadTimeDays}d</span>{' '}
                      {leadTimeCheck.allMaterialsCoveredByStock
                        ? leadTimeCheck.materials.length > 0
                          ? '(excluded — free warehouse stock covers order)'
                          : '(no raw materials in BOM)'
                        : leadTimeCheck.bottleneckMaterial
                          ? `(${leadTimeCheck.bottleneckMaterial.itemCode} short ${leadTimeCheck.bottleneckMaterial.shortageQty} ${leadTimeCheck.bottleneckMaterial.uom})`
                          : ''}{' '}
                      + Prod:{' '}
                      <span className="font-mono font-semibold">{leadTimeCheck.productionLeadTimeDays}d</span>
                      {leadTimeCheck.totalRoutingHrs > 0 && ` (${leadTimeCheck.totalRoutingHrs}h routing)`}
                    </p>
                  </div>
                </div>
                {leadTimeCheck.isShort && (
                  <button
                    type="button"
                    onClick={() => {
                      setSoForm((prev) => ({ ...prev, deliveryDate: leadTimeCheck.suggestedDeliveryDate }));
                      setLeadTimeAck(false);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium bg-white border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Use {leadTimeCheck.suggestedDeliveryDate}
                  </button>
                )}
              </div>

              {leadTimeCheck.materials.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowMatBreakdown((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium underline cursor-pointer opacity-85 hover:opacity-100"
                  >
                    {showMatBreakdown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    {showMatBreakdown ? 'Hide' : 'View'} raw material stock check ({leadTimeCheck.materials.length} items)
                  </button>
                  {showMatBreakdown && (
                    <div className="mt-2 bg-white/90 border border-slate-200 rounded-lg overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                            <th className="py-1.5 px-2.5">Material</th>
                            <th className="py-1.5 px-2 text-right">Need</th>
                            <th className="py-1.5 px-2 text-right">On-Hand</th>
                            <th className="py-1.5 px-2 text-right">Committed</th>
                            <th className="py-1.5 px-2 text-right">Free</th>
                            <th className="py-1.5 px-2 text-right">Short</th>
                            <th className="py-1.5 px-2.5">Pur. Lead</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-800">
                          {leadTimeCheck.materials.map((m) => (
                            <tr key={m.itemCode}>
                              <td className="py-1.5 px-2.5">
                                <div className="font-mono font-medium">{m.itemCode}</div>
                                <div className="text-[10px] text-slate-500 truncate max-w-[140px]">{m.partName}</div>
                              </td>
                              <td className="py-1.5 px-2 font-mono tabular-nums text-right">
                                {m.requiredQty}
                              </td>
                              <td className="py-1.5 px-2 font-mono tabular-nums text-right">
                                {m.inInventory ? m.onHandQty : '—'}
                              </td>
                              <td
                                className="py-1.5 px-2 font-mono tabular-nums text-right"
                                title={
                                  m.committedWoNumbers.length > 0
                                    ? `Committed to: ${m.committedWoNumbers.join(', ')}`
                                    : m.reservedQty > 0
                                      ? `Manual warehouse reserve: ${m.reservedQty}`
                                      : 'No active commitments'
                                }
                              >
                                {m.effectiveCommittedQty > 0 ? (
                                  <span className="text-amber-700 font-medium">
                                    {m.effectiveCommittedQty}
                                  </span>
                                ) : (
                                  '0'
                                )}
                              </td>
                              <td className="py-1.5 px-2 font-mono tabular-nums text-right">
                                {m.freeAvailableQty}
                              </td>
                              <td className="py-1.5 px-2 font-mono tabular-nums text-right">
                                {m.shortageQty > 0 ? (
                                  <span className="text-red-700 font-semibold">{m.shortageQty}</span>
                                ) : (
                                  <span className="text-emerald-700">0</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 whitespace-nowrap">
                                {m.coveredByFreeStock ? (
                                  <span className="text-emerald-700 font-medium">0d (in stock)</span>
                                ) : (
                                  <span className="text-amber-800 font-medium" title={m.leadTimeSource}>
                                    +{m.leadTimeDays}d
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {leadTimeCheck.isShort && (
                <label className="flex items-start gap-2 pt-2 border-t border-amber-200/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={leadTimeAck}
                    onChange={(e) => setLeadTimeAck(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 accent-amber-600"
                  />
                  <span className="text-[11px] font-medium text-amber-950">
                    I acknowledge the delivery date is shorter than the required lead time and agree to include this alert as a remark for Planning, Production, Purchasing, and Logistics.
                  </span>
                </label>
              )}
            </div>
          ) : (
            soForm.itemCode.trim() && (
              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                No matching BOM found for <span className="font-mono">{soForm.itemCode}</span> — automatic raw material &amp; production lead time check is unavailable.
              </p>
            )
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Stage / Status" required>
              <select
                value={soForm.status}
                onChange={(e) => setSoForm({ ...soForm, status: e.target.value as SalesOrderStatus })}
                className={inputCls}
              >
                <option value="Quote">Quote</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </Field>
            <div className="flex flex-col justify-end pb-1">
              <span className="text-xs text-slate-500">Order Total ({soForm.currency})</span>
              <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {formatCurrency((Number(soForm.quantity) || 0) * (Number(soForm.unitPrice) || 0), soForm.currency)}
              </span>
            </div>
          </div>
          <Field label="Engineering / Delivery Notes">
            <textarea
              rows={2}
              maxLength={400}
              value={soForm.notes}
              onChange={(e) => setSoForm({ ...soForm, notes: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setSoModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || (leadTimeCheck.isShort && !leadTimeAck)}
              className={btnPrimary}
            >
              {saving
                ? 'Saving...'
                : editingSo
                  ? leadTimeCheck.isShort
                    ? 'Save with Alert'
                    : 'Save Changes'
                  : leadTimeCheck.isShort
                    ? 'Create with Alert'
                    : 'Create Order'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Master Modal */}
      <Modal
        open={custModalOpen}
        title={editingCust ? `Edit ${editingCust.companyName}` : 'Add Customer Master Record'}
        subtitle="Only authorized editors granted Customers Master access can edit. New records require Admin approval and all changes are audit logged."
        onClose={() => setCustModalOpen(false)}
      >
        <form onSubmit={(e) => void saveCust(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Customer Code" required>
              <input
                type="text"
                required
                value={custForm.code}
                onChange={(e) => setCustForm({ ...custForm, code: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Company Name" required>
              <input
                type="text"
                required
                value={custForm.companyName}
                onChange={(e) => setCustForm({ ...custForm, companyName: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Contact Person" required>
              <input
                type="text"
                required
                value={custForm.contactPerson}
                onChange={(e) => setCustForm({ ...custForm, contactPerson: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="City / Region" required>
              <input
                type="text"
                required
                value={custForm.city}
                onChange={(e) => setCustForm({ ...custForm, city: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email" required>
              <input
                type="email"
                required
                value={custForm.email}
                onChange={(e) => setCustForm({ ...custForm, email: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Phone" required>
              <input
                type="text"
                required
                value={custForm.phone}
                onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Payment Terms" required>
              <input
                type="text"
                required
                value={custForm.paymentTerms}
                onChange={(e) => setCustForm({ ...custForm, paymentTerms: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Credit Limit" required>
              <input
                type="number"
                min={0}
                required
                value={custForm.creditLimit}
                onChange={(e) => setCustForm({ ...custForm, creditLimit: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Currency" required>
              <select
                value={custForm.currency}
                onChange={(e) =>
                  setCustForm({ ...custForm, currency: e.target.value as Customer['currency'] })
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
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Primary Division" required>
              <select
                value={custForm.divisionFocus}
                onChange={(e) =>
                  setCustForm({ ...custForm, divisionFocus: e.target.value as Division })
                }
                className={inputCls}
              >
                {editingCust && !activeDivisions.includes(custForm.divisionFocus) && (
                  <option value={custForm.divisionFocus}>{custForm.divisionFocus} (Inactive)</option>
                )}
                {activeDivisions.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Account Status" required>
              <select
                value={custForm.status}
                onChange={(e) =>
                  setCustForm({ ...custForm, status: e.target.value as Customer['status'] })
                }
                className={inputCls}
              >
                <option value="Active">Active</option>
                <option value="Hold">Hold</option>
                <option value="Inactive">Inactive</option>
              </select>
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setCustModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingCust ? 'Update Customer' : 'Save Customer'}
            </button>
          </div>
        </form>
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.companyName}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'customers' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
      <DataImportModal
        open={importOpen}
        defaultDataset="customers"
        lockDataset
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
}
