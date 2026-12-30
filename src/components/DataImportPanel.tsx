import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { formatUserFriendlyError } from '../firebase/errors';
import {
  downloadImportTemplate,
  getImportDataset,
  IMPORT_DATASETS,
  parseImportFile,
  validateImportRows,
  type ImportDatasetKey,
} from '../utils/dataImport';
import {
  buildBomComponentsArray,
  downloadMultiLevelBomTemplate,
  MULTILEVEL_BOM_COLUMNS,
  planMultiLevelBomImport,
} from '../utils/multiLevelBomImport';
import { btnPrimary, btnSecondary, Field, inputCls, Modal } from './ui/Primitives';

export type ExtendedImportKey = ImportDatasetKey | 'multiLevelBom';

interface DataImportContentProps {
  defaultDataset?: ExtendedImportKey;
  lockDataset?: boolean;
  onDone?: () => void;
}

export function DataImportPanel({
  defaultDataset = 'materials',
  lockDataset = false,
  onDone,
}: DataImportContentProps) {
  const {
    boms,
    vendors,
    customers,
    inventory,
    workCenters,
    financeTerms,
    activeCompany,
    activeDivisions,
    isRealAdmin,
    previewRole,
    canManageMaster,
    createRecord,
    updateRecord,
    notify,
  } = useErp();
  const isApprover = isRealAdmin && !previewRole;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const availableDatasets = useMemo(
    () => IMPORT_DATASETS.filter((d) => isRealAdmin || canManageMaster(d.permissionKey)),
    [isRealAdmin, canManageMaster],
  );

  const initialKey = useMemo<ExtendedImportKey>(() => {
    if (lockDataset) return defaultDataset;
    if (defaultDataset === 'multiLevelBom' && (isRealAdmin || canManageMaster('boms'))) {
      return 'multiLevelBom';
    }
    if (availableDatasets.some((d) => d.key === defaultDataset)) return defaultDataset;
    return availableDatasets[0]?.key || defaultDataset;
  }, [availableDatasets, defaultDataset, lockDataset, isRealAdmin, canManageMaster]);

  const [datasetKey, setDatasetKey] = useState<ExtendedImportKey>(initialKey);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: string[];
  } | null>(null);

  const isMultiLevel = datasetKey === 'multiLevelBom';
  const canEditBoms = isRealAdmin || canManageMaster('boms');
  const spec = getImportDataset(isMultiLevel ? 'finishedGoods' : datasetKey);
  const canImportSelected = isMultiLevel ? canEditBoms : isRealAdmin || canManageMaster(spec.permissionKey);
  const defaultDivision = activeDivisions[0] || 'CNC Machining';
  const defaultCurrency = activeCompany?.currency || 'USD';

  const validatedRows = useMemo(
    () =>
      isMultiLevel || rawRows.length === 0
        ? []
        : validateImportRows({
            datasetKey,
            rawRows,
            duplicateMode,
            activeDivisions,
            defaultCurrency,
            isApprover,
            boms,
            vendors,
            customers,
            inventory,
            workCenters,
            financeTerms,
          }),
    [
      isMultiLevel,
      datasetKey,
      rawRows,
      duplicateMode,
      activeDivisions,
      defaultCurrency,
      isApprover,
      boms,
      vendors,
      customers,
      inventory,
      workCenters,
      financeTerms,
    ],
  );

  const bomPlan = useMemo(
    () =>
      !isMultiLevel || rawRows.length === 0
        ? null
        : planMultiLevelBomImport({
            rawRows,
            existingBoms: boms,
            activeDivisions,
            duplicateMode,
          }),
    [isMultiLevel, rawRows, boms, activeDivisions, duplicateMode],
  );

  const counts = useMemo(() => {
    const create = validatedRows.filter((r) => r.status === 'create').length;
    const update = validatedRows.filter((r) => r.status === 'update').length;
    const skip = validatedRows.filter((r) => r.status === 'skip').length;
    const error = validatedRows.filter((r) => r.status === 'error').length;
    return { create, update, skip, error, actionable: create + update };
  }, [validatedRows]);

  const resetFile = () => {
    setFileName('');
    setRawRows([]);
    setSummary(null);
    setProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setParsing(true);
    setSummary(null);
    try {
      const parsed = await parseImportFile(file);
      if (parsed.length === 0) {
        notify('error', 'No data rows found in the selected file.');
        resetFile();
        return;
      }
      if (parsed.length > 500) {
        notify('error', `File has ${parsed.length} rows. Please split into batches of 500 rows or fewer.`);
        resetFile();
        return;
      }
      setFileName(file.name);
      setRawRows(parsed);
    } catch (err) {
      notify('error', `Could not read file: ${formatUserFriendlyError(err)}`);
      resetFile();
    } finally {
      setParsing(false);
    }
  };

  const runImport = async () => {
    const toProcess = validatedRows.filter(
      (r) => (r.status === 'create' || r.status === 'update') && r.payload,
    );
    if (toProcess.length === 0) {
      notify('error', 'No valid rows ready to import.');
      return;
    }

    setImporting(true);
    setSummary(null);
    setProgress({ done: 0, total: toProcess.length });

    let created = 0;
    let updated = 0;
    let failed = 0;
    const errors: string[] = [];

    for (let i = 0; i < toProcess.length; i += 1) {
      const row = toProcess[i];
      try {
        if (row.status === 'update' && row.existingId) {
          const updatePayload = { ...row.payload! };
          if (spec.collection === 'vendors' || spec.collection === 'customers') {
            delete updatePayload.approvalStatus;
          }
          await updateRecord(spec.collection, row.existingId, updatePayload);
          updated += 1;
        } else {
          const prefix =
            spec.collection === 'boms'
              ? 'bom'
              : spec.collection === 'vendors'
                ? 'ven'
                : spec.collection === 'customers'
                  ? 'cus'
                  : spec.collection === 'inventory'
                    ? 'inv'
                    : spec.collection === 'workCenters'
                      ? 'wc'
                      : 'ft';
          await createRecord(spec.collection, generateDocId(prefix), row.payload!);
          created += 1;
        }
      } catch (err) {
        failed += 1;
        errors.push(`Row ${row.rowNum} (${row.uniqueCode}): ${formatUserFriendlyError(err)}`);
      }
      setProgress({ done: i + 1, total: toProcess.length });
    }

    const skipped = counts.skip + counts.error;
    setSummary({ created, updated, skipped, failed, errors });
    setImporting(false);
    if (failed === 0) {
      notify(
        'success',
        `Imported ${spec.label}: ${created} created${updated ? `, ${updated} updated` : ''}${skipped ? `, ${skipped} skipped` : ''}.`,
      );
      onDone?.();
    } else {
      notify(
        'error',
        `Finished with ${failed} error${failed === 1 ? '' : 's'}. Created ${created}, updated ${updated}.`,
      );
    }
  };

  const runMultiLevelImport = async () => {
    if (!bomPlan || bomPlan.errors.length > 0) {
      notify('error', 'Fix validation errors before importing the multi-level BOM.');
      return;
    }
    const actionable = bomPlan.actions.filter((a) => a.action === 'create' || a.action === 'update');
    if (actionable.length === 0) {
      notify('info', 'All items in this BOM already exist and were skipped.');
      return;
    }

    setImporting(true);
    setSummary(null);
    setProgress({ done: 0, total: actionable.length });

    // Pre-assign Firestore IDs for all items so childBomId links are exact in a single pass
    const idByCodeLower = new Map<string, string>();
    for (const b of boms) {
      idByCodeLower.set(b.itemCode.trim().toLowerCase(), b.id);
    }
    for (const act of bomPlan.actions) {
      const k = act.itemCode.trim().toLowerCase();
      if (act.action === 'create') {
        idByCodeLower.set(k, generateDocId('bom'));
      } else if (act.existingId) {
        idByCodeLower.set(k, act.existingId);
      }
    }

    let created = 0;
    let updated = 0;
    let failed = 0;
    const errors: string[] = [];

    for (let i = 0; i < actionable.length; i += 1) {
      const act = actionable[i];
      const docId = idByCodeLower.get(act.itemCode.trim().toLowerCase()) || generateDocId('bom');
      try {
        const components = act.isParent ? buildBomComponentsArray(act, idByCodeLower) : [];
        if (act.action === 'create') {
          await createRecord('boms', docId, {
            ...act.payload,
            components,
            componentsCount: components.length,
          });
          created += 1;
        } else if (act.action === 'update' && act.existingId) {
          const updatePayload: Record<string, unknown> = {
            components,
            componentsCount: components.length,
          };
          if (Number(act.payload.sellingPrice) > 0) {
            updatePayload.sellingPrice = act.payload.sellingPrice;
          }
          await updateRecord('boms', act.existingId, updatePayload);
          updated += 1;
        }
      } catch (err) {
        failed += 1;
        errors.push(`${act.itemCode}: ${formatUserFriendlyError(err)}`);
      }
      setProgress({ done: i + 1, total: actionable.length });
    }

    const skipped = bomPlan.stats.skipCount;
    setSummary({ created, updated, skipped, failed, errors });
    setImporting(false);
    if (failed === 0) {
      notify(
        'success',
        `Imported Multi-Level BOM: ${created} created${updated ? `, ${updated} updated` : ''}${skipped ? `, ${skipped} existing linked` : ''}.`,
      );
      onDone?.();
    } else {
      notify(
        'error',
        `Finished with ${failed} error${failed === 1 ? '' : 's'}. Created ${created}, updated ${updated}.`,
      );
    }
  };

  if (!canImportSelected && availableDatasets.length === 0) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-xs text-amber-900">
        You do not have master data edit permissions to import records. Ask an Admin to grant access to the registry you want to import.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        {!lockDataset && (
          <div className="md:col-span-5">
            <Field label="Data Type to Import">
              <select
                value={datasetKey}
                onChange={(e) => {
                  setDatasetKey(e.target.value as ExtendedImportKey);
                  resetFile();
                }}
                disabled={importing}
                className={inputCls}
              >
                {canEditBoms && (
                  <option value="multiLevelBom">
                    Finished Goods &amp; Multi-Level BOM (Hierarchy)
                  </option>
                )}
                {availableDatasets.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <div className={lockDataset ? 'md:col-span-5' : 'md:col-span-3'}>
          <Field label={isMultiLevel ? 'If Parent Item Exists' : 'If Code Already Exists'}>
            <select
              value={duplicateMode}
              onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'update')}
              disabled={importing}
              className={inputCls}
            >
              <option value="skip">{isMultiLevel ? 'Keep existing BOM' : 'Skip existing rows'}</option>
              <option value="update">{isMultiLevel ? 'Replace BOM components' : 'Update existing rows'}</option>
            </select>
          </Field>
        </div>
        <div className={`${lockDataset ? 'md:col-span-7' : 'md:col-span-4'} flex flex-wrap items-center gap-2 md:justify-end`}>
          <button
            type="button"
            onClick={() =>
              isMultiLevel
                ? downloadMultiLevelBomTemplate('xlsx', defaultDivision)
                : downloadImportTemplate(datasetKey, 'xlsx', defaultDivision, defaultCurrency)
            }
            className={btnSecondary}
          >
            <Download className="w-3.5 h-3.5" />
            Excel Template (.xlsx)
          </button>
          <button
            type="button"
            onClick={() =>
              isMultiLevel
                ? downloadMultiLevelBomTemplate('csv', defaultDivision)
                : downloadImportTemplate(datasetKey, 'csv', defaultDivision, defaultCurrency)
            }
            className={btnSecondary}
          >
            <Download className="w-3.5 h-3.5" />
            CSV Template
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-600">
        {isMultiLevel
          ? 'Upload Finished Goods together with Sub-Assemblies, Fabricated Parts, Purchased Components, and Raw Materials in one parent-child file. Multi-level links (Level 1 → Level 2 → Level 3+) are created and circular references are blocked automatically.'
          : spec.description}
      </p>

      {/* Column Guide */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
        <p className="text-[11px] font-semibold text-slate-700 mb-1.5">
          Expected Columns (
          {(isMultiLevel ? MULTILEVEL_BOM_COLUMNS : spec.columns)
            .filter((c) => c.required)
            .map((c) => c.label)
            .join(', ')}{' '}
          required; other columns use smart defaults)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {(isMultiLevel ? MULTILEVEL_BOM_COLUMNS : spec.columns).map((c) => (
            <span
              key={c.key}
              title={c.hint}
              className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                c.required
                  ? 'bg-blue-50 text-blue-800 border border-blue-200 font-semibold'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {c.label}
              {c.required ? ' *' : ''}
            </span>
          ))}
        </div>
      </div>

      {/* File Upload Dropzone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleFileChange(e.dataTransfer.files?.[0]);
        }}
        className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-white hover:border-[#1D4ED8] transition-colors"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => void handleFileChange(e.target.files?.[0])}
          className="hidden"
        />
        <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-900">
          {fileName ? `Loaded: ${fileName}` : 'Upload Excel (.xlsx, .xls) or CSV file'}
        </p>
        <p className="text-xs text-slate-500 mt-0.5">
          Max 500 rows per batch. Matching is checked by <span className="font-mono">{spec.uniqueFieldLabel}</span> before saving.
        </p>
        <div className="flex items-center justify-center gap-2 mt-3">
          <button
            type="button"
            disabled={parsing || importing}
            onClick={() => fileInputRef.current?.click()}
            className={btnPrimary}
          >
            <Upload className="w-3.5 h-3.5" />
            {parsing ? 'Reading file...' : fileName ? 'Choose Different File' : 'Select File'}
          </button>
          {fileName && !importing && (
            <button type="button" onClick={resetFile} className={btnSecondary}>
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Progress */}
      {progress && importing && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-xs text-blue-900">
          <div className="flex items-center justify-between mb-1.5 font-medium">
            <span>Importing {spec.label}...</span>
            <span className="font-mono tabular-nums">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#1D4ED8] transition-all"
              style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Summary */}
      {summary && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs space-y-1.5 ${
            summary.failed > 0
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {summary.failed > 0 ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>
              Import complete: {summary.created} created · {summary.updated} updated ·{' '}
              {summary.skipped} skipped · {summary.failed} failed
            </span>
          </div>
          {summary.errors.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              {summary.errors.slice(0, 10).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
              {summary.errors.length > 10 && (
                <li>...and {summary.errors.length - 10} more error(s).</li>
              )}
            </ul>
          )}
        </div>
      )}

      {/* Multi-Level BOM Preview */}
      {isMultiLevel && bomPlan && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
            <div className="text-xs text-slate-700">
              BOM Plan ({bomPlan.stats.linkCount} links across {bomPlan.stats.rootCount} root{' '}
              {bomPlan.stats.rootCount === 1 ? 'product' : 'products'}):{' '}
              <strong className="text-emerald-700">{bomPlan.stats.createCount} new items</strong>
              {' · '}
              <strong className="text-blue-700">{bomPlan.stats.updateCount} updated parents</strong>
              {' · '}
              <strong className="text-slate-600">{bomPlan.stats.skipCount} existing linked</strong>
              {bomPlan.errors.length > 0 && (
                <>
                  {' · '}
                  <strong className="text-red-700">{bomPlan.errors.length} error(s)</strong>
                </>
              )}
            </div>
            <button
              type="button"
              disabled={
                importing ||
                bomPlan.errors.length > 0 ||
                bomPlan.stats.createCount + bomPlan.stats.updateCount === 0
              }
              onClick={() => void runMultiLevelImport()}
              className={btnPrimary}
            >
              <Upload className="w-3.5 h-3.5" />
              {importing
                ? 'Importing BOM...'
                : `Import ${bomPlan.stats.createCount + bomPlan.stats.updateCount} BOM Item(s)`}
            </button>
          </div>
          {bomPlan.errors.length > 0 && (
            <div className="px-4 py-3 bg-red-50 border-b border-red-200 text-xs text-red-900 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Please fix these issues before importing:
              </p>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                {bomPlan.errors.slice(0, 15).map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
                {bomPlan.errors.length > 15 && (
                  <li>...and {bomPlan.errors.length - 15} more error(s).</li>
                )}
              </ul>
            </div>
          )}
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white border-b border-slate-200 text-[11px] font-medium text-slate-500">
                <tr>
                  <th className="py-2 px-3">Hierarchy / Item Code</th>
                  <th className="py-2 px-3">Name</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3 text-right">Qty Per</th>
                  <th className="py-2 px-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bomPlan.previewTree.map((node) => (
                  <tr key={node.key} className={node.level === 0 ? 'bg-slate-50/70' : ''}>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">
                      <span
                        className="inline-block"
                        style={{ paddingLeft: `${node.level * 18}px` }}
                      >
                        <span className="text-[10px] text-slate-400 mr-1.5">L{node.level}</span>
                        <span className={node.level === 0 ? 'font-semibold text-slate-900' : 'text-slate-800'}>
                          {node.itemCode}
                        </span>
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-700 truncate max-w-[260px]">
                      {node.itemName}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                      {node.itemType}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                      {node.qtyPer !== undefined ? `${node.qtyPer} ${node.uom || ''}` : 'Root'}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-medium text-[11px]">
                      {node.action === 'create' && <span className="text-emerald-700">New</span>}
                      {node.action === 'update' && <span className="text-blue-700">Update BOM</span>}
                      {(node.action === 'skip' || node.action === 'link') && (
                        <span className="text-slate-500">Link Existing</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Preview Table */}
      {!isMultiLevel && validatedRows.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
            <div className="text-xs text-slate-700">
              Preview ({validatedRows.length} rows):{' '}
              <strong className="text-emerald-700">{counts.create} new</strong>
              {' · '}
              <strong className="text-blue-700">{counts.update} update</strong>
              {' · '}
              <strong className="text-slate-600">{counts.skip} skip</strong>
              {counts.error > 0 && (
                <>
                  {' · '}
                  <strong className="text-red-700">{counts.error} error</strong>
                </>
              )}
            </div>
            <button
              type="button"
              disabled={importing || counts.actionable === 0}
              onClick={() => void runImport()}
              className={btnPrimary}
            >
              <Upload className="w-3.5 h-3.5" />
              {importing
                ? 'Importing...'
                : `Import ${counts.actionable} Row${counts.actionable === 1 ? '' : 's'}`}
            </button>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white border-b border-slate-200 text-[11px] font-medium text-slate-500">
                <tr>
                  <th className="py-2 px-3 w-14">Row</th>
                  <th className="py-2 px-3">{spec.uniqueFieldLabel}</th>
                  <th className="py-2 px-3">Name / Description</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {validatedRows.slice(0, 100).map((r) => (
                  <tr key={r.rowNum} className={r.status === 'error' ? 'bg-red-50/50' : ''}>
                    <td className="py-2 px-3 font-mono text-slate-400">{r.rowNum}</td>
                    <td className="py-2 px-3 font-mono font-medium text-slate-900">{r.uniqueCode}</td>
                    <td className="py-2 px-3 text-slate-700 truncate max-w-[260px]">{r.label || '—'}</td>
                    <td className="py-2 px-3 whitespace-nowrap font-medium">
                      {r.status === 'create' && <span className="text-emerald-700">New</span>}
                      {r.status === 'update' && <span className="text-blue-700">Update</span>}
                      {r.status === 'skip' && <span className="text-slate-500">Skip</span>}
                      {r.status === 'error' && <span className="text-red-700">Error</span>}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-slate-600">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {validatedRows.length > 100 && (
            <div className="px-4 py-2 text-[11px] text-slate-500 border-t border-slate-100 bg-slate-50">
              Showing first 100 of {validatedRows.length} rows. All valid rows will be imported.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function DataImportModal({
  open,
  defaultDataset,
  lockDataset = false,
  title,
  onClose,
}: {
  open: boolean;
  defaultDataset: ExtendedImportKey;
  lockDataset?: boolean;
  title?: string;
  onClose: () => void;
}) {
  const spec = getImportDataset(defaultDataset === 'multiLevelBom' ? 'finishedGoods' : defaultDataset);
  return (
    <Modal
      open={open}
      maxWidth="max-w-5xl"
      title={
        title ||
        (defaultDataset === 'multiLevelBom'
          ? 'Import Finished Goods & Multi-Level BOM'
          : `Import ${spec.label}`)
      }
      subtitle="Download a template, fill it in Excel or CSV, preview validation, and import directly."
      onClose={onClose}
    >
      <DataImportPanel defaultDataset={defaultDataset} lockDataset={lockDataset} />
    </Modal>
  );
}
