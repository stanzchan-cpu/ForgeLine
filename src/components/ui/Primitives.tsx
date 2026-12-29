import React, { useEffect } from 'react';
import { ArrowUpRight, Lock, X } from 'lucide-react';
import type { AuditLogEntry } from '../../types/erp';

export function formatCurrency(value: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    const d = (ts as { toDate: () => Date }).toDate();
    return d.toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return String(ts);
}

export function StatusText({ status }: { status: string }) {
  let color = 'text-slate-600';
  if (
    ['Active', 'Enabled', 'Accepted', 'Approved', 'Released', 'Operational', 'In Stock', 'Paid', 'Completed', 'Delivered', 'Received', 'APPROVE', 'CREATE', 'Awarded'].includes(status)
  ) {
    color = 'text-emerald-700';
  } else if (
    ['In Production', 'Confirmed', 'Planned', 'Issued', 'Packed', 'Dispatched', 'Partial', 'Partially Received', 'QA Inspection', 'High', 'Conditional', 'Standby', 'Maintenance', 'Draft', 'Pending Pick', 'Quote', 'Pending Approval', 'Pending Sign-In', 'UPDATE', 'PERMISSION_CHANGE', 'RFQ Open', 'Quoted'].includes(status)
  ) {
    color = 'text-amber-700';
  } else if (
    ['Overdue', 'Blocked', 'Out of Stock', 'Low Stock', 'Cancelled', 'Hold', 'On Hold', 'Offline', 'Urgent', 'Obsolete', 'Inactive', 'Disabled', 'Archived', 'Rejected', 'REJECT', 'DELETE', 'Expired'].includes(status)
  ) {
    color = 'text-red-700';
  }
  return <span className={`text-xs font-medium whitespace-nowrap ${color}`}>{status}</span>;
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} bg-white border border-slate-200 rounded-xl shadow-lg max-h-[90vh] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

function renderAuditValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Allowed' : 'Blocked';
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${v ? 'On' : 'Off'}`)
      .join(', ');
  }
  return String(val);
}

export function AuditDiffModal({
  open,
  title,
  logs,
  onClose,
}: {
  open: boolean;
  title: string;
  logs: AuditLogEntry[];
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      subtitle="Immutable before-and-after change history recorded in Firestore."
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      {logs.length === 0 ? (
        <p className="text-xs text-slate-500 py-8 text-center">
          No audit events recorded for this item yet.
        </p>
      ) : (
        <div className="space-y-4">
          {logs.map((entry) => {
            const fields = entry.changedFields.length > 0
              ? entry.changedFields
              : Array.from(new Set([...Object.keys(entry.beforeData || {}), ...Object.keys(entry.afterData || {})]));
            return (
              <div
                key={entry.id}
                className="border border-slate-200 rounded-lg overflow-hidden bg-white"
              >
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <StatusText status={entry.action} />
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="font-medium text-slate-900">{entry.actorName}</span>
                    <span className="text-slate-500">({entry.actorRole})</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {formatTimestamp(entry.createdAt)}
                  </span>
                </div>
                <div className="px-4 py-2.5 text-xs text-slate-700 border-b border-slate-100">
                  {entry.summary}
                </div>
                {fields.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="text-[11px] font-medium text-slate-500 border-b border-slate-100">
                          <th className="py-1.5 px-4 w-1/4">Field</th>
                          <th className="py-1.5 px-4 w-[37.5%]">Before</th>
                          <th className="py-1.5 px-4 w-[37.5%]">After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {fields.map((field) => (
                          <tr key={field}>
                            <td className="py-1.5 px-4 font-mono text-[11px] text-slate-600">{field}</td>
                            <td className="py-1.5 px-4 text-slate-500 break-words">
                              {renderAuditValue(entry.beforeData?.[field])}
                            </td>
                            <td className="py-1.5 px-4 text-slate-900 font-medium break-words">
                              {renderAuditValue(entry.afterData?.[field])}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

export function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-700 mb-1.5">
        {label}
        {required && <span className="text-red-600 ml-0.5">*</span>}
      </span>
      {children}
    </label>
  );
}

export const inputCls =
  'w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8] transition-colors';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="py-12 px-6 text-center bg-white border border-slate-200 rounded-xl">
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
      <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className={`${btnPrimary} mt-4`}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ModuleTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full">
      {tabs.map((tab) => {
        const isActive = active === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isActive
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
            {typeof tab.count === 'number' && (
              <span className="ml-1.5 font-mono tabular-nums text-slate-500">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ReadOnlyNotice({ department, ownerLabel }: { department: string; ownerLabel: string }) {
  return (
    <div className="flex items-center gap-2.5 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      <span>
        Viewing {department} in read-only mode. Contact an Admin to request edit access for{' '}
        <strong className="font-semibold text-slate-800">{ownerLabel}</strong>.
      </span>
    </div>
  );
}

export function KpiBlock({
  label,
  value,
  meta,
  tone = 'neutral',
  onClick,
}: {
  label: string;
  value: string;
  meta: string;
  tone?: 'neutral' | 'positive' | 'warning' | 'critical';
  onClick?: () => void;
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'warning'
        ? 'text-amber-700'
        : tone === 'critical'
          ? 'text-red-700'
          : 'text-slate-500';
  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-500 truncate">{label}</p>
        {onClick && (
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#1D4ED8] transition-colors shrink-0" />
        )}
      </div>
      <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-2 tracking-tight">
        {value}
      </p>
      <p className={`text-xs mt-1.5 ${toneClass} truncate`}>{meta}</p>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group w-full text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors cursor-pointer"
      >
        {content}
      </button>
    );
  }
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5">
      {content}
    </div>
  );
}

export function TableSkeleton({ rows = 4, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="px-4 py-3.5 flex items-center gap-4">
            {Array.from({ length: cols }).map((__, cIdx) => (
              <div
                key={cIdx}
                className="h-3.5 bg-slate-100 rounded animate-pulse flex-1"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
