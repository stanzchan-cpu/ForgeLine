import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CalendarRange,
  Cpu,
  Factory,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  Search,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Warehouse,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { resolveSalesOrderCurrency, type CompanyModuleKey, type ModuleKey } from '../types/erp';
import { formatCurrency } from './ui/Primitives';

interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  meta?: string;
  module: ModuleKey;
  icon: typeof LayoutDashboard;
}

const MODULE_COMMANDS: CommandItem[] = [
  { id: 'nav-overview', group: 'Modules', title: 'Dashboard', subtitle: 'Summary KPIs, alerts & Order-to-Cash ledger', module: 'overview', icon: LayoutDashboard },
  { id: 'nav-sales', group: 'Modules', title: 'Sales', subtitle: 'Quotes, Sales Orders & Customers Master', module: 'sales', icon: TrendingUp },
  { id: 'nav-engineering', group: 'Modules', title: 'Engineering', subtitle: 'Multi-level BOMs, assemblies & routing operations', module: 'engineering', icon: Cpu },
  { id: 'nav-planning', group: 'Modules', title: 'Planning', subtitle: 'Work Orders, BOM explosion & Work Centers', module: 'planning', icon: CalendarRange },
  { id: 'nav-purchasing', group: 'Modules', title: 'Purchasing', subtitle: 'Purchase Orders, Raw Material Sourcing & Vendors', module: 'purchasing', icon: ShoppingCart },
  { id: 'nav-production', group: 'Modules', title: 'Production', subtitle: 'Shop floor execution, QC gates & Shifts', module: 'production', icon: Factory },
  { id: 'nav-logistics', group: 'Modules', title: 'Logistics & Warehouse', subtitle: 'Delivery Orders, Inbound GRN & Inventory Bins', module: 'logistics', icon: Warehouse },
  { id: 'nav-kastam', group: 'Modules', title: 'Kastam & LMW Reports', subtitle: 'JKDM Import (K1), Export (K2), K8/K9 & LMW M1/M2/M4', module: 'kastam', icon: FileSpreadsheet },
  { id: 'nav-finance', group: 'Modules', title: 'Finance', subtitle: 'AR Invoices, cash receipts & payment terms', module: 'finance', icon: Landmark },
  { id: 'nav-companies', group: 'Modules', title: 'Companies & Entities', subtitle: 'Create companies, enable/disable entities & module features', module: 'companies', icon: Building2 },
  { id: 'nav-admin', group: 'Modules', title: 'Settings, Users & Audit Log', subtitle: 'Users, roles, document numbering & change history', module: 'admin', icon: ShieldCheck },
];

const GATED_MODULES = new Set<string>([
  'sales',
  'engineering',
  'planning',
  'purchasing',
  'production',
  'logistics',
  'finance',
]);

