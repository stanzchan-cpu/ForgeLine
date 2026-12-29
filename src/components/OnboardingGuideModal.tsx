import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import type { ModuleKey } from '../types/erp';
import { Modal } from './ui/Primitives';

export function OnboardingGuideModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (module: ModuleKey) => void;
}) {
  const {
    customers,
    boms,
    workCenters,
    vendors,
    materialPrices,
    salesOrders,
    workOrders,
    purchaseOrders,
    shipments,
    invoices,
  } = useErp();

  const steps: {
    step: string;
    title: string;
    owner: string;
    summary: string;
    countText: string;
    done: boolean;
    module: ModuleKey;
  }[] = [
    {
      step: '01',
      title: 'Register Customers & Issue Quotes',
      owner: 'Sales Dept Head',
      summary: 'Maintain customer contacts, credit limits, and confirm Sales Orders to kick off Order-to-Cash.',
      countText: `${customers.length} customers · ${salesOrders.length} orders`,
      done: customers.length > 0 && salesOrders.length > 0,
      module: 'sales',
    },
    {
      step: '02',
      title: 'Structure Multi-Level BOMs & Routings',
      owner: 'Engineering Dept Head',
      summary: 'Build Finished Machine → Sub-Assembly → Fabricated Part trees with sequential work center operations and QC gates.',
      countText: `${boms.length} BOM items`,
      done: boms.length > 0,
      module: 'engineering',
    },
    {
      step: '03',
      title: 'Schedule Work Orders & Explode Sub-Assemblies',
      owner: 'Planning Dept Head',
      summary: 'Convert confirmed orders into shop floor Work Orders, check stock shortages, and plan bottom-up sub-assembly jobs.',
      countText: `${workCenters.length} work centers · ${workOrders.length} WOs`,
      done: workOrders.length > 0,
      module: 'planning',
    },
    {
      step: '04',
      title: 'Source Raw Materials & Update Purchase Prices',
      owner: 'Purchasing Dept Head',
      summary: 'Manage approved vendors, capture supplier RFQ quotes, award preferred prices, sync Inventory costs, and raise POs.',
      countText: `${vendors.length} vendors · ${materialPrices.length} quotes · ${purchaseOrders.length} POs`,
      done: vendors.length > 0 && materialPrices.length > 0,
      module: 'purchasing',
    },
    {
      step: '05',
      title: 'Execute Shop Floor & QC Sign-Off',
      owner: 'Production Dept Head',
      summary: 'Log completed quantities and scrap across shifts, inspect rolled-up routing operations, and release finished goods.',
      countText: `${workOrders.filter((w) => w.status === 'In Production' || w.status === 'Completed').length} active/done WOs`,
      done: workOrders.some((w) => w.completedQty > 0 || w.status === 'Completed'),
      module: 'production',
    },
    {
      step: '06',
      title: 'Receive Inbound Goods & Dispatch Shipments',
      owner: 'Logistics & Warehouse Head',
      summary: 'Process GRNs for open POs, manage bin locations, and dispatch Delivery Orders with carrier tracking.',
      countText: `${shipments.length} delivery orders`,
      done: shipments.length > 0,
      module: 'logistics',
    },
    {
      step: '07',
      title: 'Invoice Customers & Record Cash Receipts',
      owner: 'Finance Dept Head',
      summary: 'Issue AR invoices linked to Sales Orders and shipments, track balances, and close Order-to-Cash.',
      countText: `${invoices.length} invoices`,
      done: invoices.length > 0,
      module: 'finance',
    },
  ];

  const completed = steps.filter((s) => s.done).length;

  return (
    <Modal
      open={open}
      title="ForgeLine ERP — Quick Adoption Guide"
      subtitle={`${completed} of ${steps.length} workflow stages active · Press Cmd/Ctrl+K anywhere to jump to any record.`}
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-2">
        {steps.map((s) => (
          <div
            key={s.step}
            className="flex items-start justify-between gap-4 p-3.5 rounded-lg border border-slate-200 bg-white hover:border-slate-300 transition-colors"
          >
            <div className="flex items-start gap-3 min-w-0">
              {s.done ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              ) : (
                <Circle className="w-4 h-4 text-slate-300 mt-0.5 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">
                  <span className="font-mono text-slate-400 mr-1.5">{s.step}.</span>
                  {s.title}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  {s.summary}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  {s.owner} <span aria-hidden="true">·</span>{' '}
                  <span className="font-mono tabular-nums">{s.countText}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onNavigate(s.module);
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
