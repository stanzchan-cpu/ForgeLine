import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Download,
  History,
  Pencil,
  Plus,
  Power,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import {
  COMPANY_MODULE_KEYS,
  COMPANY_MODULE_LABELS,
  DEFAULT_COMPANY_MODULES,
  DIVISIONS,
  type Company,
  type CompanyCurrency,
  type CompanyEnabledModules,
  type CompanyModuleKey,
  type CompanyStatus,
  type Division,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { downloadCsv } from '../utils/exportCsv';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  inputCls,
  KpiBlock,
  Modal,
  ReadOnlyNotice,
  StatusText,
} from './ui/Primitives';

const FISCAL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const CURRENCIES: CompanyCurrency[] = ['USD', 'EUR', 'SGD', 'MYR', 'JPY'];

export function CompaniesModule() {
  const {
    companies,
    activeCompanyId,
    setActiveCompanyId,
    companyRecordCounts,
    auditLogs,
    isRealAdmin,
    previewRole,
    createRecord,
    updateRecord,
    deleteRecord,
    toggleCompanyStatus,
    toggleCompanyModule,
    setDefaultCompany,
    canExportCsv,
    notify,
  } = useErp();

  const canAdmin = isRealAdmin && !previewRole;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | CompanyStatus>('All');
  const [saving, setSaving] = useState(false);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    registrationNo: '',
    country: 'United States',
    city: '',
    currency: 'USD' as CompanyCurrency,
    fiscalYearStart: 'January',
    contactEmail: '',
    contactPhone: '',
    divisions: [...DIVISIONS] as Division[],
    enabledModules: { ...DEFAULT_COMPANY_MODULES } as CompanyEnabledModules,
    status: 'Enabled' as CompanyStatus,
    isDefault: false,
  });

  // Feature configuration modal (enable/disable company & modules)
  const [configTargetId, setConfigTargetId] = useState<string | null>(null);
  const configTarget = useMemo(
    () => companies.find((c) => c.id === configTargetId) || null,
    [companies, configTargetId],
  );

  // Audit history modal
  const [historyTarget, setHistoryTarget] = useState<Company | null>(null);

  const summary = useMemo(() => {
    const enabled = companies.filter((c) => c.status === 'Enabled').length;
    const disabled = companies.filter((c) => c.status === 'Disabled').length;
    return { total: companies.length, enabled, disabled };
  }, [companies]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.registrationNo.toLowerCase().includes(q)
      );
    });
  }, [companies, search, statusFilter]);

  const openNewCompany = () => {
    setEditing(null);
    const nextIdx = companies.length + 1;
    setForm({
      code: companies.length === 0 ? 'FL-HQ' : `FL-CO${String(nextIdx).padStart(2, '0')}`,
      name: '',
      registrationNo: '',
      country: 'Singapore',
      city: '',
      currency: 'USD',
      fiscalYearStart: 'January',
      contactEmail: '',
      contactPhone: '',
      divisions: [...DIVISIONS],
      enabledModules: { ...DEFAULT_COMPANY_MODULES },
      status: 'Enabled',
      isDefault: companies.length === 0,
    });
    setModalOpen(true);
  };

  const openEditCompany = (c: Company) => {
    setEditing(c);
    setForm({
      code: c.code,
      name: c.name,
      registrationNo: c.registrationNo,
      country: c.country,
      city: c.city,
      currency: c.currency,
      fiscalYearStart: c.fiscalYearStart,
      contactEmail: c.contactEmail,
      contactPhone: c.contactPhone,
      divisions: c.divisions?.length ? [...c.divisions] : [...DIVISIONS],
      enabledModules: { ...DEFAULT_COMPANY_MODULES, ...(c.enabledModules || {}) },
      status: c.status,
      isDefault: Boolean(c.isDefault),
    });
    setModalOpen(true);
  };

  const toggleFormDivision = (div: Division) => {
    setForm((prev) => {
      const exists = prev.divisions.includes(div);
      if (exists && prev.divisions.length === 1) return prev; // Keep at least 1 division
      return {
        ...prev,
        divisions: exists
          ? prev.divisions.filter((d) => d !== div)
          : [...prev.divisions, div],
      };
    });
  };

  const toggleFormModule = (key: CompanyModuleKey) => {
    setForm((prev) => ({
      ...prev,
      enabledModules: {
        ...prev.enabledModules,
        [key]: !prev.enabledModules[key],
      },
    }));
  };

  const saveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = form.code.trim().toUpperCase().slice(0, 24);
    const cleanName = form.name.trim().slice(0, 140);
    if (!cleanCode || !cleanName) {
      notify('error', 'Company code and legal name are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        code: cleanCode,
        name: cleanName,
        registrationNo: form.registrationNo.trim().slice(0, 60),
        country: form.country.trim().slice(0, 80) || 'Singapore',
        city: form.city.trim().slice(0, 80) || 'Headquarters',
        currency: form.currency,
        fiscalYearStart: form.fiscalYearStart.trim().slice(0, 24) || 'January',
        contactEmail: form.contactEmail.trim().slice(0, 180),
        contactPhone: form.contactPhone.trim().slice(0, 40),
        divisions: form.divisions.length > 0 ? form.divisions : ['CNC Machining' as Division],
        enabledModules: form.enabledModules,
        status: form.status,
        isDefault: editing ? editing.isDefault : companies.length === 0 ? true : form.isDefault,
      };
      if (editing) {
        await updateRecord('companies', editing.id, payload);
        notify('success', `Updated company ${cleanName}.`);
      } else {
        const newId = generateDocId('co');
        await createRecord('companies', newId, payload);
        if (payload.status === 'Enabled' && (companies.length === 0 || !activeCompanyId)) {
          setActiveCompanyId(newId);
        }
        notify('success', `Created company ${cleanName} (${cleanCode}).`);
      }
      setModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const quickCreateDefaultCompany = async () => {
    setSaving(true);
    try {
      const newId = 'co-hq-default';
      await createRecord('companies', newId, {
        code: 'FL-HQ',
        name: 'ForgeLine Precision Manufacturing',
        registrationNo: 'REG-2026-001',
        country: 'Singapore',
        city: 'Jurong West',
        currency: 'USD' as CompanyCurrency,
        fiscalYearStart: 'January',
        contactEmail: '',
        contactPhone: '',
        divisions: [...DIVISIONS],
        enabledModules: { ...DEFAULT_COMPANY_MODULES },
        status: 'Enabled' as CompanyStatus,
        isDefault: true,
      });
      setActiveCompanyId(newId);
      notify('success', 'Default company FL-HQ initialized. Existing records are now linked to it.');
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (c: Company) => {
    const nextStatus: CompanyStatus = c.status === 'Enabled' ? 'Disabled' : 'Enabled';
    try {
      await toggleCompanyStatus(c.id, nextStatus);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const handleDelete = async (c: Company) => {
    if (c.isDefault) {
      notify('error', 'The default company cannot be deleted. Set another company as default first.');
      return;
    }
    const count = companyRecordCounts[c.id] || 0;
    if (count > 0) {
      notify(
        'error',
        `Cannot delete ${c.code} because it has ${count} linked ERP record(s). Disable it instead to preserve history.`,
      );
      return;
    }
    try {
      await deleteRecord('companies', c.id);
      notify('success', `Deleted company ${c.name}.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      'forgeline-companies',
      [
        'Code',
        'Company Name',
        'Registration No',
        'Country',
        'City',
        'Currency',
        'Fiscal Year Start',
        'Divisions',
        'Enabled Modules',
        'Records',
        'Default',
        'Status',
      ],
      filteredCompanies.map((c) => {
        const modCount = COMPANY_MODULE_KEYS.filter((k) => c.enabledModules?.[k] ?? true).length;
        return [
          c.code,
          c.name,
          c.registrationNo,
          c.country,
          c.city,
          c.currency,
          c.fiscalYearStart,
          (c.divisions || []).join('; '),
          `${modCount}/${COMPANY_MODULE_KEYS.length}`,
          companyRecordCounts[c.id] || 0,
          c.isDefault ? 'Yes' : 'No',
          c.status,
        ];
      }),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Companies &amp; Entities
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Create multiple legal entities, enable or disable companies, and configure active ERP modules per entity.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {canExportCsv && filteredCompanies.length > 0 && (
            <button type="button" onClick={handleExportCsv} className={btnSecondary}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {canAdmin && (
            <button type="button" onClick={openNewCompany} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Create Company
            </button>
          )}
        </div>
      </div>

      {!canAdmin && (
        <ReadOnlyNotice department="Companies & Entities" ownerLabel="System Admin / MD" />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiBlock
          label="Total Companies"
          value={String(summary.total)}
          meta="Registered legal entities"
        />
        <KpiBlock
          label="Enabled Entities"
          value={String(summary.enabled)}
          meta="Available for active operations"
          tone="positive"
        />
        <KpiBlock
          label="Disabled Entities"
          value={String(summary.disabled)}
          meta="Suspended from switching"
          tone={summary.disabled > 0 ? 'warning' : 'neutral'}
        />
      </div>

      {companies.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code, name, country..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-60"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | CompanyStatus)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="All">All Statuses</option>
              <option value="Enabled">Enabled</option>
              <option value="Disabled">Disabled</option>
            </select>
          </div>
          <p className="text-xs text-slate-500">
            Active workspace is isolated per company; legacy records attach to the default entity.
          </p>
        </div>
      )}

      {companies.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 mx-auto">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto">
            <h3 className="text-sm font-semibold text-slate-900">
              No companies registered yet
            </h3>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              Initialize your default headquarters entity to organize existing ERP records, then create additional subsidiaries or branches with independent enable/disable switches and module access.
            </p>
          </div>
          {canAdmin && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => void quickCreateDefaultCompany()}
                className={btnPrimary}
              >
                <Building2 className="w-3.5 h-3.5" />
                {saving ? 'Initializing...' : 'Initialize Default HQ (FL-HQ)'}
              </button>
              <button type="button" onClick={openNewCompany} className={btnSecondary}>
                <Plus className="w-3.5 h-3.5" />
                Create Custom Company
              </button>
            </div>
          )}
        </div>
      ) : filteredCompanies.length === 0 ? (
        <EmptyState
          title="No companies match your filter"
          description="Clear your search query or status filter to view all registered legal entities."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4">Location &amp; Reg No</th>
                  <th className="py-2.5 px-4">Currency / FY</th>
                  <th className="py-2.5 px-4">Enabled Modules</th>
                  <th className="py-2.5 px-4 text-right">Records</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredCompanies.map((c) => {
                  const isActive = c.id === activeCompanyId;
                  const enabledCount = COMPANY_MODULE_KEYS.filter(
                    (k) => c.enabledModules?.[k] ?? true,
                  ).length;
                  const recordCount = companyRecordCounts[c.id] || 0;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {c.code}
                          </span>
                          {c.isDefault && (
                            <span className="text-[11px] text-slate-500">Default</span>
                          )}
                          {isActive && (
                            <span className="text-[11px] font-medium text-[#1D4ED8]">
                              Current
                            </span>
                          )}
                        </div>
                        <div className="font-medium text-slate-800 mt-0.5">{c.name}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[260px]">
                          {(c.divisions || []).join(' · ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-slate-800">
                          {c.city}, {c.country}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {c.registrationNo || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-900">{c.currency}</div>
                        <div className="text-[11px] text-slate-500">FY: {c.fiscalYearStart}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-900 font-medium">
                          {enabledCount} / {COMPANY_MODULE_KEYS.length} modules
                        </div>
                        {canAdmin && (
                          <button
                            type="button"
                            onClick={() => setConfigTargetId(c.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] hover:underline mt-0.5 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Configure features
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {recordCount}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusText status={c.status} />
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {c.status === 'Enabled' && !isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveCompanyId(c.id);
                                notify('info', `Switched workspace to ${c.name} (${c.code}).`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Switch
                            </button>
                          )}
                          {canAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleToggleStatus(c)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                                c.status === 'Enabled'
                                  ? 'text-amber-700 hover:bg-amber-50'
                                  : 'text-emerald-700 hover:bg-emerald-50'
                              }`}
                              title={c.status === 'Enabled' ? 'Disable company' : 'Enable company'}
                            >
                              <Power className="w-3 h-3" />
                              {c.status === 'Enabled' ? 'Disable' : 'Enable'}
                            </button>
                          )}
                          {canAdmin && !c.isDefault && (
                            <button
                              type="button"
                              onClick={() =>
                                void setDefaultCompany(c.id).catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded cursor-pointer"
                              title="Set as default company"
                            >
                              <Star className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(c)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="View audit history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {canAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditCompany(c)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit company profile"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {!c.isDefault && (
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(c)}
                                  className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                  title="Delete company"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Company Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit ${editing.code} — ${editing.name}` : 'Create New Company'}
        subtitle="Register a legal entity and choose its initial status, divisions, and enabled ERP modules."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={(e) => void saveCompany(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Company Code" required>
              <input
                type="text"
                required
                maxLength={24}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="FL-MY"
                className={`${inputCls} font-mono`}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Legal Company Name" required>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="ForgeLine Automation Sdn Bhd"
                  className={inputCls}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Registration / Tax No">
              <input
                type="text"
                maxLength={60}
                value={form.registrationNo}
                onChange={(e) => setForm({ ...form, registrationNo: e.target.value })}
                placeholder="202601012345"
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Country" required>
              <input
                type="text"
                required
                maxLength={80}
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="City" required>
              <input
                type="text"
                required
                maxLength={80}
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Base Currency" required>
              <select
                value={form.currency}
                onChange={(e) =>
                  setForm({ ...form, currency: e.target.value as CompanyCurrency })
                }
                className={inputCls}
              >
                {CURRENCIES.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fiscal Year Start" required>
              <select
                value={form.fiscalYearStart}
                onChange={(e) => setForm({ ...form, fiscalYearStart: e.target.value })}
                className={inputCls}
              >
                {FISCAL_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Company Status" required>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as CompanyStatus })
                }
                className={inputCls}
              >
                <option value="Enabled">Enabled</option>
                <option value="Disabled">Disabled</option>
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Contact Email">
              <input
                type="email"
                maxLength={180}
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                placeholder="finance@company.com"
                className={inputCls}
              />
            </Field>
            <Field label="Contact Phone">
              <input
                type="text"
                maxLength={40}
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                placeholder="+65 6000 0000"
                className={inputCls}
              />
            </Field>
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-medium text-slate-700">Operating Divisions</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DIVISIONS.map((div) => {
                const checked = form.divisions.includes(div);
                return (
                  <label
                    key={div}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#1D4ED8]/40 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFormDivision(div)}
                      className="rounded border-slate-300 text-[#1D4ED8]"
                    />
                    <span>{div}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-medium text-slate-700">
              Enabled ERP Modules
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {COMPANY_MODULE_KEYS.map((key) => {
                const checked = Boolean(form.enabledModules[key]);
                return (
                  <label
                    key={key}
                    className={`flex items-start gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-emerald-300 bg-emerald-50/40 text-slate-900'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFormModule(key)}
                      className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
                    />
                    <span>
                      <span className="font-medium block">{COMPANY_MODULE_LABELS[key].label}</span>
                      <span className="text-[11px] text-slate-500 block">
                        {COMPANY_MODULE_LABELS[key].description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Company'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Feature Enable / Disable Modal */}
      <Modal
        open={Boolean(configTarget)}
        title={configTarget ? `Features & Status — ${configTarget.code}` : ''}
        subtitle={
          configTarget
            ? `${configTarget.name} · Changes apply immediately and are recorded in the audit log.`
            : undefined
        }
        onClose={() => setConfigTargetId(null)}
        maxWidth="max-w-lg"
      >
        {configTarget && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg">
              <div>
                <p className="text-xs font-semibold text-slate-900">Company Status</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  When disabled, users cannot switch to this entity for daily operations.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleStatus(configTarget)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  configTarget.status === 'Enabled'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {configTarget.status === 'Enabled' ? 'Enabled · Click to Disable' : 'Disabled · Click to Enable'}
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-900">
                Department Modules
              </p>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {COMPANY_MODULE_KEYS.map((key) => {
                  const enabled = Boolean(configTarget.enabledModules?.[key] ?? true);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-4 px-4 py-3 bg-white"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900">
                          {COMPANY_MODULE_LABELS[key].label}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {COMPANY_MODULE_LABELS[key].description}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`Toggle ${COMPANY_MODULE_LABELS[key].label}`}
                        onClick={() =>
                          void toggleCompanyModule(configTarget.id, key, !enabled).catch((e) =>
                            notify('error', formatUserFriendlyError(e)),
                          )
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                          enabled ? 'bg-[#1D4ED8]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            enabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setConfigTargetId(null)}
                className={btnSecondary}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.name}` : ''}
        logs={
          historyTarget
            ? auditLogs.filter(
                (l) => l.entityType === 'companies' && l.recordId === historyTarget.id,
              )
            : []
        }
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
