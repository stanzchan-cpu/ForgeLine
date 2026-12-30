import { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { ArrowRight, Database, Download, FileSpreadsheet, Search, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { resolveSalesOrderCurrency, ROLE_LABELS, type Division, type ModuleKey, type SalesOrder } from '../types/erp';
import { downloadCsv } from '../utils/exportCsv';
import { OrderDetailModal } from './OrderDetailModal';
import {
  btnPrimary,
  btnSecondary,
  formatCurrency,
  KpiBlock,
  StatusText,
} from './ui/Primitives';

const O2C_STAGES = [
  'Quote',
  'Confirmed',
  'Planned',
  'In Production',
  'Ready to Ship',
  'Shipped',
  'Invoiced',
  'Paid',
];

interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  count: number;
  tone: 'warning' | 'critical' | 'neutral';
  module: ModuleKey;
}

export function OverviewModule({
  onNavigate,
}: {
  onNavigate: (module: ModuleKey) => void;
}) {
  const {
    profile,
    effectiveRole,
    salesOrders,
    workOrders,
    purchaseOrders,
    materialPrices,
    shipments,
    invoices,
    inventory,
    boms,
    workCenters,
    shifts,
    customers,
    vendors,
    isRealAdmin,
    isSeeded,
    seeding,
    runSampleSeed,
    loadingData,
    isModuleEnabled,
    canAccessModule,
    activeDivisions,
    canExportCsv,
  } = useErp();

  const [chartMode, setChartMode] = useState<'division' | 'stage'>('division');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [divisionFilter, setDivisionFilter] = useState<'All' | Division>('All');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<SalesOrder | null>(null);

  useEffect(() => {
    if (divisionFilter !== 'All' && !activeDivisions.includes(divisionFilter)) {
      setDivisionFilter('All');
    }
  }, [activeDivisions, divisionFilter]);

  const metrics = useMemo(() => {
    const activeSOs = salesOrders.filter((s) => s.status !== 'Cancelled');
    const activeSOValue = activeSOs.reduce((acc, s) => acc + s.totalAmount, 0);
    const activeWOs = workOrders.filter((w) => w.status !== 'Completed').length;
    const qaWOs = workOrders.filter((w) => w.status === 'QA Inspection').length;
    const openPOValue = purchaseOrders
      .filter((p) => p.status !== 'Closed' && p.status !== 'Received')
      .reduce((acc, p) => acc + p.totalAmount, 0);
    const pendingGrn = purchaseOrders.filter(
      (p) => p.status === 'Issued' || p.status === 'Partially Received',
    ).length;
    const readyShipments = shipments.filter(
      (sh) => sh.status === 'Pending Pick' || sh.status === 'Packed',
    ).length;
    const totalInvoiced = invoices.reduce((acc, inv) => acc + inv.totalAmount, 0);
    const outstandingAR = invoices.reduce(
      (acc, inv) => acc + Math.max(0, inv.totalAmount - inv.paidAmount),
      0,
    );
    const collectedCash = invoices.reduce((acc, inv) => acc + inv.paidAmount, 0);
    const collectionRate =
      totalInvoiced > 0 ? Math.round((collectedCash / totalInvoiced) * 100) : 0;
    const lowStockCount = inventory.filter(
      (i) => i.status === 'Low Stock' || i.status === 'Out of Stock',
    ).length;
    const releasedBoms = boms.filter((b) => b.status === 'Released').length;
    const operationalWcs = workCenters.filter((w) => w.status === 'Operational').length;
    const activeShifts = shifts.filter((s) => s.status === 'Active').length;
    const quotedCodes = new Set(
      materialPrices
        .filter((m) => m.unitPrice > 0)
        .map((m) => m.materialCode.toUpperCase()),
    );
    const rawLeafCodes = new Set<string>();
    for (const inv of inventory) {
      if (inv.category === 'Raw Material' || inv.category === 'Component') {
        rawLeafCodes.add(inv.sku.toUpperCase());
      }
    }
    for (const b of boms) {
      for (const c of b.components || []) {
        if (!c.childBomId && (c.itemType === 'Raw Material' || c.itemType === 'Purchased Component')) {
          rawLeafCodes.add(c.itemCode.toUpperCase());
        }
      }
    }
    const sourcingCoverage =
      rawLeafCodes.size > 0
        ? Math.round(
            (Array.from(rawLeafCodes).filter((code) => quotedCodes.has(code)).length /
              rawLeafCodes.size) *
              100,
          )
        : 0;

    return {
      activeSOCount: activeSOs.length,
      activeSOValue,
      activeWOs,
      qaWOs,
      openPOValue,
      pendingGrn,
      readyShipments,
      outstandingAR,
      collectedCash,
      collectionRate,
      lowStockCount,
      releasedBoms,
      operationalWcs,
      activeShifts,
      sourcingCoverage,
      quotedCount: materialPrices.filter((m) => m.status === 'Awarded').length,
    };
  }, [
    salesOrders,
    workOrders,
    purchaseOrders,
    materialPrices,
    shipments,
    invoices,
    inventory,
    boms,
    workCenters,
    shifts,
  ]);

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    const pendingParties =
      customers.filter((c) => c.approvalStatus === 'Pending Approval').length +
      vendors.filter((v) => v.approvalStatus === 'Pending Approval').length;
    if (isRealAdmin && pendingParties > 0) {
      items.push({
        id: 'att-approvals',
        title: 'Party approvals pending',
        detail: 'Customers or vendors awaiting Admin sign-off',
        count: pendingParties,
        tone: 'warning',
        module: 'admin',
      });
    }
    const unscheduledSOs = salesOrders.filter(
      (s) =>
        s.status === 'Confirmed' && !workOrders.some((w) => w.salesOrderId === s.id),
    ).length;
    if (unscheduledSOs > 0) {
      items.push({
        id: 'att-plan',
        title: 'Confirmed orders to schedule',
        detail: 'Ready for Planning work order & BOM explosion',
        count: unscheduledSOs,
        tone: 'warning',
        module: 'planning',
      });
    }
    const openRfqs = materialPrices.filter((m) => m.status === 'RFQ Open').length;
    if (openRfqs > 0) {
      items.push({
        id: 'att-rfq',
        title: 'Open raw material RFQs',
        detail: 'Awaiting supplier pricing updates',
        count: openRfqs,
        tone: 'warning',
        module: 'purchasing',
      });
    }
    if (metrics.lowStockCount > 0) {
      items.push({
        id: 'att-stock',
        title: 'Low or out-of-stock SKUs',
        detail: 'Inventory items at or below reorder point',
        count: metrics.lowStockCount,
        tone: 'critical',
        module: 'logistics',
      });
    }
    if (metrics.qaWOs > 0) {
      items.push({
        id: 'att-qa',
        title: 'Jobs in QA Inspection',
        detail: 'Pending quality sign-off on shop floor',
        count: metrics.qaWOs,
        tone: 'neutral',
        module: 'production',
      });
    }
    const readyToShip = salesOrders.filter((s) => s.status === 'Ready to Ship').length;
    if (readyToShip > 0) {
      items.push({
        id: 'att-ship',
        title: 'Orders ready to ship',
        detail: 'Awaiting delivery order dispatch',
        count: readyToShip,
        tone: 'neutral',
        module: 'logistics',
      });
    }
    const unpaidInvoices = invoices.filter(
      (i) => i.status === 'Issued' || i.status === 'Partial' || i.status === 'Overdue',
    ).length;
    if (unpaidInvoices > 0) {
      items.push({
        id: 'att-ar',
        title: 'Open AR invoices',
        detail: `${formatCurrency(metrics.outstandingAR)} awaiting collection`,
        count: unpaidInvoices,
        tone: 'warning',
        module: 'finance',
      });
    }
    return items.filter((item) => canAccessModule(item.module)).slice(0, 6);
  }, [
    customers,
    vendors,
    isRealAdmin,
    salesOrders,
    workOrders,
    materialPrices,
    invoices,
    metrics.lowStockCount,
    metrics.qaWOs,
    metrics.outstandingAR,
    canAccessModule,
  ]);

  const divisionData = useMemo(() => {
    return activeDivisions.map((div) => {
      const value = salesOrders
        .filter((s) => s.division === div && s.status !== 'Cancelled')
        .reduce((acc, s) => acc + s.totalAmount, 0);
      const shortName =
        div === 'Sheet Metal Fabrication'
          ? 'Sheet Metal'
          : div === 'Machine Assembler'
            ? 'Machine Asm'
            : div === 'CNC Machining'
              ? 'CNC'
              : 'Automation';
      return { name: shortName, value };
    });
  }, [salesOrders, activeDivisions]);

  const stageCounts = useMemo(() => {
    return O2C_STAGES.map((stage) => {
      const matching = salesOrders.filter((s) => s.status === stage);
      return {
        stage,
        count: matching.length,
        value: matching.reduce((sum, s) => sum + s.totalAmount, 0),
      };
    });
  }, [salesOrders]);

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase();
    return salesOrders.filter((so) => {
      if (stageFilter !== 'All' && so.status !== stageFilter) return false;
      if (divisionFilter !== 'All' && so.division !== divisionFilter) return false;
      if (!q) return true;
      return (
        so.orderNumber.toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q) ||
        so.itemCode.toLowerCase().includes(q) ||
        so.partName.toLowerCase().includes(q)
      );
    });
  }, [salesOrders, stageFilter, divisionFilter, search]);

  const exportLedgerCsv = () => {
    downloadCsv(
      'forgeline-order-to-cash-ledger.csv',
      ['Order Number', 'Customer', 'Item Code', 'Part Name', 'Division', 'Qty', 'Total Amount', 'Delivery Date', 'Status', 'Work Order', 'Shipment', 'Invoice'],
      filteredLedger.map((so) => {
        const wo = workOrders.find((w) => w.salesOrderId === so.id);
        const sh = shipments.find((s) => s.salesOrderId === so.id);
        const inv = invoices.find((i) => i.salesOrderId === so.id);
        return [
          so.orderNumber,
          so.customerName,
          so.itemCode,
          so.partName,
          so.division,
          so.quantity,
          so.totalAmount,
          so.deliveryDate,
          so.status,
          wo ? wo.woNumber : '',
          sh ? sh.doNumber : '',
          inv ? inv.invoiceNumber : '',
        ];
      }),
    );
  };

  const hasAnyData =
    salesOrders.length > 0 || workOrders.length > 0 || inventory.length > 0;

  const firstName = (profile?.displayName || 'there').split(' ')[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {ROLE_LABELS[effectiveRole]} <span aria-hidden="true">·</span> Live Order-to-Cash status across all manufacturing divisions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!isSeeded && isRealAdmin && (
            <button
              type="button"
              onClick={() => void runSampleSeed()}
              disabled={seeding}
              className={btnPrimary}
            >
              <Database className="w-3.5 h-3.5" />
              {seeding ? 'Loading Sample Data...' : 'Load Sample Data'}
            </button>
          )}
          {canAccessModule('kastam') && isModuleEnabled('logistics') && (
            <button
              type="button"
              onClick={() => onNavigate('kastam')}
              className={btnSecondary}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Kastam &amp; LMW
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className={btnSecondary}
          >
            Reports
          </button>
          <button
            type="button"
            onClick={() => onNavigate('requests')}
            className={canAccessModule('sales') ? btnSecondary : btnPrimary}
          >
            Raise PR
          </button>
          {canAccessModule('sales') && (
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className={isSeeded || !isRealAdmin ? btnPrimary : btnSecondary}
            >
              Manage Sales Orders
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiBlock
          label="Order Book Value"
          value={formatCurrency(metrics.activeSOValue)}
          meta={`${metrics.activeSOCount} active sales orders`}
          onClick={canAccessModule('sales') ? () => onNavigate('sales') : undefined}
        />
        <KpiBlock
          label="Active Work Orders"
          value={String(metrics.activeWOs)}
          meta={`${metrics.lowStockCount} inventory items low/out`}
          tone={metrics.lowStockCount > 0 ? 'warning' : 'neutral'}
          onClick={canAccessModule('planning') ? () => onNavigate('planning') : undefined}
        />
        <KpiBlock
          label="Open Purchase Spend"
          value={formatCurrency(metrics.openPOValue)}
          meta={`${metrics.pendingGrn} POs awaiting receipt`}
          onClick={canAccessModule('purchasing') ? () => onNavigate('purchasing') : undefined}
        />
        <KpiBlock
          label="Cash Collected"
          value={formatCurrency(metrics.collectedCash)}
          meta={`${formatCurrency(metrics.outstandingAR)} receivable open`}
          tone={metrics.outstandingAR > 0 ? 'warning' : 'positive'}
          onClick={canAccessModule('finance') ? () => onNavigate('finance') : undefined}
        />
      </div>

      {/* Action Center */}
      {attentionItems.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Action Center
            </h2>
            <span className="text-xs text-slate-500">
              Select an item to jump straight to the department queue
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {attentionItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.module)}
                className="group flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-[#1D4ED8]/50 transition-colors text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {item.detail}
                  </p>
                </div>
                <span
                  className={`font-mono tabular-nums text-base font-semibold shrink-0 ${
                    item.tone === 'critical'
                      ? 'text-red-700'
                      : item.tone === 'warning'
                        ? 'text-amber-700'
                        : 'text-slate-800'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Order-to-Cash Pipeline Stepper */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Order-to-Cash Pipeline
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any stage below to filter the traceability ledger
            </p>
          </div>
          {stageFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setStageFilter('All')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear filter ({stageFilter})
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {stageCounts.map((item, idx) => {
            const active = stageFilter === item.stage;
            return (
              <button
                key={item.stage}
                type="button"
                onClick={() =>
                  setStageFilter((prev) => (prev === item.stage ? 'All' : item.stage))
                }
                className={`text-left rounded-lg px-3 py-2.5 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]'
                    : 'bg-slate-50/70 border-slate-200 hover:border-slate-300 text-slate-900'
                }`}
              >
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  {String(idx + 1).padStart(2, '0')}. {item.stage}
                </p>
                <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {item.count}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Analytics + Live Operations Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {chartMode === 'division'
                  ? 'Order Value by Manufacturing Division'
                  : 'Order Value by Pipeline Stage'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {chartMode === 'division'
                  ? 'Active sales order revenue across all four production lines'
                  : 'Cumulative sales order value held at each lifecycle stage'}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setChartMode('division')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  chartMode === 'division'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Division
              </button>
              <button
                type="button"
                onClick={() => setChartMode('stage')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  chartMode === 'stage'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Stage
              </button>
            </div>
          </div>
          <div className="h-60 w-full mt-auto">
            {hasAnyData ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    chartMode === 'division'
                      ? divisionData
                      : stageCounts.map((s) => ({ name: s.stage.replace('Ready to Ship', 'Ready'), value: s.value }))
                  }
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(val) => [formatCurrency(Number(val)), 'Order Value']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                    }}
                  />
                  <Bar dataKey="value" fill="#1D4ED8" radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                {loadingData
                  ? 'Loading analytics...'
                  : 'Create sales orders or load sample data to view analytics.'}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Operations Snapshot
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live readiness across master registries
            </p>
            <dl className="mt-4 divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Released BOMs</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900">
                  {metrics.releasedBoms} / {boms.length}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Raw Material Price Coverage</dt>
                <dd
                  className={`font-mono tabular-nums font-semibold ${
                    metrics.sourcingCoverage >= 80 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {metrics.sourcingCoverage}%
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Awarded Supplier Quotes</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900">
                  {metrics.quotedCount}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Operational Work Centers</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900">
                  {metrics.operationalWcs} / {workCenters.length}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Active Production Shifts</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900">
                  {metrics.activeShifts}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Invoice Collection Rate</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900">
                  {metrics.collectionRate}%
                </dd>
              </div>
            </dl>
          </div>
          <div className="pt-4 mt-2 border-t border-slate-100 flex flex-wrap items-center gap-4 justify-between text-xs">
            {canAccessModule('engineering') && (
              <button
                type="button"
                onClick={() => onNavigate('engineering')}
                className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                BOM Explorer
              </button>
            )}
            {canAccessModule('purchasing') && (
              <button
                type="button"
                onClick={() => onNavigate('purchasing')}
                className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Material Sourcing
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Custom Reports
            </button>
            {canAccessModule('admin') && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Access Matrix
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Order-to-Cash Traceability Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Order-to-Cash Traceability Ledger
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any order row to inspect its full 360° BOM, Work Order, PO, Shipment, and Invoice thread.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order, part, customer..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-52"
              />
            </div>
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value as 'All' | Division)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="All">All Divisions</option>
              {activeDivisions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            {canExportCsv && filteredLedger.length > 0 && (
              <button
                type="button"
                onClick={exportLedgerCsv}
                className={btnSecondary}
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-4">Order</th>
                <th className="py-2.5 px-4">Customer / Part</th>
                <th className="py-2.5 px-4">Division</th>
                <th className="py-2.5 px-4">Work Order</th>
                <th className="py-2.5 px-4">Shipment</th>
                <th className="py-2.5 px-4">Invoice</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredLedger.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500">
                    {loadingData
                      ? 'Loading orders...'
                      : 'No sales orders match the current filter.'}
                  </td>
                </tr>
              ) : (
                filteredLedger.map((so) => {
                  const wo = workOrders.find((w) => w.salesOrderId === so.id);
                  const sh = shipments.find((s) => s.salesOrderId === so.id);
                  const inv = invoices.find((i) => i.salesOrderId === so.id);
                  return (
                    <tr
                      key={so.id}
                      onClick={() => setSelectedOrder(so)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-medium text-[#1D4ED8] whitespace-nowrap">
                        {so.orderNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{so.customerName}</div>
                        <div className="text-slate-500 truncate max-w-[230px]">
                          {so.itemCode} · {so.partName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{so.division}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {wo ? `${wo.woNumber} (${wo.completedQty}/${wo.quantity})` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {sh ? `${sh.doNumber} · ${sh.status}` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {inv ? `${inv.invoiceNumber} · ${inv.status}` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {formatCurrency(so.totalAmount, resolveSalesOrderCurrency(so, customers))}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={so.status} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <OrderDetailModal
        salesOrder={selectedOrder}
        onClose={() => setSelectedOrder(null)}
        onNavigate={onNavigate}
      />
    </div>
  );
}
