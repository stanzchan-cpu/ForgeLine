import React, { useMemo, useState } from 'react';
import { AlertTriangle, Hash, Pencil, Sparkles } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import type {
  DocumentDateFormat,
  DocumentResetPolicy,
  DocumentSeparator,
  DocumentSequenceType,
} from '../types/erp';
import {
  buildDefaultSequenceConfig,
  computeRawFormattedLength,
  DOCUMENT_DATE_FORMAT_OPTIONS,
  DOCUMENT_RESET_OPTIONS,
  DOCUMENT_SEPARATOR_OPTIONS,
  DOCUMENT_SEQUENCE_DEFS,
  DOCUMENT_SEQUENCE_MAP,
  formatDocumentNumber,
  sanitizeCodeToken,
  type DocumentSequenceMeta,
} from '../utils/documentNumbering';
import { formatUserFriendlyError } from '../firebase/errors';
import { btnPrimary, btnSecondary, Field, inputCls, Modal, StatusText } from './ui/Primitives';

interface SeqFormState {
  docType: DocumentSequenceType;
  alphaPrefix: string;
  prefix: string;
  separator: DocumentSeparator;
  dateFormat: DocumentDateFormat;
  padding: number;
  nextNumber: number;
  suffix: string;
  resetPolicy: DocumentResetPolicy;
  enabled: boolean;
}

