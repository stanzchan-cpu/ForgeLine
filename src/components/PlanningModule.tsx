import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, CalendarCheck, Search, History, GitBranch } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import {
  DIVISIONS,
  type Division,
  type SalesOrder,
  type WorkCenter,
  type WorkOrder,
  type WorkOrderStatus,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import type { SubAssemblyRequirementRow } from '../utils/bomTree';
import { BomTreeExplorer } from './BomTreeExplorer';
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

export function PlanningModule() {
  const {
    workOrders,
    workCenters,
    salesOrders,
    boms,
    inventory,
    materialPrices,
    auditLogs,
    canManage,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    previewNextDocumentNumber,
    consumeDocumentNumber,
    notify,
  } = useErp();

  const canPlan = canManage('planning_head');
  const canEditWorkCenters = canManageMaster('workCenters');
  const [historyTarget, setHistoryTarget] = useState<WorkCenter | null>(null);
  const [explosionWo, setExplosionWo] = useState<WorkOrder | null>(null);
  const [tab, setTab] = useState<'workOrders' | 'workCenters'>('workOrders');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Work Order Modal
  const [woModalOpen, setWoModalOpen] = useState(false);
  const [editingWo, setEditingWo] = useState<WorkOrder | null>(null);
  const [woForm, setWoForm] = useState({
    woNumber: '',
    salesOrderId: 'STANDALONE',
    salesOrderNumber: 'STANDALONE',
    customerName: 'Internal Stock',
    itemCode: '',
    partName: '',
    division: 'CNC Machining' as Division,
    workCenter: '',
    quantity: 1,
    dueDate: '2027-01-25',
    priority: 'Standard' as WorkOrder['priority'],
    materialReady: false,
    assignedLead: 'Production Lead',
    status: 'Released' as WorkOrderStatus,
  });

  // Work Center Modal
  const [wcModalOpen, setWcModalOpen] = useState(false);
  const [editingWc, setEditingWc] = useState<WorkCenter | null>(null);
  const [wcForm, setWcForm] = useState({
    code: '',
    name: '',
    division: 'CNC Machining' as Division,
    machineType: '',
    hourlyRate: 110,
    dailyCapacityHrs: 16,
    status: 'Operational' as WorkCenter['status'],
  });

  const confirmedSOs = useMemo(
    () => salesOrders.filter((s) => s.status === 'Confirmed'),
    [salesOrders],
  );

  const filteredWOs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workOrders.filter((w) => {
      if (!q) return true;
      return (
        w.woNumber.toLowerCase().includes(q) ||
        w.salesOrderNumber.toLowerCase().includes(q) ||
        w.partName.toLowerCase().includes(q) ||
        w.workCenter.toLowerCase().includes(q)
      );
    });
  }, [workOrders, search]);

  const filteredWCs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workCenters.filter((c) => {
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.machineType.toLowerCase().includes(q)
      );
    });
  }, [workCenters, search]);

  const openNewWo = (fromSo?: SalesOrder) => {
    const matchedBom = fromSo
      ? boms.find((b) => b.itemCode.toLowerCase() === fromSo.itemCode.toLowerCase())
      : undefined;
    const firstOpWc = matchedBom?.routingOperations?.slice().sort((a, b) => a.seq - b.seq)[0]?.workCenter;
    const defaultWc =
      firstOpWc ||
      workCenters.find((c) => !fromSo || c.division === fromSo.division)?.name ||
      workCenters[0]?.name ||
      'Primary Cell';
    setEditingWo(null);
    setWoForm({
      woNumber: previewNextDocumentNumber('workOrder').number,
      salesOrderId: fromSo?.id || 'STANDALONE',
      salesOrderNumber: fromSo?.orderNumber || 'STANDALONE',
      customerName: fromSo?.customerName || 'Internal Stock',
      itemCode: fromSo?.itemCode || 'FG-CNC-410',
      partName: fromSo?.partName || '',
      division: fromSo?.division || 'CNC Machining',
      workCenter: defaultWc,
      quantity: fromSo?.quantity || 1,
      dueDate: fromSo?.deliveryDate || '2027-01-25',
      priority: 'Standard',
      materialReady: false,
      assignedLead: 'Raymond Goh',
      status: 'Released',
    });
    setWoModalOpen(true);
  };

  const openSubAssemblyWo = (parentWo: WorkOrder, sub: SubAssemblyRequirementRow) => {
    setExplosionWo(null);
    setEditingWo(null);
    setWoForm({
      woNumber: previewNextDocumentNumber('workOrder').number,
      salesOrderId: parentWo.salesOrderId,
      salesOrderNumber: parentWo.salesOrderNumber,
      customerName: parentWo.customerName,
      itemCode: sub.itemCode,
      partName: `${sub.partName} (for ${parentWo.woNumber})`.slice(0, 160),
      division: sub.division,
      workCenter: sub.defaultWorkCenter,
      quantity: Math.max(1, Math.ceil(sub.requiredQty)),
      dueDate: parentWo.dueDate,
      priority: parentWo.priority,
      materialReady: false,
      assignedLead: parentWo.assignedLead,
      status: 'Released',
    });
    setWoModalOpen(true);
  };

  const openEditWo = (w: WorkOrder) => {
    setEditingWo(w);
    setWoForm({
      woNumber: w.woNumber,
      salesOrderId: w.salesOrderId,
      salesOrderNumber: w.salesOrderNumber,
      customerName: w.customerName,
      itemCode: w.itemCode,
      partName: w.partName,
      division: w.division,
      workCenter: w.workCenter,
      quantity: w.quantity,
      dueDate: w.dueDate,
      priority: w.priority,
      materialReady: w.materialReady,
      assignedLead: w.assignedLead,
      status: w.status,
    });
    setWoModalOpen(true);
  };

  const saveWo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingWo) {
        await updateRecord('workOrders', editingWo.id, {
          workCenter: woForm.workCenter.trim().slice(0, 100),
          quantity: Math.max(1, Number(woForm.quantity) || 1),
          dueDate: woForm.dueDate.trim().slice(0, 32),
          priority: woForm.priority,
          materialReady: woForm.materialReady,
          assignedLead: woForm.assignedLead.trim().slice(0, 100),
          status: woForm.status,
        });
        notify('success', `Updated ${editingWo.woNumber}.`);
      } else {
        const finalWoNumber = await consumeDocumentNumber('workOrder', woForm.woNumber);
        await createRecord('workOrders', generateDocId('wo'), {
          woNumber: finalWoNumber.trim().slice(0, 40),
          salesOrderId: woForm.salesOrderId,
          salesOrderNumber: woForm.salesOrderNumber.trim().slice(0, 40),
          customerName: woForm.customerName.trim().slice(0, 140),
          itemCode: woForm.itemCode.trim().slice(0, 40),
          partName: woForm.partName.trim().slice(0, 160),
          division: woForm.division,
          workCenter: woForm.workCenter.trim().slice(0, 100),
          quantity: Math.max(1, Number(woForm.quantity) || 1),
          completedQty: 0,
          scrapQty: 0,
          dueDate: woForm.dueDate.trim().slice(0, 32),
          priority: woForm.priority,
          materialReady: woForm.materialReady,
          assignedLead: woForm.assignedLead.trim().slice(0, 100),
          status: woForm.status,
        });
        if (woForm.salesOrderId !== 'STANDALONE') {
          await updateRecord('salesOrders', woForm.salesOrderId, {
            status: 'Planned',
          });
        }
        notify('success', `Scheduled ${finalWoNumber}.`);
      }
      setWoModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const openNewWc = () => {
    setEditingWc(null);
    setWcForm({
      code: previewNextDocumentNumber('workCenter').number,
      name: '',
      division: 'CNC Machining',
      machineType: '',
      hourlyRate: 120,
      dailyCapacityHrs: 16,
      status: 'Operational',
    });
    setWcModalOpen(true);
  };

  const openEditWc = (c: WorkCenter) => {
    setEditingWc(c);
    setWcForm({
      code: c.code,
      name: c.name,
      division: c.division,
      machineType: c.machineType,
      hourlyRate: c.hourlyRate,
      dailyCapacityHrs: c.dailyCapacityHrs,
      status: c.status,
    });
    setWcModalOpen(true);
  };

  const saveWc = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: wcForm.code.trim().slice(0, 32),
        name: wcForm.name.trim().slice(0, 120),
        division: wcForm.division,
        machineType: wcForm.machineType.trim().slice(0, 80),
        hourlyRate: Math.max(0, Number(wcForm.hourlyRate) || 0),
        dailyCapacityHrs: Math.min(24, Math.max(0, Number(wcForm.dailyCapacityHrs) || 0)),
        status: wcForm.status,
      };
      if (editingWc) {
        await updateRecord('workCenters', editingWc.id, payload);
        notify('success', `Updated work center ${payload.code}.`);
      } else {
        const finalCode = await consumeDocumentNumber('workCenter', wcForm.code);
        await createRecord('workCenters', generateDocId('wc'), {
          ...payload,
          code: finalCode.trim().slice(0, 32),
        });
        notify('success', `Added work center ${finalCode}.`);
      }
      setWcModalOpen(false);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Planning</h1>
          <p className="text-sm text-slate-500 mt-1">
            Master production scheduling, work orders, and work center capacity master data.
          </p>
        </div>
        {(tab === 'workOrders' ? canPlan : canEditWorkCenters) && (
          <button
            type="button"
            onClick={() => (tab === 'workOrders' ? openNewWo() : openNewWc())}
            className={btnPrimary}
          >
            <Plus className="w-3.5 h-3.5" />
            {tab === 'workOrders' ? 'Schedule Work Order' : 'Add Work Center'}
          </button>
        )}
      </div>

      {tab === 'workOrders' && !canPlan && (
        <ReadOnlyNotice department="Planning Work Orders" ownerLabel="Planning Dept Head" />
      )}
      {tab === 'workCenters' && !canEditWorkCenters && (
        <ReadOnlyNotice department="Work Centers Master" ownerLabel="Work Centers" />
      )}

      {/* Confirmed SO Queue */}
      {canPlan && confirmedSOs.length > 0 && tab === 'workOrders' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-slate-900 mb-3">
            Confirmed Sales Orders Awaiting Work Order ({confirmedSOs.length})
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {confirmedSOs.map((so) => (
              <div
                key={so.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium text-slate-900">
                    {so.orderNumber} · {so.quantity} pcs
                  </p>
                  <p className="text-xs text-slate-600 truncate">
                    {so.partName} ({so.division})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openNewWo(so)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CalendarCheck className="w-3.5 h-3.5" />
                  Plan WO
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            { key: 'workOrders', label: 'Work Orders', count: workOrders.length },
            { key: 'workCenters', label: 'Work Centers Master', count: workCenters.length },
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'workOrders' | 'workCenters')}
        />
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
      </div>

      {tab === 'workOrders' ? (
        filteredWOs.length === 0 ? (
          <EmptyState
            title="No work orders scheduled"
            description="Convert confirmed Sales Orders into Production Work Orders assigned to specific division work centers."
            actionLabel={canPlan ? 'Schedule First Work Order' : undefined}
            onAction={canPlan ? () => openNewWo() : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">WO No</th>
                    <th className="py-2.5 px-4">Source SO</th>
                    <th className="py-2.5 px-4">Part & Division</th>
                    <th className="py-2.5 px-4">Work Center</th>
                    <th className="py-2.5 px-4 text-right">Progress</th>
                    <th className="py-2.5 px-4">Due</th>
                    <th className="py-2.5 px-4">Priority</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredWOs.map((w) => {
                    const matchedBom = boms.find(
                      (b) => b.itemCode.toLowerCase() === w.itemCode.toLowerCase(),
                    );
                    return (
                    <tr key={w.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {w.woNumber}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {w.salesOrderNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{w.partName}</div>
                        <div className="text-[11px] text-slate-500">
                          {w.itemCode} · {w.division} · {w.materialReady ? 'Material Ready' : 'Awaiting Material'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{w.workCenter}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {w.completedQty}/{w.quantity}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {w.dueDate}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={w.priority} />
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={w.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {matchedBom && (
                            <button
                              type="button"
                              onClick={() => setExplosionWo(w)}
                              className="p-1.5 text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              title="BOM explosion, stock shortages & routing"
                            >
                              <GitBranch className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canPlan && w.status !== 'Completed' && (
                            <button
                              type="button"
                              onClick={() => openEditWo(w)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              title="Edit work order"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canPlan && w.status === 'Draft' && (
                            <button
                              type="button"
                              onClick={() =>
                                void deleteRecord('workOrders', w.id)
                                  .then(() => notify('success', `Deleted ${w.woNumber}.`))
                                  .catch((e) => notify('error', formatUserFriendlyError(e)))
                              }
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Delete work order"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
        )
      ) : filteredWCs.length === 0 ? (
        <EmptyState
          title="No work centers defined"
          description="Only authorized editors granted Work Centers access by Admin can create or modify machine rates and capacity."
          actionLabel={canEditWorkCenters ? 'Add First Work Center' : undefined}
          onAction={canEditWorkCenters ? openNewWc : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Work Center Name</th>
                  <th className="py-2.5 px-4">Division</th>
                  <th className="py-2.5 px-4">Machine Type</th>
                  <th className="py-2.5 px-4 text-right">Hourly Rate</th>
                  <th className="py-2.5 px-4 text-right">Cap (Hrs/Day)</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredWCs.map((wc) => (
                  <tr key={wc.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {wc.code}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{wc.name}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{wc.division}</td>
                    <td className="py-3 px-4 text-slate-600">{wc.machineType}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {formatCurrency(wc.hourlyRate)}/h
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                      {wc.dailyCapacityHrs}h
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={wc.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(wc)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                          title="View audit history"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {canEditWorkCenters && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditWc(wc)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              title="Edit work center"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void deleteRecord('workCenters', wc.id)
                                  .then(() => notify('success', `Deleted ${wc.code}.`))
                                  .catch((e) => notify('error', formatUserFriendlyError(e)))
                              }
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Delete work center"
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

      {/* Work Order Modal */}
      <Modal
        open={woModalOpen}
        title={editingWo ? `Edit ${editingWo.woNumber}` : 'Schedule Production Work Order'}
        subtitle="Linking a confirmed Sales Order automatically advances it to Planned."
        onClose={() => setWoModalOpen(false)}
      >
        <form onSubmit={(e) => void saveWo(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="WO Number" required>
              <input
                type="text"
                required
                disabled={Boolean(editingWo)}
                value={woForm.woNumber}
                onChange={(e) => setWoForm({ ...woForm, woNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Division" required>
              <select
                disabled={Boolean(editingWo)}
                value={woForm.division}
                onChange={(e) => setWoForm({ ...woForm, division: e.target.value as Division })}
                className={inputCls}
              >
                {DIVISIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Part / Assembly Name" required>
            <input
              type="text"
              required
              disabled={Boolean(editingWo)}
              value={woForm.partName}
              onChange={(e) => setWoForm({ ...woForm, partName: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Work Center" required>
              <input
                list="wc-options"
                type="text"
                required
                value={woForm.workCenter}
                onChange={(e) => setWoForm({ ...woForm, workCenter: e.target.value })}
                className={inputCls}
              />
              <datalist id="wc-options">
                {workCenters.map((wc) => (
                  <option key={wc.id} value={wc.name}>{wc.code}</option>
                ))}
              </datalist>
            </Field>
            <Field label="Assigned Lead" required>
              <input
                type="text"
                required
                value={woForm.assignedLead}
                onChange={(e) => setWoForm({ ...woForm, assignedLead: e.target.value })}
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
                value={woForm.quantity}
                onChange={(e) => setWoForm({ ...woForm, quantity: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Due Date" required>
              <input
                type="date"
                required
                value={woForm.dueDate}
                onChange={(e) => setWoForm({ ...woForm, dueDate: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Priority" required>
              <select
                value={woForm.priority}
                onChange={(e) =>
                  setWoForm({ ...woForm, priority: e.target.value as WorkOrder['priority'] })
                }
                className={inputCls}
              >
                <option value="Standard">Standard</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </Field>
          </div>
          <div className="flex items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={woForm.materialReady}
                onChange={(e) => setWoForm({ ...woForm, materialReady: e.target.checked })}
                className="rounded border-slate-300"
              />
              Raw material / kitted parts confirmed ready
            </label>
            <select
              value={woForm.status}
              onChange={(e) => setWoForm({ ...woForm, status: e.target.value as WorkOrderStatus })}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="Draft">Draft</option>
              <option value="Released">Released</option>
              <option value="On Hold">On Hold</option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setWoModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingWo ? 'Save Changes' : 'Create Work Order'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Work Center Modal */}
      <Modal
        open={wcModalOpen}
        title={editingWc ? `Edit ${editingWc.code}` : 'Add Work Center Master'}
        subtitle="Only authorized editors granted Work Centers access by Admin can edit. Changes are audit logged."
        onClose={() => setWcModalOpen(false)}
      >
        <form onSubmit={(e) => void saveWc(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Code" required>
              <input
                type="text"
                required
                value={wcForm.code}
                onChange={(e) => setWcForm({ ...wcForm, code: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Work Center Name" required>
              <input
                type="text"
                required
                value={wcForm.name}
                onChange={(e) => setWcForm({ ...wcForm, name: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Division" required>
              <select
                value={wcForm.division}
                onChange={(e) => setWcForm({ ...wcForm, division: e.target.value as Division })}
                className={inputCls}
              >
                {DIVISIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Machine Type" required>
              <input
                type="text"
                required
                value={wcForm.machineType}
                onChange={(e) => setWcForm({ ...wcForm, machineType: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Hourly Rate (USD)" required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={wcForm.hourlyRate}
                onChange={(e) => setWcForm({ ...wcForm, hourlyRate: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Daily Capacity (Hrs)" required>
              <input
                type="number"
                min={0}
                max={24}
                required
                value={wcForm.dailyCapacityHrs}
                onChange={(e) => setWcForm({ ...wcForm, dailyCapacityHrs: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Status" required>
              <select
                value={wcForm.status}
                onChange={(e) => setWcForm({ ...wcForm, status: e.target.value as WorkCenter['status'] })}
                className={inputCls}
              >
                <option value="Operational">Operational</option>
                <option value="Maintenance">Maintenance</option>
                <option value="Offline">Offline</option>
              </select>
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setWcModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingWc ? 'Update Center' : 'Save Center'}
            </button>
          </div>
        </form>
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.code}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'workCenters' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
      <Modal
        open={Boolean(explosionWo)}
        title={explosionWo ? `BOM Explosion & Routing — ${explosionWo.woNumber}` : ''}
        subtitle={
          explosionWo
            ? `${explosionWo.itemCode} · ${explosionWo.partName} (Build Qty: ${explosionWo.quantity})`
            : ''
        }
        onClose={() => setExplosionWo(null)}
        maxWidth="max-w-5xl"
      >
        {explosionWo && (() => {
          const root = boms.find(
            (b) => b.itemCode.toLowerCase() === explosionWo.itemCode.toLowerCase(),
          );
          if (!root) {
            return (
              <p className="text-xs text-slate-500 py-6 text-center">
                No matching BOM master record found for {explosionWo.itemCode}.
              </p>
            );
          }
          return (
            <BomTreeExplorer
              rootBom={root}
              allBoms={boms}
              workCenters={workCenters}
              inventory={inventory}
              materialPrices={materialPrices}
              orderQty={explosionWo.quantity}
              onPlanSubWo={canPlan ? (sub) => openSubAssemblyWo(explosionWo, sub) : undefined}
            />
          );
        })()}
      </Modal>
    </div>
  );
}
