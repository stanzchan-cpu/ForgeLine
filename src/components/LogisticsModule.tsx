import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Truck, PackageCheck, History, Download, AlertTriangle } from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import {
  type Division,
  type InventoryItem,
  type PurchaseOrder,
  type SalesOrder,
  type Shipment,
  type ShipmentStatus,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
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
  const [tab, setTab] = useState<'shipments' | 'receiving' | 'inventory'>('shipments');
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

  const readyToShipSOs = useMemo(
    () => salesOrders.filter((s) => s.status === 'Ready to Ship'),
    [salesOrders],
  );

  const openPOsForGrn = useMemo(
    () => purchaseOrders.filter((p) => p.status === 'Issued' || p.status === 'Partially Received'),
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

  const receivePo = async (po: PurchaseOrder) => {
    try {
      await updateRecord('purchaseOrders', po.id, { status: 'Received' });
      notify('success', `Goods received against ${po.poNumber}.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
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
                    ['PO No', 'Vendor', 'Material', 'Qty', 'ETA', 'Status'],
                    openPOsForGrn.map((po) => [
                      po.poNumber,
                      po.vendorName,
                      po.materialDesc,
                      po.quantity,
                      po.expectedDate,
                      po.status,
                    ]),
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

      {tab !== 'inventory' && !canOperate && (
        <ReadOnlyNotice department="Logistics Operations" ownerLabel="Logistics & Warehouse Head" />
      )}
      {tab === 'inventory' && !canEditInventory && (
        <ReadOnlyNotice department="Inventory & Bins Master" ownerLabel="Inventory & Bins" />
      )}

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
          { key: 'shipments', label: 'Delivery Orders', count: shipments.length },
          { key: 'receiving', label: 'Inbound GRN', count: openPOsForGrn.length },
          { key: 'inventory', label: 'Inventory & Bins Master', count: inventory.length },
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
        openPOsForGrn.length === 0 ? (
          <EmptyState
            title="All issued purchase orders received"
            description="Open Purchase Orders from Purchasing appear here when goods arrive at the receiving dock."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">PO No</th>
                    <th className="py-2.5 px-4">Vendor</th>
                    <th className="py-2.5 px-4">Material</th>
                    <th className="py-2.5 px-4 text-right">Qty</th>
                    <th className="py-2.5 px-4">ETA</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canOperate && <th className="py-2.5 px-4 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {openPOsForGrn.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900">{po.poNumber}</td>
                      <td className="py-3 px-4 text-slate-800">{po.vendorName}</td>
                      <td className="py-3 px-4 text-slate-700">{po.materialDesc}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900">{po.quantity}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{po.expectedDate}</td>
                      <td className="py-3 px-4"><StatusText status={po.status} /></td>
                      {canOperate && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void receivePo(po)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            Receive Goods
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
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
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.sku}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'inventory' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
