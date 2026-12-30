import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Play, CheckCircle2, History, GitBranch, AlertTriangle } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import {
  type Division,
  type Shift,
  type WorkOrder,
  type WorkOrderStatus,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { BomTreeExplorer } from './BomTreeExplorer';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  inputCls,
  Modal,
  ModuleTabs,
  ReadOnlyNotice,
  StatusText,
} from './ui/Primitives';

export function ProductionModule() {
  const {
    workOrders,
    salesOrders,
    shifts,
    boms,
    workCenters,
    inventory,
    materialPrices,
    auditLogs,
    activeDivisions,
    canManage,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    previewNextDocumentNumber,
    consumeDocumentNumber,
    notify,
  } = useErp();

  const canProduce = canManage('production_head');
  const canEditShifts = canManageMaster('shifts');
  const [historyTarget, setHistoryTarget] = useState<Shift | null>(null);
  const [routingWo, setRoutingWo] = useState<WorkOrder | null>(null);
  const [tab, setTab] = useState<'shopFloor' | 'shifts'>(() =>
    canProduce ? 'shopFloor' : 'shifts',
  );
  useEffect(() => {
    if (tab === 'shopFloor' && !canProduce && canEditShifts) setTab('shifts');
    else if (tab === 'shifts' && !canEditShifts && canProduce) setTab('shopFloor');
  }, [tab, canProduce, canEditShifts]);
  const [divisionFilter, setDivisionFilter] = useState<'All' | Division>('All');
  const [saving, setSaving] = useState(false);

  // Progress Modal
  const [logWo, setLogWo] = useState<WorkOrder | null>(null);
  const [logForm, setLogForm] = useState({
    completedQty: 0,
    scrapQty: 0,
    assignedLead: '',
    status: 'In Production' as WorkOrderStatus,
    materialReady: true,
  });

  // Shift Modal
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [shiftForm, setShiftForm] = useState({
    code: '',
    name: '',
    division: activeDivisions[0] as Division,
    supervisor: '',
    startTime: '07:00',
    endTime: '15:30',
    targetOee: 82,
    headcount: 12,
    status: 'Active' as Shift['status'],
  });

  const filteredWOs = useMemo(() => {
    return workOrders.filter((w) => {
      if (divisionFilter !== 'All' && w.division !== divisionFilter) return false;
      return w.status !== 'Draft';
    });
  }, [workOrders, divisionFilter]);

  useEffect(() => {
    if (divisionFilter !== 'All' && !activeDivisions.includes(divisionFilter)) {
      setDivisionFilter('All');
    }
  }, [activeDivisions, divisionFilter]);

  const openLog = (w: WorkOrder) => {
    setLogWo(w);
    setLogForm({
      completedQty: w.completedQty,
      scrapQty: w.scrapQty,
      assignedLead: w.assignedLead,
      status: w.status,
      materialReady: w.materialReady,
    });
  };

  const saveProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logWo) return;
    setSaving(true);
    try {
      await updateRecord('workOrders', logWo.id, {
        completedQty: Math.max(0, Number(logForm.completedQty) || 0),
        scrapQty: Math.max(0, Number(logForm.scrapQty) || 0),
        assignedLead: logForm.assignedLead.trim().slice(0, 100),
        status: logForm.status,
        materialReady: logForm.materialReady,
      });

      if (logWo.salesOrderId && logWo.salesOrderId !== 'STANDALONE') {
        if (logForm.status === 'In Production') {
          await updateRecord('salesOrders', logWo.salesOrderId, { status: 'In Production' });
        } else if (logForm.status === 'Completed') {
          await updateRecord('salesOrders', logWo.salesOrderId, { status: 'Ready to Ship' });
        }
      }

      notify('success', `Shop floor progress logged for ${logWo.woNumber}.`);
      setLogWo(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const quickStart = async (w: WorkOrder) => {
    try {
      await updateRecord('workOrders', w.id, {
        status: 'In Production',
        materialReady: true,
      });
      if (w.salesOrderId && w.salesOrderId !== 'STANDALONE') {
        await updateRecord('salesOrders', w.salesOrderId, { status: 'In Production' });
      }
      notify('success', `${w.woNumber} started on ${w.workCenter}.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const quickComplete = async (w: WorkOrder) => {
    try {
      await updateRecord('workOrders', w.id, {
        completedQty: w.quantity,
        status: 'Completed',
      });
      if (w.salesOrderId && w.salesOrderId !== 'STANDALONE') {
        await updateRecord('salesOrders', w.salesOrderId, { status: 'Ready to Ship' });
      }
      notify('success', `${w.woNumber} completed and marked Ready to Ship.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const openNewShift = () => {
    setEditingShift(null);
    setShiftForm({
      code: previewNextDocumentNumber('shift').number,
      name: '',
      division: activeDivisions[0],
      supervisor: '',
      startTime: '07:00',
      endTime: '15:30',
      targetOee: 82,
      headcount: 10,
      status: 'Active',
    });
    setShiftModalOpen(true);
  };

  const openEditShift = (s: Shift) => {
    setEditingShift(s);
    setShiftForm({
      code: s.code,
      name: s.name,
      division: s.division,
      supervisor: s.supervisor,
      startTime: s.startTime,
      endTime: s.endTime,
      targetOee: s.targetOee,
      headcount: s.headcount,
      status: s.status,
    });
    setShiftModalOpen(true);
  };

  const saveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: shiftForm.code.trim().slice(0, 32),
        name: shiftForm.name.trim().slice(0, 100),
        division: shiftForm.division,
        supervisor: shiftForm.supervisor.trim().slice(0, 100),
        startTime: shiftForm.startTime.trim().slice(0, 16),
        endTime: shiftForm.endTime.trim().slice(0, 16),
        targetOee: Math.min(100, Math.max(0, Number(shiftForm.targetOee) || 0)),
        headcount: Math.max(0, Number(shiftForm.headcount) || 0),
        status: shiftForm.status,
      };
      if (editingShift) {
        await updateRecord('shifts', editingShift.id, payload);
        notify('success', `Updated shift ${payload.code}.`);
      } else {
        const finalCode = await consumeDocumentNumber('shift', shiftForm.code);
        await createRecord('shifts', generateDocId('shift'), {
          ...payload,
          code: finalCode.trim().slice(0, 32),
        });
        notify('success', `Added shift ${finalCode}.`);
      }
      setShiftModalOpen(false);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Production</h1>
          <p className="text-sm text-slate-500 mt-1">
            Shop floor job execution, output logging, QA sign-off, and shift master schedules.
          </p>
        </div>
        {canEditShifts && tab === 'shifts' && (
          <button type="button" onClick={openNewShift} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" />
            Add Shift Schedule
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            ...(canProduce
              ? [{ key: 'shopFloor', label: 'Shop Floor Execution', count: filteredWOs.length }]
              : []),
            ...(canEditShifts
              ? [{ key: 'shifts', label: 'Shift Schedules Master', count: shifts.length }]
              : []),
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'shopFloor' | 'shifts')}
        />
        {tab === 'shopFloor' && (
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
        )}
      </div>

      {tab === 'shopFloor' ? (
        filteredWOs.length === 0 ? (
          <EmptyState
            title="No released jobs on the floor"
            description="Once Planning releases a Work Order, it appears here for CNC, Sheet Metal, Automation, or Machine Assembly execution."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredWOs.map((w) => {
              const pct = Math.min(100, Math.round((w.completedQty / Math.max(1, w.quantity)) * 100));
              const matchedBom = boms.find(
                (b) => b.itemCode.toLowerCase() === w.itemCode.toLowerCase(),
              );
              const ops = matchedBom?.routingOperations || [];
              const qcGates = ops.filter((o) => o.qcRequired).length;
              const plannedHrs =
                Math.round(
                  ops.reduce(
                    (s, o) => s + (Number(o.setupHrs) || 0) + (Number(o.runHrsPerUnit) || 0) * w.quantity,
                    0,
                  ) * 10,
                ) / 10;
              return (
                <div
                  key={w.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-slate-500">
                          {w.woNumber} · {w.salesOrderNumber} · {w.division}
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900 mt-1">
                          {w.partName}
                        </h3>
                      </div>
                      <StatusText status={w.status} />
                    </div>
                    <div className="mt-3 text-xs text-slate-600 grid grid-cols-2 gap-2">
                      <div>Work Center: <span className="text-slate-900">{w.workCenter}</span></div>
                      <div>Lead: <span className="text-slate-900">{w.assignedLead}</span></div>
                      <div>Due: <span className="font-mono tabular-nums text-slate-900">{w.dueDate}</span></div>
                      <div>Scrap: <span className="font-mono tabular-nums text-slate-900">{w.scrapQty} pcs</span></div>
                      {ops.length > 0 && (
                        <div className="col-span-2 text-[11px] font-mono text-slate-500">
                          Routing: {ops.length} ops · {plannedHrs}h est · {qcGates} QC gates
                        </div>
                      )}
                    </div>
                    {(() => {
                      const linkedSo = salesOrders.find((s) => s.id === w.salesOrderId);
                      const remark = w.remarks || linkedSo?.leadTimeAlertRemark || '';
                      const isAlert = Boolean(w.leadTimeAlert || linkedSo?.leadTimeAlert);
                      if (!remark) return null;
                      return (
                        <div
                          className={`mt-3 rounded-lg border px-3 py-2 text-[11px] flex items-start gap-2 ${
                            isAlert
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {isAlert && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />}
                          <span>{remark}</span>
                        </div>
                      );
                    })()}
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-slate-500">Output Progress</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">
                          {w.completedQty} / {w.quantity} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#1D4ED8] transition-transform origin-left"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <div>
                      {matchedBom && (
                        <button
                          type="button"
                          onClick={() => setRoutingWo(w)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          Routing & BOM
                        </button>
                      )}
                    </div>
                    {canProduce && w.status !== 'Completed' && (
                      <div className="flex items-center gap-2">
                        {w.status === 'Released' && (
                          <button
                            type="button"
                            onClick={() => void quickStart(w)}
                            className={btnSecondary}
                          >
                            <Play className="w-3.5 h-3.5" />
                            Start Job
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openLog(w)}
                          className={btnSecondary}
                        >
                          Log Output
                        </button>
                        <button
                          type="button"
                          onClick={() => void quickComplete(w)}
                          className={btnPrimary}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Complete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : shifts.length === 0 ? (
        <EmptyState
          title="No shift schedules configured"
          description="Only authorized editors granted Shift Schedules access by Admin can create or modify shift hours and target OEE."
          actionLabel={canEditShifts ? 'Add First Shift' : undefined}
          onAction={canEditShifts ? openNewShift : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Shift Name</th>
                  <th className="py-2.5 px-4">Division</th>
                  <th className="py-2.5 px-4">Supervisor</th>
                  <th className="py-2.5 px-4">Hours</th>
                  <th className="py-2.5 px-4 text-right">Headcount</th>
                  <th className="py-2.5 px-4 text-right">Target OEE</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900">{s.code}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{s.name}</td>
                    <td className="py-3 px-4 text-slate-600">{s.division}</td>
                    <td className="py-3 px-4 text-slate-700">{s.supervisor}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                      {s.startTime}–{s.endTime}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                      {s.headcount}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {s.targetOee}%
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={s.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(s)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                          title="View audit history"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {canEditShifts && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditShift(s)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              title="Edit shift"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void deleteRecord('shifts', s.id)
                                  .then(() => notify('success', `Deleted ${s.code}.`))
                                  .catch((e) => notify('error', formatUserFriendlyError(e)))
                              }
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Delete shift"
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

      {/* Log Progress Modal */}
      <Modal
        open={Boolean(logWo)}
        title={logWo ? `Log Output — ${logWo.woNumber}` : ''}
        subtitle={logWo?.partName}
        onClose={() => setLogWo(null)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void saveProgress(e)} className="space-y-4">
          {logWo && (() => {
            const linkedSo = salesOrders.find((s) => s.id === logWo.salesOrderId);
            const remark = logWo.remarks || linkedSo?.leadTimeAlertRemark || '';
            const isAlert = Boolean(logWo.leadTimeAlert || linkedSo?.leadTimeAlert);
            if (!remark) return null;
            return (
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                  isAlert
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {isAlert && <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />}
                <span>{remark}</span>
              </div>
            );
          })()}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Completed Qty" required>
              <input
                type="number"
                min={0}
                required
                value={logForm.completedQty}
                onChange={(e) => setLogForm({ ...logForm, completedQty: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Scrap Qty" required>
              <input
                type="number"
                min={0}
                required
                value={logForm.scrapQty}
                onChange={(e) => setLogForm({ ...logForm, scrapQty: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <Field label="Assigned Operator / Lead" required>
            <input
              type="text"
              required
              value={logForm.assignedLead}
              onChange={(e) => setLogForm({ ...logForm, assignedLead: e.target.value })}
              className={inputCls}
            />
          </Field>
          <Field label="Stage" required>
            <select
              value={logForm.status}
              onChange={(e) => setLogForm({ ...logForm, status: e.target.value as WorkOrderStatus })}
              className={inputCls}
            >
              <option value="In Production">In Production</option>
              <option value="QA Inspection">QA Inspection</option>
              <option value="Completed">Completed (Ready to Ship)</option>
              <option value="On Hold">On Hold</option>
            </select>
          </Field>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setLogWo(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Updating...' : 'Save Output'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Shift Modal */}
      <Modal
        open={shiftModalOpen}
        title={editingShift ? `Edit ${editingShift.code}` : 'Add Shift Schedule'}
        subtitle="Only authorized editors granted Shift Schedules access by Admin can edit. Changes are audit logged."
        onClose={() => setShiftModalOpen(false)}
      >
        <form onSubmit={(e) => void saveShift(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Shift Code" required>
              <input
                type="text"
                required
                value={shiftForm.code}
                onChange={(e) => setShiftForm({ ...shiftForm, code: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Shift Name" required>
              <input
                type="text"
                required
                value={shiftForm.name}
                onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Division" required>
              <select
                value={shiftForm.division}
                onChange={(e) => setShiftForm({ ...shiftForm, division: e.target.value as Division })}
                className={inputCls}
              >
                {editingShift && !activeDivisions.includes(shiftForm.division) && (
                  <option value={shiftForm.division}>{shiftForm.division} (Inactive)</option>
                )}
                {activeDivisions.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Supervisor" required>
              <input
                type="text"
                required
                value={shiftForm.supervisor}
                onChange={(e) => setShiftForm({ ...shiftForm, supervisor: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="Start" required>
              <input
                type="time"
                required
                value={shiftForm.startTime}
                onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="End" required>
              <input
                type="time"
                required
                value={shiftForm.endTime}
                onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Headcount" required>
              <input
                type="number"
                min={0}
                required
                value={shiftForm.headcount}
                onChange={(e) => setShiftForm({ ...shiftForm, headcount: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Target OEE %" required>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={shiftForm.targetOee}
                onChange={(e) => setShiftForm({ ...shiftForm, targetOee: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setShiftModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingShift ? 'Update Shift' : 'Save Shift'}
            </button>
          </div>
        </form>
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.code}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'shifts' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
      <Modal
        open={Boolean(routingWo)}
        title={routingWo ? `Shop Floor Routing & BOM — ${routingWo.woNumber}` : ''}
        subtitle={
          routingWo
            ? `${routingWo.itemCode} · ${routingWo.partName} (Build Qty: ${routingWo.quantity})`
            : ''
        }
        onClose={() => setRoutingWo(null)}
        maxWidth="max-w-5xl"
      >
        {routingWo && (() => {
          const root = boms.find(
            (b) => b.itemCode.toLowerCase() === routingWo.itemCode.toLowerCase(),
          );
          if (!root) {
            return (
              <p className="text-xs text-slate-500 py-6 text-center">
                No matching BOM master record found for {routingWo.itemCode}.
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
              orderQty={routingWo.quantity}
              defaultSubTab="routing"
            />
          );
        })()}
      </Modal>
    </div>
  );
}
