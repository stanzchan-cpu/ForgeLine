import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, CalendarCheck, Search, History, GitBranch, AlertTriangle, ClipboardList, ArrowRight } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import {
  getBuyItemCategory,
  getPrLines,
  isBuyItemType,
  summarizePrDescription,
  type CompanyCurrency,
  type Division,
  type PurchaseRequisition,
  type PurchaseRequisitionLine,
  type SalesOrder,
  type WorkCenter,
  type WorkOrder,
  type WorkOrderStatus,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { inferItemType, type SubAssemblyRequirementRow } from '../utils/bomTree';
import { combineWorkOrderRemarks } from '../utils/leadTimeCheck';
import {
  computeMaterialDemandPrompts,
  subtractDaysIso,
  type MaterialDemandPromptRow,
} from '../utils/materialDemand';
import { BomTreeExplorer } from './BomTreeExplorer';
import {
  findEngineeringItemByCode,
  MaterialCodeLookupField,
} from './MaterialCodeLookupField';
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

export function PlanningModule({ onOpenEngineering }: { onOpenEngineering?: () => void } = {}) {
  const {
    workOrders,
    workCenters,
    salesOrders,
    boms,
    inventory,
    materialPrices,
    vendors,
    purchaseRequisitions,
    purchaseOrders,
    auditLogs,
    profile,
    activeCompany,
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

  const canPlan = canManage('planning_head');
  const canEditWorkCenters = canManageMaster('workCenters');
  const canEditBoms = canManageMaster('boms');
  const [historyTarget, setHistoryTarget] = useState<WorkCenter | null>(null);
  const [explosionWo, setExplosionWo] = useState<WorkOrder | null>(null);
  const [tab, setTab] = useState<'workOrders' | 'mrp' | 'workCenters'>(() =>
    canPlan ? 'workOrders' : 'workCenters',
  );
  useEffect(() => {
    if ((tab === 'workOrders' || tab === 'mrp') && !canPlan && canEditWorkCenters) {
      setTab('workCenters');
    } else if (tab === 'workCenters' && !canEditWorkCenters && canPlan) {
      setTab('workOrders');
    }
  }, [tab, canPlan, canEditWorkCenters]);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Raise / Edit PR Modal
  const makeBlankPrLine = (lineNo: number): PurchaseRequisitionLine => ({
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

  const [prModalOpen, setPrModalOpen] = useState(false);
  const [editingPr, setEditingPr] = useState<PurchaseRequisition | null>(null);
  const [prPromptSource, setPrPromptSource] = useState<MaterialDemandPromptRow | null>(null);
  const [prForm, setPrForm] = useState({
    prNumber: '',
    linkedWoId: '',
    linkedWoNumber: '',
    salesOrderNumber: '',
    requiredDate: '',
    leadTimeDays: 7,
    preferredVendorId: '',
    preferredVendorName: '',
    currency: (activeCompany?.currency || 'USD') as CompanyCurrency,
    isUrgent: false,
    notes: '',
    lines: [makeBlankPrLine(1)] as PurchaseRequisitionLine[],
  });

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
    division: activeDivisions[0] as Division,
    workCenter: '',
    quantity: 1,
    dueDate: '2027-01-25',
    priority: 'Standard' as WorkOrder['priority'],
    materialReady: false,
    assignedLead: 'Production Lead',
    remarks: '',
    leadTimeAlert: false,
    status: 'Released' as WorkOrderStatus,
  });

  // Work Center Modal
  const [wcModalOpen, setWcModalOpen] = useState(false);
  const [editingWc, setEditingWc] = useState<WorkCenter | null>(null);
  const [wcForm, setWcForm] = useState({
    code: '',
    name: '',
    division: activeDivisions[0] as Division,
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

  const demandPrompts = useMemo(
    () =>
      computeMaterialDemandPrompts({
        workOrders,
        boms,
        inventory,
        materialPrices,
        vendors,
        workCenters,
        purchaseRequisitions,
        purchaseOrders,
        defaultCurrency: activeCompany?.currency || 'USD',
      }),
    [
      workOrders,
      boms,
      inventory,
      materialPrices,
      vendors,
      workCenters,
      purchaseRequisitions,
      purchaseOrders,
      activeCompany?.currency,
    ],
  );

  const overdueDemandCount = useMemo(
    () => demandPrompts.filter((d) => d.urgency === 'Overdue' || d.urgency === 'Order Today').length,
    [demandPrompts],
  );

  const filteredDemandPrompts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return demandPrompts;
    return demandPrompts.filter(
      (d) =>
        d.itemCode.toLowerCase().includes(q) ||
        d.materialName.toLowerCase().includes(q) ||
        d.earliestWoNumber.toLowerCase().includes(q) ||
        d.preferredVendorName.toLowerCase().includes(q),
    );
  }, [demandPrompts, search]);

  const filteredPRs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...purchaseRequisitions]
      .filter((pr) => {
        if (!q) return true;
        const lines = getPrLines(pr);
        return (
          pr.prNumber.toLowerCase().includes(q) ||
          pr.itemCode.toLowerCase().includes(q) ||
          pr.materialName.toLowerCase().includes(q) ||
          pr.linkedWoNumber.toLowerCase().includes(q) ||
          pr.preferredVendorName.toLowerCase().includes(q) ||
          lines.some(
            (l) =>
              l.itemCode.toLowerCase().includes(q) ||
              l.materialName.toLowerCase().includes(q) ||
              (l.notes || '').toLowerCase().includes(q),
          )
        );
      })
      .sort((a, b) => a.suggestedOrderByDate.localeCompare(b.suggestedOrderByDate));
  }, [purchaseRequisitions, search]);

  const allPrLinesValid = useMemo(
    () =>
      prForm.lines.length > 0 &&
      prForm.lines.every((l) => Boolean(findEngineeringItemByCode(l.itemCode, boms))),
    [prForm.lines, boms],
  );

  const prEstimatedTotal = useMemo(
    () =>
      Math.round(
        prForm.lines.reduce(
          (sum, l) =>
            sum +
            Math.max(0, Number(l.suggestedOrderQty) || 0) *
              Math.max(0, Number(l.estimatedUnitPrice) || 0),
          0,
        ) * 100,
      ) / 100,
    [prForm.lines],
  );

  const updatePrLine = (
    id: string,
    patch: Partial<PurchaseRequisitionLine>,
  ) => {
    setPrForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== id) return line;
        const next = { ...line, ...patch };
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

  const addPrLine = () => {
    setPrForm((prev) => {
      if (prev.lines.length >= 50) return prev;
      return {
        ...prev,
        lines: [...prev.lines, makeBlankPrLine(prev.lines.length + 1)],
      };
    });
  };

  const removePrLine = (id: string) => {
    setPrForm((prev) => {
      if (prev.lines.length <= 1) return prev;
      return {
        ...prev,
        lines: prev.lines
          .filter((l) => l.id !== id)
          .map((l, idx) => ({ ...l, lineNo: idx + 1 })),
      };
    });
  };

  const openManualPr = () => {
    const defaultReqDate = new Date();
    defaultReqDate.setDate(defaultReqDate.getDate() + 14);
    setEditingPr(null);
    setPrPromptSource(null);
    setPrForm({
      prNumber: previewNextDocumentNumber('purchaseRequisition').number,
      linkedWoId: '',
      linkedWoNumber: '',
      salesOrderNumber: '',
      requiredDate: defaultReqDate.toISOString().slice(0, 10),
      leadTimeDays: 7,
      preferredVendorId: '',
      preferredVendorName: '',
      currency: (activeCompany?.currency || 'USD') as CompanyCurrency,
      isUrgent: false,
      notes: '',
      lines: [makeBlankPrLine(1)],
    });
    setPrModalOpen(true);
  };

  const openRaisePr = (row: MaterialDemandPromptRow) => {
    const matched = findEngineeringItemByCode(row.itemCode, boms);
    setEditingPr(null);
    setPrPromptSource(row);
    setPrForm({
      prNumber: previewNextDocumentNumber('purchaseRequisition').number,
      linkedWoId: row.earliestWoId,
      linkedWoNumber: row.earliestWoNumber,
      salesOrderNumber: row.earliestSoNumber,
      requiredDate: row.requiredDate,
      leadTimeDays: row.leadTimeDays,
      preferredVendorId: row.preferredVendorId,
      preferredVendorName: row.preferredVendorName,
      currency: row.currency,
      isUrgent: row.urgency === 'Overdue' || row.urgency === 'Order Today',
      notes: `Auto-prompted for ${row.linkedWoNumbers.join(', ')} (Required ${row.requiredDate} − ${row.leadTimeDays}d lead time).`,
      lines: [
        {
          id: generateDocId('prl'),
          lineNo: 1,
          itemCode: matched ? matched.itemCode : row.itemCode,
          materialName: matched ? matched.partName : '',
          uom: row.uom || 'PCS',
          requiredQty: row.totalRequiredQty,
          shortageQty: row.shortageQty,
          suggestedOrderQty: row.suggestedOrderQty,
          estimatedUnitPrice: row.estimatedUnitPrice,
          lineTotal: Math.round(row.suggestedOrderQty * row.estimatedUnitPrice * 100) / 100,
        },
      ],
    });
    setPrModalOpen(true);
  };

  const openEditPr = (pr: PurchaseRequisition) => {
    setEditingPr(pr);
    setPrPromptSource(null);
    setPrForm({
      prNumber: pr.prNumber,
      linkedWoId: pr.linkedWoId || '',
      linkedWoNumber: pr.linkedWoNumber || '',
      salesOrderNumber: pr.salesOrderNumber || '',
      requiredDate: pr.requiredDate,
      leadTimeDays: pr.leadTimeDays,
      preferredVendorId: pr.preferredVendorId || '',
      preferredVendorName: pr.preferredVendorName || '',
      currency: pr.currency || (activeCompany?.currency || 'USD'),
      isUrgent: Boolean(pr.isUrgent),
      notes: pr.notes || '',
      lines: getPrLines(pr).map((l, idx) => ({ ...l, lineNo: idx + 1 })),
    });
    setPrModalOpen(true);
  };

  const savePr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (prForm.lines.length === 0) {
      notify('error', 'Add at least one PR line item.');
      return;
    }
    const normalizedLines: PurchaseRequisitionLine[] = [];
    for (let i = 0; i < prForm.lines.length; i += 1) {
      const line = prForm.lines[i];
      const verifiedBom = findEngineeringItemByCode(line.itemCode, boms);
      if (!verifiedBom) {
        notify(
          'error',
          `Line ${i + 1}: Material code "${line.itemCode.trim() || '(blank)'}" does not exist in Engineering Items. Ask the Engineering Admin to create it first.`,
        );
        return;
      }
      const verifiedIsBuy = isBuyItemType(inferItemType(verifiedBom));
      const qty = Math.max(1, Math.ceil(Number(line.suggestedOrderQty) || 1));
      const unitPrice = Math.max(0, Number(line.estimatedUnitPrice) || 0);
      const finalName = verifiedIsBuy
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
      const leadDays = Math.max(0, Math.ceil(Number(prForm.leadTimeDays) || 0));
      const orderBy = subtractDaysIso(prForm.requiredDate, leadDays);
      const selectedVendor = vendors.find((v) => v.id === prForm.preferredVendorId);

      const commonPayload = {
        itemCode: firstLine.itemCode,
        materialName: summarizePrDescription(normalizedLines),
        uom: normalizedLines.length === 1 ? firstLine.uom : 'LINES',
        requiredQty: totalRequiredQty,
        suggestedOrderQty: Math.max(1, totalOrderQty),
        shortageQty: totalShortageQty,
        requiredDate: prForm.requiredDate.trim().slice(0, 32),
        suggestedOrderByDate: orderBy.slice(0, 32),
        leadTimeDays: leadDays,
        preferredVendorId: selectedVendor?.id || prForm.preferredVendorId || '',
        preferredVendorName: (
          selectedVendor?.companyName ||
          prForm.preferredVendorName ||
          'Unassigned Supplier'
        ).slice(0, 140),
        estimatedUnitPrice: firstLine.estimatedUnitPrice,
        estimatedTotal,
        currency: prForm.currency,
        isUrgent: Boolean(prForm.isUrgent),
        notes: prForm.notes.trim().slice(0, 400),
        lines: normalizedLines,
      };

      if (editingPr) {
        await updateRecord('purchaseRequisitions', editingPr.id, commonPayload);
        notify('success', `Updated ${editingPr.prNumber} (${normalizedLines.length} line${normalizedLines.length === 1 ? '' : 's'}).`);
      } else {
        const finalPrNumber = await consumeDocumentNumber('purchaseRequisition', prForm.prNumber);
        await createRecord('purchaseRequisitions', generateDocId('pr'), {
          prNumber: finalPrNumber.trim().slice(0, 40),
          linkedWoId: prForm.linkedWoId.trim().slice(0, 128),
          linkedWoNumber: prForm.linkedWoNumber.trim().slice(0, 40),
          salesOrderNumber: prForm.salesOrderNumber.trim().slice(0, 40),
          ...commonPayload,
          requestedBy: (profile?.displayName || 'Planner').slice(0, 120),
          convertedPoId: '',
          convertedPoNumber: '',
          status: 'Pending PO',
        });
        notify(
          'success',
          `Raised ${finalPrNumber} (${normalizedLines.length} line${normalizedLines.length === 1 ? '' : 's'}). Purchasing has been prompted to convert it to a PO.`,
        );
      }
      setPrModalOpen(false);
      setEditingPr(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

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
      division: fromSo?.division || activeDivisions[0],
      workCenter: defaultWc,
      quantity: fromSo?.quantity || 1,
      dueDate: fromSo?.deliveryDate || '2027-01-25',
      priority: fromSo?.leadTimeAlert ? 'Urgent' : 'Standard',
      materialReady: false,
      assignedLead: 'Raymond Goh',
      remarks: combineWorkOrderRemarks(fromSo?.leadTimeAlertRemark, fromSo?.notes),
      leadTimeAlert: Boolean(fromSo?.leadTimeAlert),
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
      remarks: (parentWo.remarks || '').slice(0, 500),
      leadTimeAlert: Boolean(parentWo.leadTimeAlert),
      status: 'Released',
    });
    setWoModalOpen(true);
  };

  const openEditWo = (w: WorkOrder) => {
    const linkedSo = salesOrders.find((s) => s.id === w.salesOrderId);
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
      remarks: w.remarks ?? combineWorkOrderRemarks(linkedSo?.leadTimeAlertRemark, linkedSo?.notes),
      leadTimeAlert: w.leadTimeAlert ?? Boolean(linkedSo?.leadTimeAlert),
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
          remarks: woForm.remarks.trim().slice(0, 500),
          leadTimeAlert: Boolean(woForm.leadTimeAlert),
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
          remarks: woForm.remarks.trim().slice(0, 500),
          leadTimeAlert: Boolean(woForm.leadTimeAlert),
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
      division: activeDivisions[0],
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
        {(tab === 'workOrders' || tab === 'mrp' ? canPlan : canEditWorkCenters) && (
          <button
            type="button"
            onClick={() => {
              if (tab === 'workOrders') openNewWo();
              else if (tab === 'mrp') openManualPr();
              else openNewWc();
            }}
            className={btnPrimary}
          >
            <Plus className="w-3.5 h-3.5" />
            {tab === 'workOrders'
              ? 'Schedule Work Order'
              : tab === 'mrp'
                ? 'Raise PR'
                : 'Add Work Center'}
          </button>
        )}
      </div>

      {/* Material Demand PR Prompt Banner on Work Orders tab */}
      {demandPrompts.length > 0 && tab === 'workOrders' && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border ${
            overdueDemandCount > 0
              ? 'bg-red-50 border-red-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                overdueDemandCount > 0 ? 'text-red-600' : 'text-amber-600'
              }`}
            />
            <div className="text-xs">
              <p
                className={`font-semibold ${
                  overdueDemandCount > 0 ? 'text-red-900' : 'text-amber-900'
                }`}
              >
                {demandPrompts.length} raw material{' '}
                {demandPrompts.length === 1 ? 'item needs' : 'items need'} a Purchase Requisition (PR)
                {overdueDemandCount > 0 ? ` — ${overdueDemandCount} overdue or due today` : ''}
              </p>
              <p
                className={`mt-0.5 ${
                  overdueDemandCount > 0 ? 'text-red-800/80' : 'text-amber-800/80'
                }`}
              >
                Order-by dates are calculated backward from Work Order due dates minus supplier lead time (net of free stock, open PRs, and open POs).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('mrp')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Review Material Demand
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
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
                className={`flex flex-col gap-2 px-3.5 py-2.5 border rounded-lg ${
                  so.leadTimeAlert
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-slate-900">
                      {so.orderNumber} · {so.quantity} pcs · Due {so.deliveryDate}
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
                {so.leadTimeAlert && so.leadTimeAlertRemark && (
                  <p className="flex items-start gap-1.5 text-[11px] text-amber-900 leading-snug">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{so.leadTimeAlertRemark}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            ...(canPlan
              ? [
                  { key: 'workOrders', label: 'Work Orders', count: workOrders.length },
                  {
                    key: 'mrp',
                    label: 'Material Demand & PRs',
                    count:
                      demandPrompts.length > 0
                        ? demandPrompts.length
                        : purchaseRequisitions.length,
                  },
                ]
              : []),
            ...(canEditWorkCenters
              ? [{ key: 'workCenters', label: 'Work Centers Master', count: workCenters.length }]
              : []),
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'workOrders' | 'mrp' | 'workCenters')}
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
                        {(() => {
                          const linkedSo = salesOrders.find((s) => s.id === w.salesOrderId);
                          const displayRemark = w.remarks || linkedSo?.leadTimeAlertRemark || '';
                          const isAlert = Boolean(w.leadTimeAlert || linkedSo?.leadTimeAlert);
                          if (!displayRemark) return null;
                          return (
                            <div
                              className={`mt-1 flex items-start gap-1 text-[10px] leading-snug max-w-[300px] ${
                                isAlert ? 'text-amber-800 font-medium' : 'text-slate-500'
                              }`}
                              title={displayRemark}
                            >
                              {isAlert && <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />}
                              <span className="line-clamp-2">{displayRemark}</span>
                            </div>
                          );
                        })()}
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
      ) : tab === 'mrp' ? (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Backward-Scheduled Material Demand Prompts ({filteredDemandPrompts.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Order-By Date = Earliest Work Order Due Date − Purchase Lead Time. Excludes free warehouse stock, pending PRs, and open POs.
                </p>
              </div>
            </div>
            {filteredDemandPrompts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                All active Work Orders are covered by available stock, pending PRs, or open POs. No new PR required right now.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Material</th>
                      <th className="py-2.5 px-3">Needed For</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Required Date</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Lead Time</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Order By Date</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Req / Free / Open</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Raise Qty</th>
                      <th className="py-2.5 px-3">Urgency</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredDemandPrompts.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{row.materialName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {row.itemCode} · {row.preferredVendorName}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[11px] font-mono text-slate-700">
                          <div>{row.earliestWoNumber}</div>
                          {row.linkedWoNumbers.length > 1 && (
                            <div className="text-slate-400">
                              +{row.linkedWoNumbers.length - 1} more WO
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {row.requiredDate}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                          {row.leadTimeDays}d
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={
                              row.urgency === 'Overdue'
                                ? 'text-red-700 font-semibold'
                                : row.urgency === 'Order Today'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-900'
                            }
                          >
                            {row.suggestedOrderByDate}
                          </span>
                          <div className="text-[10px] text-slate-400">
                            {row.daysUntilOrderBy < 0
                              ? `${Math.abs(row.daysUntilOrderBy)}d overdue`
                              : row.daysUntilOrderBy === 0
                                ? 'Today'
                                : `In ${row.daysUntilOrderBy}d`}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-[11px] text-slate-600 whitespace-nowrap">
                          {row.totalRequiredQty} / {row.freeStockBeforeOrder} / {row.openPrQty + row.openPoQty}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                          {row.suggestedOrderQty} {row.uom}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-medium ${
                              row.urgency === 'Overdue'
                                ? 'text-red-700'
                                : row.urgency === 'Order Today'
                                  ? 'text-amber-700'
                                  : row.urgency === 'Due Soon'
                                    ? 'text-blue-700'
                                    : 'text-slate-600'
                            }`}
                          >
                            {row.urgency}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {canPlan ? (
                            <button
                              type="button"
                              onClick={() => openRaisePr(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF] cursor-pointer"
                            >
                              <ClipboardList className="w-3.5 h-3.5" />
                              Raise PR
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">View only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Purchase Requisitions Tracker ({filteredPRs.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Raised PRs automatically prompt Purchasing to convert them into Purchase Orders.
              </p>
            </div>
            {filteredPRs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No Purchase Requisitions raised yet. Click <strong className="text-slate-700">Raise PR</strong> on any material demand prompt above.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">PR No</th>
                      <th className="py-2.5 px-3">Material & Linked WO</th>
                      <th className="py-2.5 px-3">Suggested Vendor</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-3 text-right">Est. Total</th>
                      <th className="py-2.5 px-3">Order By</th>
                      <th className="py-2.5 px-3">Status / PO</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredPRs.map((pr) => {
                      const lines = getPrLines(pr);
                      return (
                      <tr key={pr.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap align-top">
                          {pr.prNumber}
                          {lines.length > 1 && (
                            <span className="block text-[10px] font-sans font-medium text-blue-700 mt-0.5">
                              {lines.length} lines
                            </span>
                          )}
                          {pr.isUrgent && (
                            <span className="block text-[10px] font-sans font-semibold text-red-700">
                              Urgent
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top">
                          <div className="space-y-0.5">
                            {lines.slice(0, 3).map((l) => (
                              <div key={l.id} className="leading-snug">
                                <div>
                                  <span className="font-medium text-slate-900">{l.materialName}</span>
                                  <span className="text-[11px] text-slate-500 font-mono ml-1.5">
                                    ({l.itemCode} · {l.suggestedOrderQty} {l.uom})
                                  </span>
                                </div>
                                {l.notes && (
                                  <div className="text-[11px] text-blue-700">
                                    Spec: {l.notes}
                                  </div>
                                )}
                              </div>
                            ))}
                            {lines.length > 3 && (
                              <div className="text-[11px] text-slate-500">
                                +{lines.length - 3} more line{lines.length - 3 === 1 ? '' : 's'}
                              </div>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                            WO: {pr.linkedWoNumber || 'General'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700 align-top">{pr.preferredVendorName}</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap align-top">
                          {lines.length === 1
                            ? `${lines[0].suggestedOrderQty} ${lines[0].uom}`
                            : `${lines.reduce((s, l) => s + l.suggestedOrderQty, 0)} total`}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap align-top">
                          {formatCurrency(pr.estimatedTotal, pr.currency)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap align-top">
                          {pr.suggestedOrderByDate}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap align-top">
                          <StatusText status={pr.status} />
                          {pr.convertedPoNumber && (
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {pr.convertedPoNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                          {canPlan && pr.status === 'Pending PO' && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditPr(pr)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit PR lines"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void updateRecord('purchaseRequisitions', pr.id, {
                                    status: 'Cancelled',
                                  })
                                    .then(() => notify('success', `Cancelled ${pr.prNumber}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="px-2 py-1 text-[11px] text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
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
                {editingWo && !activeDivisions.includes(woForm.division) && (
                  <option value={woForm.division}>{woForm.division} (Inactive)</option>
                )}
                {activeDivisions.map((d) => (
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
          <Field label={woForm.leadTimeAlert ? 'Remarks / Lead Time Alert (Shared with All Departments)' : 'Remarks (Shared with Production, Purchasing & Logistics)'}>
            <textarea
              rows={2}
              maxLength={500}
              value={woForm.remarks}
              onChange={(e) => setWoForm({ ...woForm, remarks: e.target.value })}
              placeholder="Carry over Sales Order notes or lead time warnings..."
              className={`${inputCls} ${woForm.leadTimeAlert ? 'border-amber-300 bg-amber-50/40' : ''}`}
            />
          </Field>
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
                {editingWc && !activeDivisions.includes(wcForm.division) && (
                  <option value={wcForm.division}>{wcForm.division} (Inactive)</option>
                )}
                {activeDivisions.map((d) => (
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
      {/* Raise / Edit Purchase Requisition Modal */}
      <Modal
        open={prModalOpen}
        maxWidth="max-w-4xl"
        title={editingPr ? `Edit ${editingPr.prNumber}` : 'Raise Purchase Requisition (PR)'}
        subtitle={
          prPromptSource
            ? `Backward-scheduled from ${prPromptSource.earliestWoNumber} (${prPromptSource.leadTimeSource})`
            : 'Add one or more line items to submit to Purchasing for PO conversion.'
        }
        onClose={() => {
          setPrModalOpen(false);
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
                value={prForm.prNumber}
                onChange={(e) => setPrForm({ ...prForm, prNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Linked Work Order">
              <input
                type="text"
                disabled
                value={prForm.linkedWoNumber || 'General'}
                className={`${inputCls} font-mono bg-slate-50 text-slate-600`}
              />
            </Field>
            <Field label="Currency">
              <select
                value={prForm.currency}
                onChange={(e) =>
                  setPrForm({ ...prForm, currency: e.target.value as CompanyCurrency })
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
                value={prForm.preferredVendorId}
                onChange={(e) => {
                  const v = vendors.find((item) => item.id === e.target.value);
                  setPrForm({
                    ...prForm,
                    preferredVendorId: e.target.value,
                    preferredVendorName: v?.companyName || '',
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Required Date" required>
              <input
                type="date"
                required
                value={prForm.requiredDate}
                onChange={(e) => setPrForm({ ...prForm, requiredDate: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Lead Time (Days)" required>
              <input
                type="number"
                min={0}
                required
                value={prForm.leadTimeDays}
                onChange={(e) =>
                  setPrForm({ ...prForm, leadTimeDays: Math.max(0, Number(e.target.value) || 0) })
                }
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Order By Date (Backward)">
              <input
                type="text"
                disabled
                value={subtractDaysIso(prForm.requiredDate, prForm.leadTimeDays)}
                className={`${inputCls} font-mono bg-amber-50 border-amber-200 text-amber-900 font-semibold`}
              />
            </Field>
          </div>

          {/* Multi-Line PR Items */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  PR Line Items ({prForm.lines.length})
                </p>
                <p className="text-[11px] text-slate-500">
                  Buy Item descriptions can be edited per line (e.g. color, size, or model).
                </p>
              </div>
              <button
                type="button"
                onClick={addPrLine}
                disabled={prForm.lines.length >= 50}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-blue-200 rounded-md hover:bg-blue-50 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add PR Line
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {prForm.lines.map((line, idx) => {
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
                            {formatCurrency(lineAmount, prForm.currency)}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => removePrLine(line.id)}
                          disabled={prForm.lines.length <= 1}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          title="Remove line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <MaterialCodeLookupField
                      datalistId={`pr-engineering-items-${line.id}`}
                      label="Material Code (Engineering Item)"
                      value={line.itemCode}
                      boms={boms}
                      canCreateEngineeringItem={canEditBoms}
                      onOpenEngineering={() => {
                        setPrModalOpen(false);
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
                          updatePrLine(line.id, {
                            itemCode: nextCode,
                            materialName: found.partName,
                            estimatedUnitPrice:
                              line.estimatedUnitPrice === 0
                                ? bestQuote?.unitPrice || found.unitCost || 0
                                : line.estimatedUnitPrice,
                          });
                          if (!prPromptSource && !prForm.preferredVendorId && bestQuote?.vendorId) {
                            setPrForm((prev) => ({
                              ...prev,
                              preferredVendorId: bestQuote.vendorId,
                              preferredVendorName: bestQuote.vendorName || '',
                              leadTimeDays: bestQuote.leadTimeDays || prev.leadTimeDays,
                            }));
                          }
                        } else {
                          updatePrLine(line.id, {
                            itemCode: nextCode,
                            materialName: '',
                          });
                        }
                      }}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-6">
                        <Field
                          label={
                            isLineBuy
                              ? 'Description (Editable)'
                              : 'Description (Auto-filled)'
                          }
                          required
                        >
                          <input
                            type="text"
                            required
                            readOnly={!isLineBuy}
                            maxLength={160}
                            value={line.materialName}
                            onChange={(e) => {
                              if (isLineBuy) {
                                updatePrLine(line.id, { materialName: e.target.value });
                              }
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
                            onChange={(e) => updatePrLine(line.id, { uom: e.target.value })}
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
                              updatePrLine(line.id, { suggestedOrderQty: Number(e.target.value) })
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
                              updatePrLine(line.id, { estimatedUnitPrice: Number(e.target.value) })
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
                        onChange={(e) => updatePrLine(line.id, { notes: e.target.value })}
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
              value={prForm.notes}
              onChange={(e) => setPrForm({ ...prForm, notes: e.target.value })}
              className={inputCls}
            />
          </Field>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={prForm.isUrgent}
              onChange={(e) => setPrForm({ ...prForm, isUrgent: e.target.checked })}
              className="rounded border-slate-300 text-red-600 focus:ring-red-500"
            />
            Flag as Urgent for Purchasing
          </label>
          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <span className="text-xs text-slate-500 font-mono">
              Est. Total ({prForm.lines.length} line{prForm.lines.length === 1 ? '' : 's'}):{' '}
              <strong className="text-slate-900">
                {formatCurrency(prEstimatedTotal, prForm.currency)}
              </strong>
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPrModalOpen(false);
                  setEditingPr(null);
                }}
                className={btnSecondary}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !allPrLinesValid}
                className={btnPrimary}
              >
                {saving
                  ? 'Saving...'
                  : editingPr
                    ? 'Save PR Changes'
                    : 'Submit PR to Purchasing'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