export function CommandPalette({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (module: ModuleKey) => void;
}) {
  const {
    salesOrders,
    workOrders,
    purchaseOrders,
    materialPrices,
    customers,
    vendors,
    boms,
    inventory,
    invoices,
    isModuleEnabled,
  } = useErp();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const availableModuleCommands = useMemo(
    () =>
      MODULE_COMMANDS.filter((m) => {
        if (m.module === 'kastam') return isModuleEnabled('logistics');
        return GATED_MODULES.has(m.module)
          ? isModuleEnabled(m.module as CompanyModuleKey)
          : true;
      }),
    [isModuleEnabled],
  );

  const allItems = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return availableModuleCommands;

    const results: CommandItem[] = [];

    for (const m of availableModuleCommands) {
      if (
        m.title.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q)
      ) {
        results.push(m);
      }
    }

    for (const so of salesOrders) {
      if (
        so.orderNumber.toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q) ||
        so.itemCode.toLowerCase().includes(q) ||
        so.partName.toLowerCase().includes(q)
      ) {
        results.push({
          id: `so-${so.id}`,
          group: 'Sales Orders',
          title: `${so.orderNumber} — ${so.customerName}`,
          subtitle: `${so.itemCode} · ${so.partName}`,
          meta: `${formatCurrency(so.totalAmount, resolveSalesOrderCurrency(so, customers))} · ${so.status}`,
          module: 'sales',
          icon: TrendingUp,
        });
      }
    }

    for (const wo of workOrders) {
      if (
        wo.woNumber.toLowerCase().includes(q) ||
        wo.itemCode.toLowerCase().includes(q) ||
        wo.partName.toLowerCase().includes(q) ||
        wo.salesOrderNumber.toLowerCase().includes(q)
      ) {
        results.push({
          id: `wo-${wo.id}`,
          group: 'Work Orders',
          title: `${wo.woNumber} — ${wo.partName}`,
          subtitle: `${wo.itemCode} · ${wo.workCenter}`,
          meta: `${wo.completedQty}/${wo.quantity} · ${wo.status}`,
          module: 'planning',
          icon: CalendarRange,
        });
      }
    }

    for (const po of purchaseOrders) {
      if (
        po.poNumber.toLowerCase().includes(q) ||
        po.vendorName.toLowerCase().includes(q) ||
        po.materialDesc.toLowerCase().includes(q)
      ) {
        results.push({
          id: `po-${po.id}`,
          group: 'Purchase Orders',
          title: `${po.poNumber} — ${po.vendorName}`,
          subtitle: po.materialDesc,
          meta: `${formatCurrency(po.totalAmount)} · ${po.status}`,
          module: 'purchasing',
          icon: ShoppingCart,
        });
      }
    }

    for (const mp of materialPrices) {
      if (
        mp.materialCode.toLowerCase().includes(q) ||
        mp.materialName.toLowerCase().includes(q) ||
        mp.vendorName.toLowerCase().includes(q) ||
        mp.quoteRef.toLowerCase().includes(q)
      ) {
        results.push({
          id: `mp-${mp.id}`,
          group: 'Material Prices',
          title: `${mp.materialCode} — ${mp.materialName}`,
          subtitle: `${mp.vendorName} · ${mp.quoteRef || 'Quote'}`,
          meta: mp.unitPrice > 0 ? `${formatCurrency(mp.unitPrice, mp.currency)}/${mp.uom}` : mp.status,
          module: 'purchasing',
          icon: ShoppingCart,
        });
      }
    }

    for (const b of boms) {
      if (
        b.itemCode.toLowerCase().includes(q) ||
        b.partName.toLowerCase().includes(q) ||
        b.division.toLowerCase().includes(q)
      ) {
        results.push({
          id: `bom-${b.id}`,
          group: 'Engineering BOMs',
          title: `${b.itemCode} — ${b.partName}`,
          subtitle: `${b.itemType || b.division} · ${b.revision}`,
          meta: b.status,
          module: 'engineering',
          icon: Cpu,
        });
      }
    }

    for (const c of customers) {
      if (
        c.code.toLowerCase().includes(q) ||
        c.companyName.toLowerCase().includes(q) ||
        c.contactPerson.toLowerCase().includes(q)
      ) {
        results.push({
          id: `cust-${c.id}`,
          group: 'Customers',
          title: `${c.code} — ${c.companyName}`,
          subtitle: `${c.contactPerson} · ${c.city}`,
          meta: c.status,
          module: 'sales',
          icon: TrendingUp,
        });
      }
    }

    for (const v of vendors) {
      if (
        v.code.toLowerCase().includes(q) ||
        v.companyName.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q)
      ) {
        results.push({
          id: `vend-${v.id}`,
          group: 'Vendors',
          title: `${v.code} — ${v.companyName}`,
          subtitle: `${v.category} · ${v.contactPerson}`,
          meta: v.status,
          module: 'purchasing',
          icon: ShoppingCart,
        });
      }
    }

    for (const inv of inventory) {
      if (
        inv.sku.toLowerCase().includes(q) ||
        inv.itemName.toLowerCase().includes(q) ||
        inv.warehouseBin.toLowerCase().includes(q)
      ) {
        results.push({
          id: `inv-${inv.id}`,
          group: 'Inventory',
          title: `${inv.sku} — ${inv.itemName}`,
          subtitle: `Bin ${inv.warehouseBin} · ${inv.onHandQty} ${inv.uom} on hand`,
          meta: inv.status,
          module: 'logistics',
          icon: Warehouse,
        });
      }
    }

    for (const f of invoices) {
      if (
        f.invoiceNumber.toLowerCase().includes(q) ||
        f.customerName.toLowerCase().includes(q) ||
        f.salesOrderNumber.toLowerCase().includes(q)
      ) {
        results.push({
          id: `fin-${f.id}`,
          group: 'Invoices',
          title: `${f.invoiceNumber} — ${f.customerName}`,
          subtitle: `SO ${f.salesOrderNumber} · Due ${f.dueDate}`,
          meta: `${formatCurrency(f.totalAmount)} · ${f.status}`,
          module: 'finance',
          icon: Landmark,
        });
      }
    }

    return results
      .filter((item) => {
        if (item.module === 'kastam') return isModuleEnabled('logistics');
        return GATED_MODULES.has(item.module)
          ? isModuleEnabled(item.module as CompanyModuleKey)
          : true;
      })
      .slice(0, 18);
  }, [
    query,
    availableModuleCommands,
    isModuleEnabled,
    salesOrders,
    workOrders,
    purchaseOrders,
    materialPrices,
    customers,
    vendors,
    boms,
    inventory,
    invoices,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleSelect = (item: CommandItem) => {
    onNavigate(item.module);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(allItems.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && allItems[selectedIndex]) {
      e.preventDefault();
      handleSelect(allItems[selectedIndex]);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-900/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick search"
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module or search SO, WO, PO, SKU, BOM, customer, vendor..."
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
          />
          <kbd className="text-[11px] font-mono text-slate-400 border border-slate-200 rounded px-1.5 py-0.5 shrink-0">
            Esc
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto py-2">
          {allItems.length === 0 ? (
            <div className="py-10 px-6 text-center text-xs text-slate-500">
              No modules or records match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {allItems.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === selectedIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                        active ? 'bg-slate-50' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-blue-50 text-[#1D4ED8]'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-medium text-slate-900 truncate">
                              {item.title}
                            </span>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {item.group}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.meta && (
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {item.meta}
                          </span>
                        )}
                        <ArrowRight
                          className={`w-3.5 h-3.5 transition-opacity ${
                            active ? 'text-[#1D4ED8] opacity-100' : 'opacity-0'
                          }`}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>Use ↑ ↓ to navigate, Enter to open</span>
          <span className="font-mono">{allItems.length} result{allItems.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );
}
