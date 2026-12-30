import { AlertTriangle, ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { resolveSalesOrderCurrency, type ModuleKey, type SalesOrder } from '../types/erp';
import { buildBomTree } from '../utils/bomTree';
import { formatCurrency, Modal, StatusText } from './ui/Primitives';

export function OrderDetailModal({
  salesOrder,
  onClose,
  onNavigate,
}: {
  salesOrder: SalesOrder | null;
  onClose: () => void;
  onNavigate: (module: ModuleKey) => void;
}) {
  const {
    customers,
    boms,
    workCenters,
    inventory,
    workOrders,
    purchaseOrders,
    shipments,
    invoices,
  } = useErp();

  if (!salesOrder) return null;

  const matchedBom = boms.find(
    (b) => b.itemCode.toLowerCase() === salesOrder.itemCode.toLowerCase(),
  );
  const bomTree = matchedBom
    ? buildBomTree(matchedBom, boms, workCenters, inventory, salesOrder.quantity)
    : null;

  const linkedWos = workOrders.filter((w) => w.salesOrderId === salesOrder.id);
  const linkedWoIds = new Set(linkedWos.map((w) => w.id));
  const linkedPos = purchaseOrders.filter((p) => linkedWoIds.has(p.linkedWoId));
  const linkedShipments = shipments.filter((s) => s.salesOrderId === salesOrder.id);
  const linkedInvoices = invoices.filter((i) => i.salesOrderId === salesOrder.id);

  const soCurrency = resolveSalesOrderCurrency(salesOrder, customers);
  const totalPoSpend = linkedPos.reduce((s, p) => s + p.totalAmount, 0);
  const totalInvoiced = linkedInvoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalPaid = linkedInvoices.reduce((s, i) => s + i.paidAmount, 0);
  const estBuildCost = bomTree ? bomTree.totalUnitCost * salesOrder.quantity : 0;
  const estGrossMargin =
    bomTree && salesOrder.totalAmount > 0 && soCurrency === 'USD'
      ? salesOrder.totalAmount - estBuildCost
      : null;

  const steps: { label: string; done: boolean; detail: string; module: ModuleKey }[] = [
    {
      label: 'Sales Order',
      done: salesOrder.status !== 'Quote' && salesOrder.status !== 'Cancelled',
      detail: salesOrder.status,
      module: 'sales',
    },
    {
      label: 'Engineering BOM',
      done: Boolean(matchedBom),
      detail: matchedBom ? `${matchedBom.revision}` : 'Missing BOM',
      module: 'engineering',
    },
    {
      label: 'Work Order',
      done: linkedWos.length > 0,
      detail: linkedWos.length > 0 ? `${linkedWos.length} scheduled` : 'Pending plan',
      module: 'planning',
    },
    {
      label: 'Purchasing',
      done: linkedPos.length > 0,
      detail: linkedPos.length > 0 ? `${linkedPos.length} PO${linkedPos.length === 1 ? '' : 's'}` : 'From stock',
      module: 'purchasing',
    },
    {
      label: 'Delivery',
      done: linkedShipments.some((s) => s.status === 'Dispatched' || s.status === 'Delivered'),
      detail: linkedShipments[0]?.status || 'Not shipped',
      module: 'logistics',
    },
    {
      label: 'Cash Receipt',
      done: totalPaid >= salesOrder.totalAmount && salesOrder.totalAmount > 0,
      detail: linkedInvoices[0]?.status || 'Uninvoiced',
      module: 'finance',
    },
  ];

  const jump = (mod: ModuleKey) => {
    onNavigate(mod);
    onClose();
  };

  return (
    <Modal
      open={Boolean(salesOrder)}
      title={`Order 360° — ${salesOrder.orderNumber}`}
      subtitle={`${salesOrder.customerName} · ${salesOrder.division} · Due ${salesOrder.deliveryDate}`}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-6">
        {salesOrder.leadTimeAlert && salesOrder.leadTimeAlertRemark && (
          <div className="flex items-start gap-2.5 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Lead Time Alert {salesOrder.leadTimeAcknowledged ? '(Acknowledged by Sales)' : ''}
              </p>
              <p className="mt-0.5 text-[11px] text-amber-900">{salesOrder.leadTimeAlertRemark}</p>
            </div>
          </div>
        )}
        {/* Financial Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Order Value</p>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatCurrency(salesOrder.totalAmount, soCurrency)}
            </p>
            <p className="text-[11px] text-slate-500">
              {salesOrder.quantity} × {formatCurrency(salesOrder.unitPrice, soCurrency)}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Est. BOM Cost</p>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {bomTree ? formatCurrency(estBuildCost) : '—'}
            </p>
            <p className="text-[11px] text-slate-500">
              {bomTree ? `${formatCurrency(bomTree.totalUnitCost)}/unit rolled up` : 'No BOM linked'}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Est. Margin</p>
            <p
              className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${
                estGrossMargin === null
                  ? 'text-slate-400'
                  : estGrossMargin >= 0
                    ? 'text-emerald-700'
                    : 'text-red-700'
              }`}
            >
              {estGrossMargin !== null ? formatCurrency(estGrossMargin) : '—'}
            </p>
            <p className="text-[11px] text-slate-500">
              {estGrossMargin !== null && salesOrder.totalAmount > 0
                ? `${((estGrossMargin / salesOrder.totalAmount) * 100).toFixed(1)}% gross`
                : bomTree && soCurrency !== 'USD'
                  ? `${soCurrency} vs USD BOM`
                  : 'Link BOM to compute'}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Cash Collected</p>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatCurrency(totalPaid, soCurrency)}
            </p>
            <p className="text-[11px] text-slate-500">
              {totalInvoiced > 0 ? `of ${formatCurrency(totalInvoiced, soCurrency)} invoiced` : 'Not invoiced yet'}
            </p>
          </div>
        </div>

        {/* End-to-End Progress Strip */}
        <div>
          <p className="text-xs font-semibold text-slate-900 mb-3">
            Order-to-Cash Lifecycle Progress
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {steps.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => jump(s.module)}
                className="text-left p-2.5 rounded-lg border border-slate-200 hover:border-[#1D4ED8] bg-white transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  {s.done ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Circle className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  )}
                  <span className="text-[11px] font-medium text-slate-900 truncate">
                    {s.label}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1 truncate">{s.detail}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Connected Records */}
        <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white text-xs">
          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="font-medium text-slate-900">Part &amp; Specification</p>
              <p className="text-slate-600 mt-0.5">
                <span className="font-mono">{salesOrder.itemCode}</span> · {salesOrder.partName}
              </p>
              {salesOrder.notes && (
                <p className="text-slate-500 text-[11px] mt-1">{salesOrder.notes}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => jump('engineering')}
              className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              BOM <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">Work Orders ({linkedWos.length})</p>
              {linkedWos.length === 0 ? (
                <p className="text-slate-500 mt-0.5">No work orders scheduled yet.</p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {linkedWos.map((w) => (
                    <div key={w.id} className="space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-800">
                          {w.woNumber} · {w.workCenter}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-slate-500">
                            {w.completedQty}/{w.quantity} pcs
                          </span>
                          <StatusText status={w.status} />
                        </span>
                      </div>
                      {w.remarks && (
                        <p className={`text-[10px] leading-snug ${w.leadTimeAlert ? 'text-amber-800 font-medium' : 'text-slate-500'}`}>
                          {w.remarks}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => jump('planning')}
              className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Planning <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">
                Linked Purchase Orders ({linkedPos.length})
                {totalPoSpend > 0 && (
                  <span className="ml-2 font-mono font-normal text-slate-500">
                    {formatCurrency(totalPoSpend)}
                  </span>
                )}
              </p>
              {linkedPos.length === 0 ? (
                <p className="text-slate-500 mt-0.5">No dedicated POs linked to these work orders.</p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {linkedPos.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-slate-800 truncate">
                        {p.poNumber} · {p.vendorName}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatCurrency(p.totalAmount)}
                        </span>
                        <StatusText status={p.status} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => jump('purchasing')}
              className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Purchasing <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">Shipments ({linkedShipments.length})</p>
              {linkedShipments.length === 0 ? (
                <p className="text-slate-500 mt-0.5">No delivery orders dispatched yet.</p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {linkedShipments.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-slate-800">
                        {s.doNumber} · {s.carrier} {s.trackingRef ? `(${s.trackingRef})` : ''}
                      </span>
                      <StatusText status={s.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => jump('logistics')}
              className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Logistics <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">AR Invoices ({linkedInvoices.length})</p>
              {linkedInvoices.length === 0 ? (
                <p className="text-slate-500 mt-0.5">No invoices generated yet.</p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {linkedInvoices.map((i) => (
                    <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-slate-800">
                        {i.invoiceNumber} · Due {i.dueDate}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatCurrency(i.paidAmount, soCurrency)} / {formatCurrency(i.totalAmount, soCurrency)}
                        </span>
                        <StatusText status={i.status} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => jump('finance')}
              className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Finance <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