export function DocumentNumberingTab() {
  const {
    activeCompany,
    documentSequences,
    isRealAdmin,
    previewRole,
    saveDocumentSequence,
    initializeDefaultSequences,
    notify,
  } = useErp();

  const canEdit = isRealAdmin && !previewRole;
  const companyKey = activeCompany?.id || 'default';

  const [initializing, setInitializing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingMeta, setEditingMeta] = useState<DocumentSequenceMeta | null>(null);
  const [form, setForm] = useState<SeqFormState>({
    docType: 'salesOrder',
    alphaPrefix: '',
    prefix: 'SO',
    separator: '-',
    dateFormat: 'YYYY',
    padding: 3,
    nextNumber: 101,
    suffix: '',
    resetPolicy: 'never',
    enabled: true,
  });

  const seqByType = useMemo(() => {
    const map = new Map<DocumentSequenceType, (typeof documentSequences)[number]>();
    for (const seq of documentSequences) {
      map.set(seq.docType, seq);
    }
    return map;
  }, [documentSequences]);

  const missingCount = DOCUMENT_SEQUENCE_DEFS.filter((d) => !seqByType.has(d.docType)).length;

  const openEditor = (meta: DocumentSequenceMeta) => {
    const existing = seqByType.get(meta.docType);
    const base = existing || buildDefaultSequenceConfig(meta.docType, companyKey);
    setEditingMeta(meta);
    setForm({
      docType: meta.docType,
      alphaPrefix: base.alphaPrefix,
      prefix: base.prefix,
      separator: base.separator,
      dateFormat: base.dateFormat,
      padding: base.padding,
      nextNumber: base.nextNumber,
      suffix: base.suffix,
      resetPolicy: base.resetPolicy,
      enabled: base.enabled,
    });
  };

  const handleInitAll = async () => {
    setInitializing(true);
    try {
      await initializeDefaultSequences();
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setInitializing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMeta) return;
    if (!form.prefix.trim() && !form.alphaPrefix.trim() && form.dateFormat === 'NONE') {
      notify('error', 'Enter a Prefix, Front Alphabet, or Date token so numbers are identifiable.');
      return;
    }
    setSaving(true);
    try {
      await saveDocumentSequence(form);
      setEditingMeta(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const previewConfig = editingMeta
    ? {
        docType: form.docType,
        alphaPrefix: form.alphaPrefix,
        prefix: form.prefix,
        separator: form.separator,
        dateFormat: form.dateFormat,
        padding: form.padding,
        nextNumber: form.nextNumber,
        suffix: form.suffix,
        resetPolicy: form.resetPolicy,
        lastPeriod:
          form.resetPolicy === 'yearly'
            ? String(new Date().getFullYear())
            : form.resetPolicy === 'monthly'
              ? `${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}`
              : '',
      }
    : null;

  const livePreview = previewConfig ? formatDocumentNumber(previewConfig) : '';
  const secondPreview = previewConfig
    ? formatDocumentNumber(previewConfig, Math.max(1, Number(form.nextNumber) || 1) + 1)
    : '';
  const rawLen = previewConfig ? computeRawFormattedLength(previewConfig) : 0;
  const tooLong = editingMeta ? rawLen > editingMeta.maxFieldLength : false;

  const groups: ('Transactions' | 'Master Registries')[] = ['Transactions', 'Master Registries'];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[#1D4ED8] shrink-0">
            <Hash className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Auto-Running Document Numbering — {activeCompany?.name || 'Default Company'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize front alphabet letters, prefixes, separators, date tokens, digit padding, and next running numbers. Configured sequences increment atomically on save so duplicate numbers cannot occur.
            </p>
          </div>
        </div>
        {canEdit && missingCount > 0 && (
          <button
            type="button"
            disabled={initializing}
            onClick={() => void handleInitAll()}
            className={`${btnPrimary} whitespace-nowrap shrink-0`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {initializing ? 'Initializing...' : `Initialize ${missingCount} Default${missingCount === 1 ? '' : 's'}`}
          </button>
        )}
      </div>

      {groups.map((groupName) => {
        const defs = DOCUMENT_SEQUENCE_DEFS.filter((d) => d.group === groupName);
        return (
          <div key={groupName} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">{groupName}</h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {defs.length} types
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Document Type</th>
                    <th className="py-2.5 px-3">Front Alpha</th>
                    <th className="py-2.5 px-3">Prefix</th>
                    <th className="py-2.5 px-3">Date / Reset</th>
                    <th className="py-2.5 px-3 text-right">Next #</th>
                    <th className="py-2.5 px-4">Live Next Preview</th>
                    <th className="py-2.5 px-3">Mode</th>
                    {canEdit && <th className="py-2.5 px-4 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {defs.map((meta) => {
                    const existing = seqByType.get(meta.docType);
                    const eff = existing || buildDefaultSequenceConfig(meta.docType, companyKey);
                    const nextPreview = formatDocumentNumber(eff);
                    const statusLabel = !existing
                      ? 'Not Initialized'
                      : eff.enabled
                        ? 'Active'
                        : 'Standby';
                    const resetLabel =
                      eff.resetPolicy === 'yearly'
                        ? 'Yearly reset'
                        : eff.resetPolicy === 'monthly'
                          ? 'Monthly reset'
                          : 'Continuous';
                    return (
                      <tr key={meta.docType} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{meta.label}</div>
                          <div className="text-[11px] text-slate-500">{meta.moduleLabel}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap">
                          {eff.alphaPrefix ? (
                            <span className="font-semibold text-[#1D4ED8]">{eff.alphaPrefix}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {eff.prefix || '—'}
                          {eff.suffix && (
                            <span className="text-slate-500"> · suffix {eff.suffix}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                          <div>{eff.dateFormat === 'NONE' ? 'No date' : eff.dateFormat}</div>
                          <div className="text-[11px] text-slate-400">{resetLabel}</div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                          {eff.nextNumber} ({eff.padding}d)
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {nextPreview}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {existing ? (
                            <StatusText status={eff.enabled ? 'Enabled' : 'Disabled'} />
                          ) : (
                            <span className="text-xs text-slate-400">{statusLabel}</span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditor(meta)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Configure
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
        );
      })}

      {/* Edit Sequence Modal */}
      <Modal
        open={Boolean(editingMeta)}
        title={editingMeta ? `Configure Numbering — ${editingMeta.label}` : ''}
        subtitle={
          editingMeta
            ? `Applies to ${activeCompany?.name || 'Default Company'} (${editingMeta.moduleLabel} module).`
            : ''
        }
        onClose={() => setEditingMeta(null)}
        maxWidth="max-w-2xl"
      >
        {editingMeta && (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            {/* Live Preview Banner */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Live Preview (Next 2 Numbers)</p>
                <p className="text-lg font-bold font-mono text-slate-900 mt-0.5 tracking-tight">
                  {livePreview || '—'}
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Then: {secondPreview || '—'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-500">Length</p>
                <p
                  className={`text-sm font-mono font-semibold tabular-nums ${
                    tooLong ? 'text-red-700' : 'text-slate-800'
                  }`}
                >
                  {rawLen} / {editingMeta.maxFieldLength} chars
                </p>
              </div>
            </div>

            {tooLong && (
              <div className="flex items-start gap-2 px-3 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This format exceeds the {editingMeta.maxFieldLength}-character limit and will be truncated. Shorten the prefix, alphabet tag, suffix, or padding.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Alphabet in Front (Optional)">
                <input
                  type="text"
                  maxLength={12}
                  value={form.alphaPrefix}
                  onChange={(e) =>
                    setForm({ ...form, alphaPrefix: sanitizeCodeToken(e.target.value, 12) })
                  }
                  placeholder="e.g. A, FL, MY, HQ"
                  className={`${inputCls} font-mono uppercase`}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Added before the prefix (e.g. <span className="font-mono">A-{form.prefix || 'DOC'}</span> or <span className="font-mono">A{form.prefix || 'DOC'}</span> with no separator).
                </p>
              </Field>
              <Field label="Document Prefix">
                <input
                  type="text"
                  maxLength={16}
                  value={form.prefix}
                  onChange={(e) =>
                    setForm({ ...form, prefix: sanitizeCodeToken(e.target.value, 16) })
                  }
                  placeholder="e.g. SO, WO, PO, INV"
                  className={`${inputCls} font-mono uppercase`}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Letters, digits, hyphen, slash, or underscore.
                </p>
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Separator">
                <select
                  value={form.separator}
                  onChange={(e) =>
                    setForm({ ...form, separator: e.target.value as DocumentSeparator })
                  }
                  className={inputCls}
                >
                  {DOCUMENT_SEPARATOR_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Date Token">
                <select
                  value={form.dateFormat}
                  onChange={(e) =>
                    setForm({ ...form, dateFormat: e.target.value as DocumentDateFormat })
                  }
                  className={inputCls}
                >
                  {DOCUMENT_DATE_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Suffix (Optional)">
                <input
                  type="text"
                  maxLength={12}
                  value={form.suffix}
                  onChange={(e) =>
                    setForm({ ...form, suffix: sanitizeCodeToken(e.target.value, 12) })
                  }
                  placeholder="e.g. R1, HQ"
                  className={`${inputCls} font-mono uppercase`}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Number Digits (Padding)" required>
                <input
                  type="number"
                  min={1}
                  max={8}
                  required
                  value={form.padding}
                  onChange={(e) => setForm({ ...form, padding: Number(e.target.value) })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field label="Next Running Number" required>
                <input
                  type="number"
                  min={1}
                  max={99999999}
                  required
                  value={form.nextNumber}
                  onChange={(e) => setForm({ ...form, nextNumber: Number(e.target.value) })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </Field>
              <Field label="Counter Reset Policy">
                <select
                  value={form.resetPolicy}
                  onChange={(e) =>
                    setForm({ ...form, resetPolicy: e.target.value as DocumentResetPolicy })
                  }
                  className={inputCls}
                >
                  {DOCUMENT_RESET_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Enable atomic auto-numbering on create
              </label>
              <button
                type="button"
                onClick={() => {
                  const def = DOCUMENT_SEQUENCE_MAP[editingMeta.docType];
                  setForm({
                    docType: def.docType,
                    alphaPrefix: def.defaultAlphaPrefix,
                    prefix: def.defaultPrefix,
                    separator: def.defaultSeparator,
                    dateFormat: def.defaultDateFormat,
                    padding: def.defaultPadding,
                    nextNumber: def.defaultNextNumber,
                    suffix: def.defaultSuffix,
                    resetPolicy: def.defaultResetPolicy,
                    enabled: true,
                  });
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
              >
                Reset to defaults
              </button>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => setEditingMeta(null)} className={btnSecondary}>
                Cancel
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? 'Saving...' : 'Save Numbering Rule'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
