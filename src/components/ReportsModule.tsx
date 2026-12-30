import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Columns3,
  Download,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  buildReportRows,
  exportReportCsv,
  exportReportExcel,
  REPORT_DATASETS,
  type ReportColumnDef,
  type ReportDatasetKey,
  type ReportRow,
} from '../utils/reportDefinitions';
import { btnPrimary, btnSecondary, EmptyState, formatCurrency, inputCls } from './ui/Primitives';

interface SavedReportTemplate {
  id: string;
  name: string;
  datasetKey: ReportDatasetKey;
  visibleColumns: string[];
  sortBy: string;
  sortDir: 'asc' | 'desc';
  groupBy: string;
  showTotals: boolean;
  statusFilter: string;
  divisionFilter: string;
}

export function ReportsModule() {
  const {
    user,
    activeCompany,
    activeCompanyId,
    activeDivisions,
    isRealAdmin,
    previewRole,
    securitySettings,
    canManage,
    canManageMaster,
    canExportCsv,
    hasAnyMasterAccess,
    isModuleEnabled,
    salesOrders,
    customers,
    purchaseRequisitions,
    purchaseOrders,
    vendors,
    materialPrices,
    boms,
    workOrders,
    workCenters,
    shifts,
    inventory,
    shipments,
    customsDeclarations,
    invoices,
    financeTerms,
    auditLogs,
    notify,
  } = useErp();

  const defaultCurrency = activeCompany?.currency || 'USD';
  const showAdminAccess = isRealAdmin && !previewRole;

  const canSeeAllPrs =
    showAdminAccess || canManage('planning_head') || canManage('purchasing_head');

  const allowedDatasets = useMemo(() => {
    const canSales = isModuleEnabled('sales') && canManage('sales_head');
    const canCustomers = isModuleEnabled('sales') && canManageMaster('customers');
    const canPurchasing = isModuleEnabled('purchasing') && canManage('purchasing_head');
    const canVendors = isModuleEnabled('purchasing') && canManageMaster('vendors');
    const canEngineering =
      isModuleEnabled('engineering') && (canManage('engineering_head') || canManageMaster('boms'));
    const canPlanning = isModuleEnabled('planning') && canManage('planning_head');
    const canWorkCenters = isModuleEnabled('planning') && canManageMaster('workCenters');
    const canProduction = isModuleEnabled('production') && canManage('production_head');
    const canShifts = isModuleEnabled('production') && canManageMaster('shifts');
    const canLogistics = isModuleEnabled('logistics') && canManage('logistics_head');
    const canInventory = isModuleEnabled('logistics') && canManageMaster('inventory');
    const canKastam =
      isModuleEnabled('logistics') && (canManage('logistics_head') || canManage('finance_head'));
    const canFinance = isModuleEnabled('finance') && canManage('finance_head');
    const canTerms = isModuleEnabled('finance') && canManageMaster('financeTerms');
    const canAudit =
      showAdminAccess || (hasAnyMasterAccess && !securitySettings.restrictAuditLogsToAdmins);

    const allowed = new Set<ReportDatasetKey>(['purchaseRequisitions', 'prLines']);
    if (canSales) allowed.add('salesOrders');
    if (canCustomers) allowed.add('customers');
    if (canPurchasing) {
      allowed.add('purchaseOrders');
      allowed.add('poLines');
    }
    if (canVendors) {
      allowed.add('vendors');
      allowed.add('materialPrices');
    }
    if (canEngineering) allowed.add('itemsBoms');
    if (canPlanning || canProduction) allowed.add('workOrders');
    if (canWorkCenters) allowed.add('workCenters');
    if (canShifts) allowed.add('shifts');
    if (canInventory) allowed.add('inventory');
    if (canLogistics) allowed.add('shipments');
    if (canKastam) allowed.add('customs');
    if (canFinance) allowed.add('invoices');
    if (canTerms) allowed.add('financeTerms');
    if (canAudit) allowed.add('auditLogs');

    return REPORT_DATASETS.filter((d) => allowed.has(d.key));
  }, [
    isModuleEnabled,
    canManage,
    canManageMaster,
    showAdminAccess,
    hasAnyMasterAccess,
    securitySettings.restrictAuditLogsToAdmins,
  ]);

  const storageKey = `forgeline_report_templates_${user?.uid || 'anon'}_${activeCompanyId || 'default'}`;

  const [savedTemplates, setSavedTemplates] = useState<SavedReportTemplate[]>([]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setSavedTemplates(raw ? (JSON.parse(raw) as SavedReportTemplate[]) : []);
    } catch {
      setSavedTemplates([]);
    }
  }, [storageKey]);

  const persistTemplates = (next: SavedReportTemplate[]) => {
    setSavedTemplates(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const [datasetKey, setDatasetKey] = useState<ReportDatasetKey>(
    () => allowedDatasets[0]?.key || 'purchaseRequisitions',
  );
  useEffect(() => {
    if (!allowedDatasets.some((d) => d.key === datasetKey) && allowedDatasets[0]) {
      setDatasetKey(allowedDatasets[0].key);
    }
  }, [allowedDatasets, datasetKey]);

  const dataset = useMemo(
    () => allowedDatasets.find((d) => d.key === datasetKey) || allowedDatasets[0],
    [allowedDatasets, datasetKey],
  );

  const [reportTitle, setReportTitle] = useState(dataset?.label || 'Custom Report');
  const [visibleColKeys, setVisibleColKeys] = useState<string[]>(() =>
    dataset ? dataset.columns.filter((c) => c.defaultVisible).map((c) => c.key) : [],
  );
  const [showColPicker, setShowColPicker] = useState(false);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [divisionFilter, setDivisionFilter] = useState('All');
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [groupBy, setGroupBy] = useState('');
  const [showTotals, setShowTotals] = useState(true);
  const [templateName, setTemplateName] = useState('');

  const selectDataset = (nextKey: ReportDatasetKey) => {
    const def = allowedDatasets.find((d) => d.key === nextKey);
    if (!def) return;
    setDatasetKey(nextKey);
    setReportTitle(def.label);
    setVisibleColKeys(def.columns.filter((c) => c.defaultVisible).map((c) => c.key));
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setStatusFilter('All');
    setDivisionFilter('All');
    setSortBy('');
    setSortDir('asc');
    setGroupBy('');
  };

  const rawRows = useMemo(
    () =>
      dataset
        ? buildReportRows(dataset.key, {
            salesOrders,
            customers,
            purchaseRequisitions,
            purchaseOrders,
            vendors,
            materialPrices,
            boms,
            workOrders,
            workCenters,
            shifts,
            inventory,
            shipments,
            customsDeclarations,
            invoices,
            financeTerms,
            auditLogs,
            defaultCurrency,
            currentUid: user?.uid,
            canSeeAllPrs,
          })
        : [],
    [
      dataset,
      salesOrders,
      customers,
      purchaseRequisitions,
      purchaseOrders,
      vendors,
      materialPrices,
      boms,
      workOrders,
      workCenters,
      shifts,
      inventory,
      shipments,
      customsDeclarations,
      invoices,
      financeTerms,
      auditLogs,
      defaultCurrency,
      user?.uid,
      canSeeAllPrs,
    ],
  );

  const statusOptions = useMemo(() => {
    if (!dataset?.statusField) return [];
    const set = new Set<string>();
    for (const r of rawRows) {
      const val = String(r[dataset.statusField] ?? '').trim();
      if (val) set.add(val);
    }
    return Array.from(set).sort();
  }, [dataset, rawRows]);

  const divisionOptions = useMemo(() => {
    if (!dataset?.divisionField) return [];
    const set = new Set<string>(activeDivisions);
    for (const r of rawRows) {
      const val = String(r[dataset.divisionField] ?? '').trim();
      if (val) set.add(val);
    }
    return Array.from(set).sort();
  }, [dataset, rawRows, activeDivisions]);

  const activeColumns = useMemo<ReportColumnDef[]>(() => {
    if (!dataset) return [];
    const colMap = new Map(dataset.columns.map((c) => [c.key, c]));
    return visibleColKeys
      .map((k) => colMap.get(k))
      .filter((c): c is ReportColumnDef => Boolean(c));
  }, [dataset, visibleColKeys]);

  const filteredRows = useMemo(() => {
    if (!dataset) return [];
    const q = search.trim().toLowerCase();
    const list = rawRows.filter((r) => {
      if (dataset.statusField && statusFilter !== 'All') {
        if (String(r[dataset.statusField] ?? '') !== statusFilter) return false;
      }
      if (dataset.divisionField && divisionFilter !== 'All') {
        if (String(r[dataset.divisionField] ?? '') !== divisionFilter) return false;
      }
      if (dataset.dateField && (dateFrom || dateTo)) {
        const d = String(r[dataset.dateField] ?? '').slice(0, 10);
        if (dateFrom && (!d || d < dateFrom)) return false;
        if (dateTo && (!d || d > dateTo)) return false;
      }
      if (q) {
        const hit = Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    if (sortBy) {
      const col = dataset.columns.find((c) => c.key === sortBy);
      list.sort((a, b) => {
        const va = a[sortBy];
        const vb = b[sortBy];
        const cmp =
          col && (col.type === 'number' || col.type === 'currency')
            ? (Number(va) || 0) - (Number(vb) || 0)
            : String(va ?? '').localeCompare(String(vb ?? ''));
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return list;
  }, [dataset, rawRows, search, statusFilter, divisionFilter, dateFrom, dateTo, sortBy, sortDir]);

  const groupedData = useMemo(() => {
    if (!groupBy) return null;
    const groups = new Map<string, ReportRow[]>();
    for (const r of filteredRows) {
      const key = String(r[groupBy] ?? '').trim() || '(Blank)';
      const bucket = groups.get(key) || [];
      bucket.push(r);
      groups.set(key, bucket);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredRows, groupBy]);

  const totalsByCol = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of activeColumns) {
      if (c.summable) {
        out[c.key] =
          Math.round(filteredRows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0) * 100) / 100;
      }
    }
    return out;
  }, [activeColumns, filteredRows]);

  const groupedDatasets = useMemo(() => {
    const map = new Map<string, typeof allowedDatasets>();
    for (const d of allowedDatasets) {
      const list = map.get(d.group) || [];
      list.push(d);
      map.set(d.group, list);
    }
    return Array.from(map.entries());
  }, [allowedDatasets]);

  const toggleColumn = (colKey: string) => {
    setVisibleColKeys((prev) =>
      prev.includes(colKey)
        ? prev.length > 1
          ? prev.filter((k) => k !== colKey)
          : prev
        : [...prev, colKey],
    );
  };

  const moveColumn = (colKey: string, dir: -1 | 1) => {
    setVisibleColKeys((prev) => {
      const idx = prev.indexOf(colKey);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleSortHeader = (colKey: string) => {
    if (sortBy === colKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(colKey);
      setSortDir('asc');
    }
  };

  const handleSaveTemplate = () => {
    const name = templateName.trim();
    if (!name || !dataset) {
      notify('error', 'Enter a name for your custom report template.');
      return;
    }
    const nextTpl: SavedReportTemplate = {
      id: `tpl_${Date.now()}`,
      name,
      datasetKey: dataset.key,
      visibleColumns: visibleColKeys,
      sortBy,
      sortDir,
      groupBy,
      showTotals,
      statusFilter,
      divisionFilter,
    };
    persistTemplates([nextTpl, ...savedTemplates.filter((t) => t.name !== name)]);
    setTemplateName('');
    notify('success', `Saved report template "${name}".`);
  };

  const loadTemplate = (tpl: SavedReportTemplate) => {
    const def = allowedDatasets.find((d) => d.key === tpl.datasetKey);
    if (!def) {
      notify('error', 'You do not have access to that report source.');
      return;
    }
    setDatasetKey(tpl.datasetKey);
    setReportTitle(tpl.name);
    setVisibleColKeys(tpl.visibleColumns.filter((k) => def.columns.some((c) => c.key === k)));
    setSortBy(tpl.sortBy);
    setSortDir(tpl.sortDir);
    setGroupBy(tpl.groupBy);
    setShowTotals(tpl.showTotals);
    setStatusFilter(tpl.statusFilter || 'All');
    setDivisionFilter(tpl.divisionFilter || 'All');
    notify('info', `Loaded "${tpl.name}".`);
  };

  const formatCell = (col: ReportColumnDef, row: ReportRow) => {
    const val = row[col.key];
    if (col.type === 'currency') {
      const rowCur = typeof row.currency === 'string' && row.currency ? row.currency : defaultCurrency;
      return formatCurrency(Number(val) || 0, rowCur);
    }
    if (col.type === 'number') {
      return (Number(val) || 0).toLocaleString();
    }
    return String(val ?? '—') || '—';
  };

  const renderTableRows = (rows: ReportRow[], groupLabel?: string) => (
    <>
      {groupLabel && (
        <tr className="bg-blue-50/70 border-y border-blue-100">
          <td
            colSpan={activeColumns.length}
            className="py-2 px-4 text-xs font-semibold text-[#1D4ED8]"
          >
            {groupLabel} ({rows.length} {rows.length === 1 ? 'row' : 'rows'})
          </td>
        </tr>
      )}
      {rows.map((row, idx) => (
        <tr key={idx} className="hover:bg-slate-50">
          {activeColumns.map((col) => (
            <td
              key={col.key}
              className={`py-2.5 px-4 text-xs whitespace-nowrap ${
                col.type === 'number' || col.type === 'currency'
                  ? 'text-right font-mono tabular-nums text-slate-900'
                  : col.type === 'date'
                    ? 'font-mono tabular-nums text-slate-600'
                    : 'text-slate-700 max-w-xs truncate'
              }`}
            >
              {formatCell(col, row)}
            </td>
          ))}
        </tr>
      ))}
      {groupLabel && showTotals && activeColumns.some((c) => c.summable) && (
        <tr className="bg-slate-50/80 border-b border-slate-200 font-semibold">
          {activeColumns.map((col, idx) => (
            <td
              key={col.key}
              className={`py-2 px-4 text-[11px] font-mono tabular-nums ${
                col.type === 'number' || col.type === 'currency'
                  ? 'text-right text-slate-900'
                  : 'text-slate-500'
              }`}
            >
              {idx === 0
                ? 'Subtotal'
                : col.summable
                  ? formatCell(
                      col,
                      {
                        [col.key]:
                          Math.round(
                            rows.reduce((s, r) => s + (Number(r[col.key]) || 0), 0) * 100,
                          ) / 100,
                        currency: defaultCurrency,
                      },
                    )
                  : ''}
            </td>
          ))}
        </tr>
      )}
    </>
  );

  if (!dataset) {
    return (
      <EmptyState
        title="No report sources available"
        description="Contact your administrator to grant access to ERP modules or master data."
      />
    );
  }

  const groupableCols = dataset.columns.filter((c) => c.groupable);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Customizable Reports
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Build, filter, group, sort, save, and export custom reports across every function you have access to.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowColPicker((v) => !v)}
            className={btnSecondary}
          >
            <Columns3 className="w-3.5 h-3.5" />
            Columns ({activeColumns.length})
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={btnSecondary}
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          {canExportCsv && (
            <>
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() => exportReportCsv(reportTitle, activeColumns, filteredRows)}
                className={btnSecondary}
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() =>
                  exportReportExcel(reportTitle, activeColumns, filteredRows, showTotals)
                }
                className={btnPrimary}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Controls Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 print:hidden">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Report Data Source
            </label>
            <select
              value={datasetKey}
              onChange={(e) => selectDataset(e.target.value as ReportDatasetKey)}
              className={inputCls}
            >
              {groupedDatasets.map(([grp, list]) => (
                <optgroup key={grp} label={grp}>
                  {list.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Custom Report Title
            </label>
            <input
              type="text"
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              placeholder="e.g. Monthly Open PO Report"
              className={inputCls}
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Search Across Rows
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by code, name, spec, vendor..."
                className={`${inputCls} pl-8`}
              />
            </div>
          </div>
        </div>

        {/* Dynamic Filters & Grouping */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          {dataset.statusField && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={inputCls}
              >
                <option value="All">All Statuses</option>
                {statusOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          )}
          {dataset.divisionField && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Division</label>
              <select
                value={divisionFilter}
                onChange={(e) => setDivisionFilter(e.target.value)}
                className={inputCls}
              >
                <option value="All">All Divisions</option>
                {divisionOptions.map((div) => (
                  <option key={div} value={div}>
                    {div}
                  </option>
                ))}
              </select>
            </div>
          )}
          {dataset.dateField && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className={inputCls}
                />
              </div>
            </>
          )}
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Group By</label>
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
              className={inputCls}
            >
              <option value="">No Grouping</option>
              {groupableCols.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showTotals}
              onChange={(e) => setShowTotals(e.target.checked)}
              className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
            />
            Show totals &amp; subtotals
          </label>
        </div>

        {/* Column Picker Drawer */}
        {showColPicker && (
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-900">
                Choose &amp; Reorder Columns
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleColKeys(dataset.columns.map((c) => c.key))}
                  className="text-xs text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setVisibleColKeys(dataset.columns.filter((c) => c.defaultVisible).map((c) => c.key))
                  }
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Default
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {dataset.columns.map((col) => {
                const idx = visibleColKeys.indexOf(col.key);
                const checked = idx !== -1;
                return (
                  <div
                    key={col.key}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                      checked ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleColumn(col.key)}
                        className="rounded border-slate-300 text-[#1D4ED8]"
                      />
                      <span className="truncate font-medium text-slate-800">{col.label}</span>
                    </label>
                    {checked && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <span className="text-[10px] font-mono text-slate-400 mr-1">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => moveColumn(col.key, -1)}
                          disabled={idx === 0}
                          className="p-0.5 text-slate-400 hover:text-slate-900 disabled:opacity-25 cursor-pointer"
                          title="Move earlier"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveColumn(col.key, 1)}
                          disabled={idx === visibleColKeys.length - 1}
                          className="p-0.5 text-slate-400 hover:text-slate-900 disabled:opacity-25 cursor-pointer"
                          title="Move later"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Saved Templates */}
        <div className="border-t border-slate-200 pt-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500">Saved Templates:</span>
            {savedTemplates.length === 0 ? (
              <span className="text-[11px] text-slate-400">None saved yet</span>
            ) : (
              savedTemplates
                .filter((t) => allowedDatasets.some((d) => d.key === t.datasetKey))
                .map((tpl) => (
                  <div
                    key={tpl.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => loadTemplate(tpl)}
                      className="font-medium text-slate-700 hover:text-[#1D4ED8] cursor-pointer"
                    >
                      {tpl.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => persistTemplates(savedTemplates.filter((t) => t.id !== tpl.id))}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      title="Delete template"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Save layout as..."
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-44"
            />
            <button
              type="button"
              onClick={handleSaveTemplate}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Save
            </button>
          </div>
        </div>
      </div>

      {/* Printable Report Header & Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print:border-0">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{reportTitle || dataset.label}</h2>
            <p className="text-[11px] text-slate-500">
              {activeCompany?.name || 'ForgeLine ERP'} · {dataset.description}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {filteredRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No records match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  {activeColumns.map((col) => (
                    <th
                      key={col.key}
                      onClick={() => handleSortHeader(col.key)}
                      className={`py-2.5 px-4 whitespace-nowrap cursor-pointer select-none hover:text-slate-900 ${
                        col.type === 'number' || col.type === 'currency' ? 'text-right' : ''
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        {col.label}
                        {sortBy === col.key &&
                          (sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#1D4ED8]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#1D4ED8]" />
                          ))}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {groupedData
                  ? groupedData.map(([grpName, rows]) => renderTableRows(rows, grpName))
                  : renderTableRows(filteredRows)}
              </tbody>
              {showTotals && (
                <tfoot>
                  <tr className="bg-slate-100 border-t-2 border-slate-300 font-semibold text-xs">
                    {activeColumns.map((col, idx) => (
                      <td
                        key={col.key}
                        className={`py-2.5 px-4 whitespace-nowrap font-mono tabular-nums ${
                          col.type === 'number' || col.type === 'currency'
                            ? 'text-right text-slate-900'
                            : 'text-slate-700'
                        }`}
                      >
                        {idx === 0
                          ? `TOTAL (${filteredRows.length})`
                          : col.summable
                            ? formatCell(col, {
                                [col.key]: totalsByCol[col.key] || 0,
                                currency: defaultCurrency,
                              })
                            : ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
