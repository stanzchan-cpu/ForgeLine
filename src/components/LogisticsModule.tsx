import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Truck, PackageCheck, History, Download, AlertTriangle, Upload } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import {
  getPoLines,
  type Division,
  type InventoryItem,
  type PurchaseOrder,
  type SalesOrder,
  type Shipment,
  type ShipmentStatus,
} from '../types/erp';
import { diffDaysIso, getTodayIsoDate } from '../utils/leadTimeCheck';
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

export function LogisticsModule() {
  const {
    shipments,
    inventory,
    salesOrders,
    purchaseOrders,
    auditLogs,
    activeDivisions,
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

  const canOperate = canManage('logistics_head');
  const canEditInventory = canManageMaster('inventory');
  const [historyTarget, setHistoryTarget] = useState<InventoryItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [tab, setTab] = useState<'shipments' | 'receiving' | 'inventory'>(() =>
    canOperate ? 'shipments' : 'inventory',
  );
  useEffect(() => {
    if ((tab === 'shipments' || tab === 'receiving') && !canOperate && canEditInventory) {
      setTab('inventory');
    } else if (tab === 'inventory' && !canEditInventory && canOperate) {
      setTab('shipments');
    }
  }, [tab, canOperate, canEditInventory]);
  const [saving, setSaving] = useState(false);

  // Shipment Modal
  const [shipModalOpen, setShipModalOpen] = useState(false);
  const [editingShip, setEditingShip] = useState<Shipment | null>(null);
  const [shipForm, setShipForm] = useState({
    doNumber: '',
    salesOrderId: '',
    carrier: 'DHL Freight Express',
    trackingRef: '',
    shipDate: '2027-01-10',
    status: 'Pending Pick' as ShipmentStatus,
  });

  // Inventory Modal
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [editingInv, setEditingInv] = useState<InventoryItem | null>(null);
  const [invForm, setInvForm] = useState({
    sku: '',
    itemName: '',
    category: 'Raw Material' as InventoryItem['category'],
    warehouseBin: 'A-01-01',
    division: activeDivisions[0] as Division,
    onHandQty: 0,
    reservedQty: 0,
    reorderPoint: 10,
    unitCost: 0,
    uom: 'pcs',
  });

  // Inbound GRN Modal (supports early, partial, and multi-line receiving)
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [grnDate, setGrnDate] = useState(() => getTodayIsoDate());
  const [grnRef, setGrnRef] = useState('');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnReceiveMap, setGrnReceiveMap] = useState<Record<string, number>>({});

  const readyToShipSOs = useMemo(
    () => salesOrders.filter((s) => s.status === 'Ready to Ship'),
    [salesOrders],
  );

  const openPOsForGrn = useMemo(
    () =>
      purchaseOrders.filter(
        (p) =>
          p.status === 'Approved' ||
          p.status === 'Issued' ||
          p.status === 'Partially Received',
      ),
    [purchaseOrders],
  );

  const completedPOsForGrn = useMemo(
    () =>
      purchaseOrders
        .filter((p) => p.status === 'Received' || p.status === 'Closed')
        .sort((a, b) => (b.receivedDate || b.expectedDate).localeCompare(a.receivedDate || a.expectedDate)),
    [purchaseOrders],
  );

  const computeStockStatus = (onHand: number, reorder: number): InventoryItem['status'] => {
    if (onHand <= 0) return 'Out of Stock';
    if (onHand <= reorder) return 'Low Stock';
    return 'In Stock';
  };

  const openNewShip = (fromSo?: SalesOrder) => {
    setEditingShip(null);
    setShipForm({
      doNumber: previewNextDocumentNumber('shipment').number,
      salesOrderId: fromSo?.id || salesOrders[0]?.id || '',
      carrier: 'DHL Freight Express',
      trackingRef: '',
      shipDate: '2027-01-12',
      status: 'Pending Pick',
    });
    setShipModalOpen(true);
  };

  const openEditShip = (s: Shipment) => {
    setEditingShip(s);
    setShipForm({
      doNumber: s.doNumber,
      salesOrderId: s.salesOrderId,
      carrier: s.carrier,
      trackingRef: s.trackingRef,
      shipDate: s.shipDate,
      status: s.status,
    });
    setShipModalOpen(true);
  };

  const saveShip = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingShip) {
        await updateRecord('shipments', editingShip.id, {
          carrier: shipForm.carrier.trim().slice(0, 80),
          trackingRef: shipForm.trackingRef.trim().slice(0, 80),
          shipDate: shipForm.shipDate.trim().slice(0, 32),
          status: shipForm.status,
        });
        if (shipForm.status === 'Dispatched' || shipForm.status === 'Delivered') {
          await updateRecord('salesOrders', editingShip.salesOrderId, { status: 'Shipped' });
        }
        notify('success', `Updated ${editingShip.doNumber}.`);
      } else {
        const so = salesOrders.find((s) => s.id === shipForm.salesOrderId);
        if (!so) {
          notify('error', 'Select a valid Sales Order.');
          setSaving(false);
          return;
        }
        const finalDoNumber = await consumeDocumentNumber('shipment', shipForm.doNumber);
        await createRecord('shipments', generateDocId('do'), {
          doNumber: finalDoNumber.trim().slice(0, 40),
          salesOrderId: so.id,
          salesOrderNumber: so.orderNumber,
          customerName: so.customerName,
          itemCode: so.itemCode,
          partName: so.partName,
          division: so.division,
          quantity: so.quantity,
          carrier: shipForm.carrier.trim().slice(0, 80),
          trackingRef: shipForm.trackingRef.trim().slice(0, 80),
          shipDate: shipForm.shipDate.trim().slice(0, 32),
          status: shipForm.status,
        });
        if (shipForm.status === 'Dispatched' || shipForm.status === 'Delivered') {
          await updateRecord('salesOrders', so.id, { status: 'Shipped' });
        }
        notify('success', `Created delivery order ${finalDoNumber}.`);
      }
      setShipModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    const lines = getPoLines(po);
    const initialMap: Record<string, number> = {};
    for (const line of lines) {
      const already = Math.max(0, Number(line.receivedQty) || 0);
      initialMap[line.id] = Math.max(0, Math.round((line.quantity - already) * 100) / 100);
    }
    setGrnPo(po);
    setGrnDate(getTodayIsoDate());
    setGrnRef(po.grnRef || '');
    setGrnNotes(po.grnNotes || '');
    setGrnReceiveMap(initialMap);
  };

  const confirmReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo) return;
    const lines = getPoLines(grnPo);
    const totalReceivingNow = lines.reduce(
      (sum, l) => sum + Math.max(0, Number(grnReceiveMap[l.id]) || 0),
      0,
    );
    if (totalReceivingNow <= 0) {
      notify('error', 'Enter a received quantity greater than 0 on at least one line.');
      return;
    }

    const updatedLines = lines.map((line, idx) => {
      const already = Math.max(0, Number(line.receivedQty) || 0);
      const now = Math.max(0, Number(grnReceiveMap[line.id]) || 0);
      const totalReceived = Math.min(line.quantity, Math.round((already + now) * 100) / 100);
      return {
        ...line,
        lineNo: idx + 1,
        receivedQty: totalReceived,
      };
    });

    const allComplete = updatedLines.every((l) => (l.receivedQty || 0) >= l.quantity);
    const nextStatus = allComplete ? 'Received' : 'Partially Received';
    const actualDate = (grnDate || getTodayIsoDate()).trim().slice(0, 32);
    const isEarly = Boolean(grnPo.expectedDate && actualDate < grnPo.expectedDate);

    setSaving(true);
    try {
      await updateRecord('purchaseOrders', grnPo.id, {
        status: nextStatus,
        lines: updatedLines,
        receivedDate: actualDate,
        grnRef: grnRef.trim().slice(0, 60),
        grnNotes: grnNotes.trim().slice(0, 300),
        earlyDelivery: isEarly,
      });
      const earlyMsg = isEarly
        ? ` (early delivery — ETA was ${grnPo.expectedDate})`
        : '';
      notify(
        'success',
        `${grnPo.poNumber} marked as ${nextStatus}${earlyMsg}.`,
      );
      setGrnPo(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const openNewInv = () => {
    setEditingInv(null);
    setInvForm({
      sku: previewNextDocumentNumber('inventory').number,
      itemName: '',
      category: 'Raw Material',
      warehouseBin: 'A-01-01',
      division: activeDivisions[0],
      onHandQty: 0,
      reservedQty: 0,
      reorderPoint: 10,
      unitCost: 0,
      uom: 'pcs',
    });
    setInvModalOpen(true);
  };

  const openEditInv = (item: InventoryItem) => {
    setEditingInv(item);
    setInvForm({
      sku: item.sku,
      itemName: item.itemName,
      category: item.category,
      warehouseBin: item.warehouseBin,
      division: item.division,
      onHandQty: item.onHandQty,
      reservedQty: item.reservedQty,
      reorderPoint: item.reorderPoint,
      unitCost: item.unitCost,
      uom: item.uom,
    });
    setInvModalOpen(true);
  };

  const saveInv = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const onHand = Math.max(0, Number(invForm.onHandQty) || 0);
      const reorder = Math.max(0, Number(invForm.reorderPoint) || 0);
      const payload = {
        sku: invForm.sku.trim().slice(0, 40),
        itemName: invForm.itemName.trim().slice(0, 140),
        category: invForm.category,
        warehouseBin: invForm.warehouseBin.trim().slice(0, 40),
        division: invForm.division,
        onHandQty: onHand,
        reservedQty: Math.max(0, Number(invForm.reservedQty) || 0),
        reorderPoint: reorder,
        unitCost: Math.max(0, Number(invForm.unitCost) || 0),
        uom: invForm.uom.trim().slice(0, 16),
        status: computeStockStatus(onHand, reorder),
      };
      if (editingInv) {
        await updateRecord('inventory', editingInv.id, payload);
        notify('success', `Updated stock ${payload.sku}.`);
      } else {
        const finalSku = await consumeDocumentNumber('inventory', invForm.sku);
        await createRecord('inventory', generateDocId('inv'), {
          ...payload,
          sku: finalSku.trim().slice(0, 40),
        });
        notify('success', `Added stock item ${finalSku}.`);
      }
      setInvModalOpen(false);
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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Logistics & Warehouse
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Delivery orders, inbound goods receipt, warehouse bins, and inventory stock master data.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {canExportCsv &&
            ((tab === 'shipments' && shipments.length > 0) ||
              (tab === 'receiving' && openPOsForGrn.length > 0) ||
              (tab === 'inventory' && inventory.length > 0)) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'shipments') {
                  downloadCsv(
                    'forgeline-shipments',
                    ['DO No', 'Sales Order', 'Customer', 'Item Code', 'Part Name', 'Division', 'Qty', 'Carrier', 'Tracking Ref', 'Ship Date', 'Status'],
                    shipments.map((s) => [
                      s.doNumber,
                      s.salesOrderNumber,
                      s.customerName,
                      s.itemCode,
                      s.partName,
                      s.division,
                      s.quantity,
                      s.carrier,
                      s.trackingRef,
                      s.shipDate,
                      s.status,
                    ]),
                  );
                } else if (tab === 'receiving') {
                  downloadCsv(
                    'forgeline-inbound-grn',
                    ['PO No', 'Vendor', 'Material', 'Ordered Qty', 'Received Qty', 'ETA', 'Received Date', 'Early', 'DO Ref', 'Status'],
                    [...openPOsForGrn, ...completedPOsForGrn].map((po) => {
                      const lines = getPoLines(po);
                      const ordered = lines.reduce((s, l) => s + l.quantity, 0);
                      const received = lines.reduce((s, l) => s + (l.receivedQty || (po.status === 'Received' || po.status === 'Closed' ? l.quantity : 0)), 0);
                      return [
                        po.poNumber,
                        po.vendorName,
                        po.materialDesc,
                        ordered,
                        received,
                        po.expectedDate,
                        po.receivedDate || '',
                        po.earlyDelivery ? 'Yes' : 'No',
                        po.grnRef || '',
                        po.status,
                      ];
                    }),
                  );
                } else {
                  downloadCsv(
                    'forgeline-inventory',
                    ['SKU', 'Item Name', 'Category', 'Bin', 'Division', 'On Hand', 'Reserved', 'Reorder Point', 'Unit Cost', 'UOM', 'Status'],
                    inventory.map((i) => [
                      i.sku,
                      i.itemName,
                      i.category,
                      i.warehouseBin,
                      i.division,
                      i.onHandQty,
                      i.reservedQty,
                      i.reorderPoint,
                      i.unitCost,
                      i.uom,
                      i.status,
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
          {tab === 'inventory' && canEditInventory && (
            <button type="button" onClick={() => setImportOpen(true)} className={btnSecondary}>
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
          )}
          {((tab === 'shipments' && canOperate) || (tab === 'inventory' && canEditInventory)) && (
            <button
              type="button"
              onClick={() => (tab === 'shipments' ? openNewShip() : openNewInv())}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              {tab === 'shipments' ? 'Create Delivery Order' : 'Add Stock SKU'}
            </button>
          )}
        </div>
      </div>

      {canOperate && readyToShipSOs.length > 0 && tab === 'shipments' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-slate-900 mb-3">
            Orders Ready to Ship ({readyToShipSOs.length})
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {readyToShipSOs.map((so) => (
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
                      {so.orderNumber} · {so.quantity} pcs
                    </p>
                    <p className="text-xs text-slate-600 truncate">{so.customerName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewShip(so)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Ship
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

      <ModuleTabs
        tabs={[
          ...(canOperate
            ? [
                { key: 'shipments', label: 'Delivery Orders', count: shipments.length },
                { key: 'receiving', label: 'Inbound GRN', count: openPOsForGrn.length },
              ]
            : []),
          ...(canEditInventory
            ? [{ key: 'inventory', label: 'Inventory & Bins Master', count: inventory.length }]
            : []),
        ]}
        active={tab}
        onChange={(k) => setTab(k as 'shipments' | 'receiving' | 'inventory')}
      />

      {tab === 'shipments' ? (
        shipments.length === 0 ? (
          <EmptyState
            title="No shipments created"
            description="Create delivery orders for completed Sales Orders and track outbound carrier dispatches."
            actionLabel={canOperate ? 'Create Delivery Order' : undefined}
            onAction={canOperate ? () => openNewShip() : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">DO No</th>
                    <th className="py-2.5 px-4">Order</th>
                    <th className="py-2.5 px-4">Customer & Part</th>
                    <th className="py-2.5 px-4 text-right">Qty</th>
                    <th className="py-2.5 px-4">Carrier & Tracking</th>
                    <th className="py-2.5 px-4">Ship Date</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canOperate && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {shipments.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900">{s.doNumber}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{s.salesOrderNumber}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{s.customerName}</div>
                        <div className="text-slate-500">{s.partName}</div>
                        {(() => {
                          const linkedSo = salesOrders.find((so) => so.id === s.salesOrderId);
                          if (!linkedSo?.leadTimeAlert || !linkedSo.leadTimeAlertRemark) return null;
                          return (
                            <div
                              className="mt-0.5 flex items-start gap-1 text-[10px] text-amber-800 font-medium leading-snug max-w-[260px]"
                              title={linkedSo.leadTimeAlertRemark}
                            >
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-1">{linkedSo.leadTimeAlertRemark}</span>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">{s.quantity}</td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{s.carrier}</div>
                        <div className="font-mono text-[11px] text-slate-500">{s.trackingRef || '—'}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{s.shipDate}</td>
                      <td className="py-3 px-4"><StatusText status={s.status} /></td>
                      {canOperate && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {s.status !== 'Delivered' && (
                              <button
                                type="button"
                                onClick={() => openEditShip(s)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {s.status === 'Pending Pick' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('shipments', s.id)
                                    .then(() => notify('success', `Deleted ${s.doNumber}.`))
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
      ) : tab === 'receiving' ? (
        <div className="space-y-5">
          {openPOsForGrn.length === 0 ? (
            <EmptyState
              title="All open purchase orders received"
              description="Approved, Issued, or Partially Received Purchase Orders appear here so you can receive goods on time or early."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">
                  Open Purchase Orders Ready to Receive ({openPOsForGrn.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Includes Approved, Issued, and Partially Received POs — if a supplier delivers early (even before the ETA date), click <strong className="text-slate-700">Receive Goods</strong> to record it.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">PO No</th>
                      <th className="py-2.5 px-4">Vendor</th>
                      <th className="py-2.5 px-4">Lines & Spec</th>
                      <th className="py-2.5 px-3 text-right">Received / Ordered</th>
                      <th className="py-2.5 px-3">ETA</th>
                      <th className="py-2.5 px-3">Status</th>
                      {canOperate && <th className="py-2.5 px-4 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {openPOsForGrn.map((po) => {
                      const lines = getPoLines(po);
                      const orderedTotal = lines.reduce((s, l) => s + l.quantity, 0);
                      const receivedTotal = lines.reduce((s, l) => s + (l.receivedQty || 0), 0);
                      const todayIso = getTodayIsoDate();
                      const daysBeforeEta = po.expectedDate ? diffDaysIso(todayIso, po.expectedDate) : 0;
                      return (
                        <tr key={po.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap align-top">
                            {po.poNumber}
                            {lines.length > 1 && (
                              <span className="block text-[10px] font-sans font-medium text-blue-700 mt-0.5">
                                {lines.length} lines
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-800 align-top whitespace-nowrap">{po.vendorName}</td>
                          <td className="py-3 px-4 text-slate-700 align-top max-w-[300px]">
                            <div className="space-y-0.5">
                              {lines.slice(0, 3).map((l) => (
                                <div key={l.id} className="leading-snug">
                                  <div className="truncate">
                                    <span className="font-medium text-slate-900">{l.materialDesc}</span>
                                    <span className="text-[11px] font-mono text-slate-500 ml-1">
                                      ({l.receivedQty || 0}/{l.quantity})
                                    </span>
                                  </div>
                                  {l.notes && (
                                    <div className="text-[11px] text-blue-700 truncate" title={l.notes}>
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
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 align-top whitespace-nowrap">
                            {receivedTotal} / {orderedTotal}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-slate-600 align-top whitespace-nowrap">
                            <div>{po.expectedDate}</div>
                            {daysBeforeEta > 0 && (
                              <div className="text-[10px] font-sans text-blue-700">
                                {daysBeforeEta}d until ETA
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <StatusText status={po.status} />
                            {po.status === 'Approved' && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                Ready for early receipt
                              </div>
                            )}
                          </td>
                          {canOperate && (
                            <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openReceiveModal(po)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                              >
                                <PackageCheck className="w-3.5 h-3.5" />
                                Receive Goods
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {completedPOsForGrn.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">
                  Received Purchase Orders ({completedPOsForGrn.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">PO No</th>
                      <th className="py-2.5 px-4">Vendor</th>
                      <th className="py-2.5 px-4">Material</th>
                      <th className="py-2.5 px-3">DO / Ref</th>
                      <th className="py-2.5 px-3">Received Date</th>
                      <th className="py-2.5 px-3">ETA</th>
                      <th className="py-2.5 px-4">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {completedPOsForGrn.slice(0, 15).map((po) => (
                      <tr key={po.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {po.poNumber}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{po.vendorName}</td>
                        <td className="py-2.5 px-4 text-slate-700 truncate max-w-[240px]">{po.materialDesc}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {po.grnRef || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {po.receivedDate || '—'}
                          {po.earlyDelivery && (
                            <span className="ml-1.5 text-[10px] font-sans font-semibold text-blue-700">
                              Early
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {po.expectedDate}
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-slate-600 truncate max-w-[220px]" title={po.grnNotes || ''}>
                          {po.grnNotes || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : inventory.length === 0 ? (
        <EmptyState
          title="No warehouse stock registered"
          description="Only authorized editors granted Inventory & Bins access by Admin can create or edit SKUs, bins, and valuations."
          actionLabel={canEditInventory ? 'Add First Stock SKU' : undefined}
          onAction={canEditInventory ? openNewInv : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">SKU</th>
                  <th className="py-2.5 px-4">Item & Category</th>
                  <th className="py-2.5 px-4">Bin</th>
                  <th className="py-2.5 px-4">Division</th>
                  <th className="py-2.5 px-4 text-right">On Hand</th>
                  <th className="py-2.5 px-4 text-right">Reserved</th>
                  <th className="py-2.5 px-4 text-right">Reorder</th>
                  <th className="py-2.5 px-4 text-right">Unit Cost</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {inventory.map((i) => (
                  <tr key={i.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">{i.sku}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{i.itemName}</div>
                      <div className="text-slate-500">{i.category}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">{i.warehouseBin}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{i.division}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 font-medium">
                      {i.onHandQty} {i.uom}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                      {i.reservedQty}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600">
                      {i.reorderPoint}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">
                      {formatCurrency(i.unitCost)}
                    </td>
                    <td className="py-3 px-4"><StatusText status={i.status} /></td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(i)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                          title="View audit history"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {canEditInventory && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditInv(i)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              title="Edit stock SKU"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void deleteRecord('inventory', i.id)
                                  .then(() => notify('success', `Deleted ${i.sku}.`))
                                  .catch((e) => notify('error', formatUserFriendlyError(e)))
                              }
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Delete stock SKU"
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

      {/* Shipment Modal */}
      <Modal
        open={shipModalOpen}
        title={editingShip ? `Edit ${editingShip.doNumber}` : 'Create Delivery Order'}
        subtitle="Dispatching or delivering updates the linked Sales Order to Shipped."
        onClose={() => setShipModalOpen(false)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void saveShip(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="DO Number" required>
              <input
                type="text"
                required
                disabled={Boolean(editingShip)}
                value={shipForm.doNumber}
                onChange={(e) => setShipForm({ ...shipForm, doNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Ship Date" required>
              <input
                type="date"
                required
                value={shipForm.shipDate}
                onChange={(e) => setShipForm({ ...shipForm, shipDate: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          {!editingShip && (
            <Field label="Sales Order" required>
              <select
                required
                value={shipForm.salesOrderId}
                onChange={(e) => setShipForm({ ...shipForm, salesOrderId: e.target.value })}
                className={inputCls}
              >
                <option value="">Select sales order...</option>
                {salesOrders.map((so) => (
                  <option key={so.id} value={so.id}>
                    {so.orderNumber} — {so.customerName} ({so.status})
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Carrier" required>
              <input
                type="text"
                required
                value={shipForm.carrier}
                onChange={(e) => setShipForm({ ...shipForm, carrier: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Tracking Reference">
              <input
                type="text"
                value={shipForm.trackingRef}
                onChange={(e) => setShipForm({ ...shipForm, trackingRef: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>
          <Field label="Status" required>
            <select
              value={shipForm.status}
              onChange={(e) => setShipForm({ ...shipForm, status: e.target.value as ShipmentStatus })}
              className={inputCls}
            >
              <option value="Pending Pick">Pending Pick</option>
              <option value="Packed">Packed</option>
              <option value="Dispatched">Dispatched</option>
              <option value="Delivered">Delivered</option>
            </select>
          </Field>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setShipModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingShip ? 'Update Shipment' : 'Save DO'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Inventory Modal */}
      <Modal
        open={invModalOpen}
        title={editingInv ? `Edit ${editingInv.sku}` : 'Add Warehouse Stock SKU'}
        subtitle="Only authorized editors granted Inventory & Bins access by Admin can edit. Changes are audit logged."
        onClose={() => setInvModalOpen(false)}
      >
        <form onSubmit={(e) => void saveInv(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="SKU" required>
              <input
                type="text"
                required
                value={invForm.sku}
                onChange={(e) => setInvForm({ ...invForm, sku: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Item Name" required>
              <input
                type="text"
                required
                value={invForm.itemName}
                onChange={(e) => setInvForm({ ...invForm, itemName: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Category" required>
              <select
                value={invForm.category}
                onChange={(e) =>
                  setInvForm({ ...invForm, category: e.target.value as InventoryItem['category'] })
                }
                className={inputCls}
              >
                <option value="Raw Material">Raw Material</option>
                <option value="Component">Component</option>
                <option value="Fastener">Fastener</option>
                <option value="Sub-Assembly">Sub-Assembly</option>
                <option value="Finished Good">Finished Good</option>
              </select>
            </Field>
            <Field label="Warehouse Bin" required>
              <input
                type="text"
                required
                value={invForm.warehouseBin}
                onChange={(e) => setInvForm({ ...invForm, warehouseBin: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Division" required>
              <select
                value={invForm.division}
                onChange={(e) => setInvForm({ ...invForm, division: e.target.value as Division })}
                className={inputCls}
              >
                {editingInv && !activeDivisions.includes(invForm.division) && (
                  <option value={invForm.division}>{invForm.division} (Inactive)</option>
                )}
                {activeDivisions.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <Field label="On Hand" required>
              <input
                type="number"
                min={0}
                required
                value={invForm.onHandQty}
                onChange={(e) => setInvForm({ ...invForm, onHandQty: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Reserved" required>
              <input
                type="number"
                min={0}
                required
                value={invForm.reservedQty}
                onChange={(e) => setInvForm({ ...invForm, reservedQty: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Reorder Pt" required>
              <input
                type="number"
                min={0}
                required
                value={invForm.reorderPoint}
                onChange={(e) => setInvForm({ ...invForm, reorderPoint: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Unit Cost" required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={invForm.unitCost}
                onChange={(e) => setInvForm({ ...invForm, unitCost: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="UOM" required>
              <input
                type="text"
                required
                value={invForm.uom}
                onChange={(e) => setInvForm({ ...invForm, uom: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setInvModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingInv ? 'Update Stock' : 'Save Stock'}
            </button>
          </div>
        </form>
      </Modal>
      {/* Receive Goods (GRN) Modal */}
      <Modal
        open={Boolean(grnPo)}
        maxWidth="max-w-3xl"
        title={grnPo ? `Receive Goods — ${grnPo.poNumber}` : 'Receive Goods'}
        subtitle={
          grnPo
            ? `${grnPo.vendorName} · PO ETA: ${grnPo.expectedDate}`
            : ''
        }
        onClose={() => setGrnPo(null)}
      >
        {grnPo && (() => {
          const lines = getPoLines(grnPo);
          const daysEarly = grnPo.expectedDate && grnDate ? diffDaysIso(grnDate, grnPo.expectedDate) : 0;
          const isEarly = daysEarly > 0;
          return (
            <form onSubmit={(e) => void confirmReceive(e)} className="space-y-4">
              {isEarly && (
                <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
                  <PackageCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      Early delivery — {daysEarly} day{daysEarly === 1 ? '' : 's'} ahead of ETA ({grnPo.expectedDate})
                    </p>
                    <p className="text-[11px] text-blue-800/80 mt-0.5">
                      You can still accept and receive this shipment now. It will be flagged as an early delivery.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Actual Received Date" required>
                  <input
                    type="date"
                    required
                    value={grnDate}
                    onChange={(e) => setGrnDate(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Supplier DO / Delivery Note Ref">
                  <input
                    type="text"
                    maxLength={60}
                    value={grnRef}
                    onChange={(e) => setGrnRef(e.target.value)}
                    placeholder="e.g. DO-SUP-8841"
                    className={`${inputCls} font-mono`}
                  />
                </Field>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                  <span className="text-xs font-semibold text-slate-900">
                    PO Lines ({lines.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next: Record<string, number> = {};
                      for (const l of lines) {
                        next[l.id] = Math.max(0, Math.round((l.quantity - (l.receivedQty || 0)) * 100) / 100);
                      }
                      setGrnReceiveMap(next);
                    }}
                    className="text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Fill All Remaining
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                        <th className="py-2 px-3">Item & Spec</th>
                        <th className="py-2 px-3 text-right">Ordered</th>
                        <th className="py-2 px-3 text-right">Already Rec.</th>
                        <th className="py-2 px-3 text-right w-32">Receive Now</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lines.map((line) => {
                        const already = Math.max(0, Number(line.receivedQty) || 0);
                        const remaining = Math.max(0, Math.round((line.quantity - already) * 100) / 100);
                        return (
                          <tr key={line.id}>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-900">{line.materialDesc}</div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {line.itemCode}{line.uom ? ` · ${line.uom}` : ''}
                              </div>
                              {line.notes && (
                                <div className="text-[11px] text-blue-700 mt-0.5">
                                  Spec: {line.notes}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                              {line.quantity}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-500">
                              {already}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                max={remaining}
                                step="any"
                                value={grnReceiveMap[line.id] ?? 0}
                                onChange={(e) => {
                                  const raw = Math.max(0, Number(e.target.value) || 0);
                                  setGrnReceiveMap((prev) => ({
                                    ...prev,
                                    [line.id]: Math.min(remaining, raw),
                                  }));
                                }}
                                className={`${inputCls} font-mono tabular-nums text-right w-24`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <Field label="Receiving Remarks (Optional)">
                <textarea
                  rows={2}
                  maxLength={300}
                  value={grnNotes}
                  onChange={(e) => setGrnNotes(e.target.value)}
                  placeholder="e.g. Early delivery accepted in good condition, partial shipment..."
                  className={inputCls}
                />
              </Field>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button type="button" onClick={() => setGrnPo(null)} className={btnSecondary}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={btnPrimary}>
                  {saving ? 'Recording...' : 'Confirm Receiving'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.sku}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'inventory' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
      <DataImportModal
        open={importOpen}
        defaultDataset="inventory"
        lockDataset
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
}
