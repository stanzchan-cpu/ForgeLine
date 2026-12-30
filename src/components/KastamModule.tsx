import React, { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Download,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FileSpreadsheet,
  Search,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import type {
  CompanyCurrency,
  CustomsDeclaration,
  CustomsDeclarationStatus,
  CustomsFormType,
  PurchaseOrder,
  Shipment,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import {
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  formatCurrency,
  inputCls,
  KpiBlock,
  Modal,
  ModuleTabs,
  ReadOnlyNotice,
  StatusText,
} from './ui/Primitives';

const FORM_LABELS: Record<CustomsFormType, { title: string; malay: string }> = {
  K1: { title: 'K1 — Import', malay: 'Borang Kastam No. 1 (Import)' },
  K2: { title: 'K2 — Export', malay: 'Borang Kastam No. 2 (Eksport)' },
  K8: { title: 'K8 — Transfer', malay: 'Borang Kastam No. 8 (Pemindahan / Antara GPB)' },
  K9: { title: 'K9 — Release / Duty', malay: 'Borang Kastam No. 9 (Pelepasan / Jualan Tempatan)' },
  SCRAP: { title: 'Scrap / Disposal', malay: 'Pelupusan Sisa / Skrap GPB' },
};

const DEFAULT_FX_TO_MYR: Record<CompanyCurrency, number> = {
  MYR: 1,
  USD: 4.45,
  SGD: 3.3,
  EUR: 4.82,
  JPY: 0.03,
};

function formatMYR(val: number): string {
  return formatCurrency(val, 'MYR');
}

export function KastamModule() {
  const {
    customsDeclarations,
    purchaseOrders,
    shipments,
    inventory,
    workOrders,
    activeCompany,
    canManage,
    createRecord,
    updateRecord,
    deleteRecord,
    canExportCsv,
    notify,
  } = useErp();

  const canEdit = canManage('logistics_head');
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [periodMonth, setPeriodMonth] = useState(currentMonth);
  const [filterAllMonths, setFilterAllMonths] = useState(true);
  const [tab, setTab] = useState<'declarations' | 'import' | 'export' | 'lmw'>('declarations');
  const [lmwSubTab, setLmwSubTab] = useState<'M1' | 'M2' | 'M4'>('M1');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomsDeclaration | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const [form, setForm] = useState({
    formType: 'K1' as CustomsFormType,
    formNo: '',
    declarationDate: new Date().toISOString().slice(0, 10),
    referenceNo: '',
    partyName: '',
    country: 'Japan',
    customsStation: 'LMW Penang (Cawangan Industri)',
    lmwLicenseNo: '',
    hsCode: '',
    itemCode: '',
    description: '',
    quantity: 1,
    uom: 'pcs',
    netWeightKg: 0,
    currency: 'MYR' as CompanyCurrency,
    declaredValue: 0,
    exchangeRateToMyr: 1,
    dutyRatePct: 5,
    sstRatePct: 10,
    status: 'Draft' as CustomsDeclarationStatus,
    notes: 'Exempted under Sec. 65A Customs Act 1967 (LMW)',
  });

  const periodYear = periodMonth.slice(0, 4);

  const periodDeclarations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customsDeclarations
      .filter((d) => {
        if (!filterAllMonths && !d.declarationDate.startsWith(periodMonth)) return false;
        if (!q) return true;
        return (
          d.formNo.toLowerCase().includes(q) ||
          d.referenceNo.toLowerCase().includes(q) ||
          d.partyName.toLowerCase().includes(q) ||
          d.hsCode.toLowerCase().includes(q) ||
          d.itemCode.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.declarationDate.localeCompare(a.declarationDate));
  }, [customsDeclarations, periodMonth, filterAllMonths, search]);

  const k1List = useMemo(
    () => periodDeclarations.filter((d) => d.formType === 'K1'),
    [periodDeclarations],
  );
  const k2List = useMemo(
    () => periodDeclarations.filter((d) => d.formType === 'K2'),
    [periodDeclarations],
  );

  const yearDeclarations = useMemo(
    () => customsDeclarations.filter((d) => d.declarationDate.startsWith(periodYear)),
    [customsDeclarations, periodYear],
  );

  const totals = useMemo(() => {
    const importMyr = k1List.reduce((s, d) => s + d.myrValue, 0);
    const exportMyr = k2List.reduce((s, d) => s + d.myrValue, 0);
    const taxExemptedMyr = periodDeclarations
      .filter((d) => d.formType === 'K1' || d.formType === 'K8')
      .reduce((s, d) => s + d.taxExemptedMyr, 0);
    const pendingCount = periodDeclarations.filter((d) => d.status !== 'Cleared').length;
    return { importMyr, exportMyr, taxExemptedMyr, pendingCount };
  }, [k1List, k2List, periodDeclarations]);

  // Lampiran M1: Raw Materials / Components Monthly Statement
  const m1Rows = useMemo(() => {
    const rawItems = inventory.filter(
      (i) => i.category === 'Raw Material' || i.category === 'Component' || i.category === 'Fastener',
    );
    const rowsMap = new Map<
      string,
      {
        itemCode: string;
        description: string;
        uom: string;
        openingQty: number;
        k1ImportQty: number;
        k1ImportMyr: number;
        k1Refs: string[];
        localPurchaseQty: number;
        scrapQty: number;
        closingQty: number;
        taxExemptedMyr: number;
      }
    >();

    for (const item of rawItems) {
      rowsMap.set(item.sku.toUpperCase(), {
        itemCode: item.sku,
        description: item.itemName,
        uom: item.uom,
        openingQty: item.onHandQty,
        k1ImportQty: 0,
        k1ImportMyr: 0,
        k1Refs: [],
        localPurchaseQty: 0,
        scrapQty: 0,
        closingQty: item.onHandQty,
        taxExemptedMyr: 0,
      });
    }

    for (const d of periodDeclarations) {
      if (d.formType !== 'K1' && d.formType !== 'K8' && d.formType !== 'SCRAP') continue;
      const key = (d.itemCode || d.formNo).toUpperCase();
      const existing = rowsMap.get(key) || {
        itemCode: d.itemCode || '—',
        description: d.description,
        uom: d.uom,
        openingQty: 0,
        k1ImportQty: 0,
        k1ImportMyr: 0,
        k1Refs: [],
        localPurchaseQty: 0,
        scrapQty: 0,
        closingQty: 0,
        taxExemptedMyr: 0,
      };
      if (d.formType === 'K1') {
        existing.k1ImportQty += d.quantity;
        existing.k1ImportMyr += d.myrValue;
        existing.taxExemptedMyr += d.taxExemptedMyr;
        existing.k1Refs.push(d.formNo);
        existing.closingQty += d.quantity;
      } else if (d.formType === 'K8') {
        existing.localPurchaseQty += d.quantity;
        existing.taxExemptedMyr += d.taxExemptedMyr;
        existing.k1Refs.push(d.formNo);
        existing.closingQty += d.quantity;
      } else if (d.formType === 'SCRAP') {
        existing.scrapQty += d.quantity;
        existing.closingQty = Math.max(0, existing.closingQty - d.quantity);
        existing.k1Refs.push(d.formNo);
      }
      rowsMap.set(key, existing);
    }

    return Array.from(rowsMap.values()).sort((a, b) => a.itemCode.localeCompare(b.itemCode));
  }, [inventory, periodDeclarations]);

  // Lampiran M2: Finished Goods Monthly Statement
  const m2Rows = useMemo(() => {
    const fgItems = inventory.filter(
      (i) => i.category === 'Finished Good' || i.category === 'Sub-Assembly',
    );
    const rowsMap = new Map<
      string,
      {
        itemCode: string;
        description: string;
        uom: string;
        openingQty: number;
        productionQty: number;
        k2ExportQty: number;
        k2ExportMyr: number;
        localSalesQty: number;
        formRefs: string[];
        closingQty: number;
      }
    >();

    for (const item of fgItems) {
      rowsMap.set(item.sku.toUpperCase(), {
        itemCode: item.sku,
        description: item.itemName,
        uom: item.uom,
        openingQty: item.onHandQty,
        productionQty: 0,
        k2ExportQty: 0,
        k2ExportMyr: 0,
        localSalesQty: 0,
        formRefs: [],
        closingQty: item.onHandQty,
      });
    }

    for (const wo of workOrders) {
      if (wo.completedQty <= 0) continue;
      if (!filterAllMonths && !wo.dueDate.startsWith(periodMonth)) continue;
      const key = wo.itemCode.toUpperCase();
      const existing = rowsMap.get(key) || {
        itemCode: wo.itemCode,
        description: wo.partName,
        uom: 'pcs',
        openingQty: 0,
        productionQty: 0,
        k2ExportQty: 0,
        k2ExportMyr: 0,
        localSalesQty: 0,
        formRefs: [],
        closingQty: 0,
      };
      existing.productionQty += wo.completedQty;
      existing.closingQty += wo.completedQty;
      rowsMap.set(key, existing);
    }

    for (const d of periodDeclarations) {
      if (d.formType !== 'K2' && d.formType !== 'K9') continue;
      const key = (d.itemCode || d.formNo).toUpperCase();
      const existing = rowsMap.get(key) || {
        itemCode: d.itemCode || '—',
        description: d.description,
        uom: d.uom,
        openingQty: 0,
        productionQty: 0,
        k2ExportQty: 0,
        k2ExportMyr: 0,
        localSalesQty: 0,
        formRefs: [],
        closingQty: 0,
      };
      if (d.formType === 'K2') {
        existing.k2ExportQty += d.quantity;
        existing.k2ExportMyr += d.myrValue;
        existing.closingQty = Math.max(0, existing.closingQty - d.quantity);
      } else {
        existing.localSalesQty += d.quantity;
        existing.closingQty = Math.max(0, existing.closingQty - d.quantity);
      }
      existing.formRefs.push(d.formNo);
      rowsMap.set(key, existing);
    }

    return Array.from(rowsMap.values()).sort((a, b) => a.itemCode.localeCompare(b.itemCode));
  }, [inventory, workOrders, periodDeclarations, filterAllMonths, periodMonth]);

  // Lampiran M4: Annual YTD Roll-up
  const m4Summary = useMemo(() => {
    const byMonth = new Map<
      string,
      { month: string; k1Count: number; importMyr: number; k2Count: number; exportMyr: number; taxExemptedMyr: number; scrapQty: number }
    >();
    for (const d of yearDeclarations) {
      const m = d.declarationDate.slice(0, 7);
      const row = byMonth.get(m) || {
        month: m,
        k1Count: 0,
        importMyr: 0,
        k2Count: 0,
        exportMyr: 0,
        taxExemptedMyr: 0,
        scrapQty: 0,
      };
      if (d.formType === 'K1') {
        row.k1Count += 1;
        row.importMyr += d.myrValue;
        row.taxExemptedMyr += d.taxExemptedMyr;
      } else if (d.formType === 'K2') {
        row.k2Count += 1;
        row.exportMyr += d.myrValue;
      } else if (d.formType === 'K8') {
        row.taxExemptedMyr += d.taxExemptedMyr;
      } else if (d.formType === 'SCRAP') {
        row.scrapQty += d.quantity;
      }
      byMonth.set(m, row);
    }
    return Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [yearDeclarations]);

  const unlinkedPOs = useMemo(
    () =>
      purchaseOrders.filter(
        (po) => !customsDeclarations.some((d) => d.referenceNo === po.poNumber && d.formType === 'K1'),
      ),
    [purchaseOrders, customsDeclarations],
  );

  const unlinkedShipments = useMemo(
    () =>
      shipments.filter(
        (sh) => !customsDeclarations.some((d) => d.referenceNo === sh.doNumber && d.formType === 'K2'),
      ),
    [shipments, customsDeclarations],
  );

  const openNew = (type: CustomsFormType = 'K1') => {
    const seq = customsDeclarations.filter((d) => d.formType === type).length + 1;
    const prefix = type === 'SCRAP' ? 'SCR' : type;
    const defaultCurr = (activeCompany?.currency || 'MYR') as CompanyCurrency;
    setEditing(null);
    setForm({
      formType: type,
      formNo: `${prefix}-${periodYear}-${String(seq).padStart(4, '0')}`,
      declarationDate: new Date().toISOString().slice(0, 10),
      referenceNo: '',
      partyName: '',
      country: type === 'K2' ? 'Singapore' : 'Japan',
      customsStation: 'LMW Penang (Cawangan Industri)',
      lmwLicenseNo: activeCompany?.registrationNo ? `LMW/${activeCompany.code}/${periodYear}` : '',
      hsCode: '',
      itemCode: '',
      description: '',
      quantity: 1,
      uom: 'pcs',
      netWeightKg: 0,
      currency: defaultCurr,
      declaredValue: 0,
      exchangeRateToMyr: DEFAULT_FX_TO_MYR[defaultCurr] || 1,
      dutyRatePct: type === 'K1' ? 5 : 0,
      sstRatePct: type === 'K1' ? 10 : 0,
      status: 'Draft',
      notes:
        type === 'K1'
          ? 'Duty & SST exempted under Sec. 65A Customs Act 1967 (LMW)'
          : type === 'K2'
            ? 'Direct export from Licensed Manufacturing Warehouse'
            : '',
    });
    setModalOpen(true);
  };

  const openFromPo = (po: PurchaseOrder) => {
    const seq = customsDeclarations.filter((d) => d.formType === 'K1').length + 1;
    setEditing(null);
    setForm({
      formType: 'K1',
      formNo: `K1-${periodYear}-${String(seq).padStart(4, '0')}`,
      declarationDate: po.expectedDate || new Date().toISOString().slice(0, 10),
      referenceNo: po.poNumber,
      partyName: po.vendorName,
      country: 'Japan',
      customsStation: 'LMW Penang (Cawangan Industri)',
      lmwLicenseNo: activeCompany?.registrationNo ? `LMW/${activeCompany.code}/${periodYear}` : '',
      hsCode: '',
      itemCode: '',
      description: po.materialDesc,
      quantity: po.quantity,
      uom: 'pcs',
      netWeightKg: 0,
      currency: 'USD',
      declaredValue: po.totalAmount,
      exchangeRateToMyr: DEFAULT_FX_TO_MYR.USD,
      dutyRatePct: 5,
      sstRatePct: 10,
      status: 'Draft',
      notes: `Auto-populated from Purchase Order ${po.poNumber}. Exempted under LMW Sec. 65A.`,
    });
    setModalOpen(true);
  };

  const openFromShipment = (sh: Shipment) => {
    const seq = customsDeclarations.filter((d) => d.formType === 'K2').length + 1;
    setEditing(null);
    setForm({
      formType: 'K2',
      formNo: `K2-${periodYear}-${String(seq).padStart(4, '0')}`,
      declarationDate: sh.shipDate || new Date().toISOString().slice(0, 10),
      referenceNo: sh.doNumber,
      partyName: sh.customerName,
      country: 'Singapore',
      customsStation: 'LMW Penang (Cawangan Industri)',
      lmwLicenseNo: activeCompany?.registrationNo ? `LMW/${activeCompany.code}/${periodYear}` : '',
      hsCode: '',
      itemCode: sh.itemCode,
      description: sh.partName,
      quantity: sh.quantity,
      uom: 'pcs',
      netWeightKg: 0,
      currency: 'MYR',
      declaredValue: 0,
      exchangeRateToMyr: 1,
      dutyRatePct: 0,
      sstRatePct: 0,
      status: 'Draft',
      notes: `Auto-populated from Delivery Order ${sh.doNumber} (${sh.carrier}).`,
    });
    setModalOpen(true);
  };

  const openEdit = (d: CustomsDeclaration) => {
    setEditing(d);
    setForm({
      formType: d.formType,
      formNo: d.formNo,
      declarationDate: d.declarationDate,
      referenceNo: d.referenceNo,
      partyName: d.partyName,
      country: d.country,
      customsStation: d.customsStation,
      lmwLicenseNo: d.lmwLicenseNo,
      hsCode: d.hsCode,
      itemCode: d.itemCode,
      description: d.description,
      quantity: d.quantity,
      uom: d.uom,
      netWeightKg: d.netWeightKg,
      currency: d.currency,
      declaredValue: d.declaredValue,
      exchangeRateToMyr: d.exchangeRateToMyr,
      dutyRatePct: d.dutyRatePct,
      sstRatePct: d.sstRatePct,
      status: d.status,
      notes: d.notes,
    });
    setModalOpen(true);
  };

  const computedMyrValue =
    Math.round((Number(form.declaredValue) || 0) * Math.max(0.0001, Number(form.exchangeRateToMyr) || 1) * 100) /
    100;
  const computedTaxExemptedMyr =
    form.formType === 'K1' || form.formType === 'K8'
      ? Math.round(
          computedMyrValue *
            (((Number(form.dutyRatePct) || 0) + (Number(form.sstRatePct) || 0)) / 100) *
            100,
        ) / 100
      : 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        formType: form.formType,
        formNo: form.formNo.trim().slice(0, 40),
        declarationDate: form.declarationDate.trim().slice(0, 32),
        referenceNo: form.referenceNo.trim().slice(0, 60),
        partyName: form.partyName.trim().slice(0, 140),
        country: form.country.trim().slice(0, 80),
        customsStation: form.customsStation.trim().slice(0, 100),
        lmwLicenseNo: form.lmwLicenseNo.trim().slice(0, 60),
        hsCode: form.hsCode.trim().slice(0, 32),
        itemCode: form.itemCode.trim().slice(0, 40),
        description: form.description.trim().slice(0, 200),
        quantity: Math.max(0.01, Number(form.quantity) || 1),
        uom: form.uom.trim().slice(0, 16) || 'pcs',
        netWeightKg: Math.max(0, Number(form.netWeightKg) || 0),
        currency: form.currency,
        declaredValue: Math.max(0, Number(form.declaredValue) || 0),
        exchangeRateToMyr: Math.max(0.0001, Number(form.exchangeRateToMyr) || 1),
        myrValue: computedMyrValue,
        dutyRatePct: Math.min(100, Math.max(0, Number(form.dutyRatePct) || 0)),
        sstRatePct: Math.min(100, Math.max(0, Number(form.sstRatePct) || 0)),
        taxExemptedMyr: computedTaxExemptedMyr,
        status: form.status,
        notes: form.notes.trim().slice(0, 400),
      };
      if (editing) {
        await updateRecord('customsDeclarations', editing.id, payload);
        notify('success', `Updated ${payload.formType} declaration ${payload.formNo}.`);
      } else {
        await createRecord('customsDeclarations', generateDocId('jkdm'), payload);
        notify('success', `Saved ${payload.formType} declaration ${payload.formNo}.`);
      }
      setModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExportCurrentCsv = () => {
    const periodTag = filterAllMonths ? 'all-periods' : periodMonth;
    if (tab === 'import') {
      downloadCsv(
        `jkdm-k1-import-${periodTag}`,
        ['Form No', 'Date', 'Ref PO', 'Supplier', 'Country Origin', 'Station', 'LMW License', 'HS Code', 'Item Code', 'Description', 'Qty', 'UOM', 'Weight (kg)', 'Currency', 'Declared Value', 'FX to MYR', 'Value (MYR)', 'Duty %', 'SST %', 'Tax Exempted (MYR)', 'Status'],
        k1List.map((d) => [d.formNo, d.declarationDate, d.referenceNo, d.partyName, d.country, d.customsStation, d.lmwLicenseNo, d.hsCode, d.itemCode, d.description, d.quantity, d.uom, d.netWeightKg, d.currency, d.declaredValue, d.exchangeRateToMyr, d.myrValue, d.dutyRatePct, d.sstRatePct, d.taxExemptedMyr, d.status]),
      );
      return;
    }
    if (tab === 'export') {
      downloadCsv(
        `jkdm-k2-export-${periodTag}`,
        ['Form No', 'Date', 'Ref DO', 'Customer', 'Country Dest', 'Station', 'LMW License', 'HS Code', 'Item Code', 'Description', 'Qty', 'UOM', 'Weight (kg)', 'Currency', 'Declared Value', 'FX to MYR', 'FOB Value (MYR)', 'Status'],
        k2List.map((d) => [d.formNo, d.declarationDate, d.referenceNo, d.partyName, d.country, d.customsStation, d.lmwLicenseNo, d.hsCode, d.itemCode, d.description, d.quantity, d.uom, d.netWeightKg, d.currency, d.declaredValue, d.exchangeRateToMyr, d.myrValue, d.status]),
      );
      return;
    }
    if (tab === 'lmw') {
      if (lmwSubTab === 'M1') {
        downloadCsv(
          `lmw-lampiran-m1-${periodTag}`,
          ['Item Code', 'Description', 'UOM', 'Opening Qty', 'K1 Import Qty', 'K1 Import Value (MYR)', 'K8/Local Transfer Qty', 'Scrap/Disposal Qty', 'Closing Qty', 'Tax Exempted (MYR)', 'Customs Form Refs'],
          m1Rows.map((r) => [r.itemCode, r.description, r.uom, r.openingQty, r.k1ImportQty, r.k1ImportMyr, r.localPurchaseQty, r.scrapQty, r.closingQty, r.taxExemptedMyr, r.k1Refs.join('; ')]),
        );
      } else if (lmwSubTab === 'M2') {
        downloadCsv(
          `lmw-lampiran-m2-${periodTag}`,
          ['Item Code', 'Description', 'UOM', 'Opening Qty', 'Production Output Qty', 'K2 Export Qty', 'K2 Export Value (MYR)', 'Local/K9 Release Qty', 'Closing Qty', 'Customs Form Refs'],
          m2Rows.map((r) => [r.itemCode, r.description, r.uom, r.openingQty, r.productionQty, r.k2ExportQty, r.k2ExportMyr, r.localSalesQty, r.closingQty, r.formRefs.join('; ')]),
        );
      } else {
        downloadCsv(
          `lmw-lampiran-m4-annual-${periodYear}`,
          ['Month', 'K1 Forms', 'Import Value (MYR)', 'K2 Forms', 'Export Value (MYR)', 'Duty+SST Exempted (MYR)', 'Scrap Qty'],
          m4Summary.map((r) => [r.month, r.k1Count, r.importMyr, r.k2Count, r.exportMyr, r.taxExemptedMyr, r.scrapQty]),
        );
      }
      return;
    }
    downloadCsv(
      `jkdm-declarations-${periodTag}`,
      ['Form Type', 'Form No', 'Date', 'Ref No', 'Party', 'Country', 'Station', 'HS Code', 'Item Code', 'Description', 'Qty', 'UOM', 'Weight (kg)', 'Currency', 'Value', 'Value (MYR)', 'Tax Exempted (MYR)', 'Status'],
      periodDeclarations.map((d) => [d.formType, d.formNo, d.declarationDate, d.referenceNo, d.partyName, d.country, d.customsStation, d.hsCode, d.itemCode, d.description, d.quantity, d.uom, d.netWeightKg, d.currency, d.declaredValue, d.myrValue, d.taxExemptedMyr, d.status]),
    );
  };

  const renderDeclTable = (rows: CustomsDeclaration[], emptyTitle: string, emptyDesc: string) =>
    rows.length === 0 ? (
      <EmptyState
        title={emptyTitle}
        description={emptyDesc}
        actionLabel={canEdit ? 'New Declaration' : undefined}
        onAction={canEdit ? () => openNew(tab === 'export' ? 'K2' : 'K1') : undefined}
      />
    ) : (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-4">Form &amp; No</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Party &amp; Country</th>
                <th className="py-2.5 px-3">HS Code / Item</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Value (RM)</th>
                <th className="py-2.5 px-3 text-right">Tax Exempt (RM)</th>
                <th className="py-2.5 px-3">Status</th>
                {canEdit && <th className="py-2.5 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rows.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono font-semibold text-slate-900">{d.formNo}</div>
                    <div className="text-[11px] text-slate-500">
                      {d.formType}
                      {d.referenceNo ? ` · Ref ${d.referenceNo}` : ''}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {d.declarationDate}
                  </td>
                  <td className="py-3 px-3">
                    <div className="text-slate-900 font-medium">{d.partyName}</div>
                    <div className="text-[11px] text-slate-500">
                      {d.country || '—'} · {d.customsStation || '—'}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-mono text-slate-800">{d.hsCode || 'No HS Code'}</div>
                    <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                      {d.itemCode ? `${d.itemCode} · ` : ''}
                      {d.description}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                    {d.quantity} {d.uom}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 font-medium whitespace-nowrap">
                    {formatMYR(d.myrValue)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                    {d.taxExemptedMyr > 0 ? formatMYR(d.taxExemptedMyr) : '—'}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <StatusText status={d.status === 'Cleared' ? 'Approved' : d.status === 'Submitted' ? 'Issued' : 'Draft'} />
                  </td>
                  {canEdit && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {d.status !== 'Cleared' && (
                          <button
                            type="button"
                            onClick={() =>
                              void updateRecord('customsDeclarations', d.id, {
                                status: d.status === 'Draft' ? 'Submitted' : 'Cleared',
                              })
                                .then(() =>
                                  notify(
                                    'success',
                                    `${d.formNo} marked as ${d.status === 'Draft' ? 'Submitted' : 'Cleared'}.`,
                                  ),
                                )
                                .catch((e) => notify('error', formatUserFriendlyError(e)))
                            }
                            className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                            title={d.status === 'Draft' ? 'Mark Submitted to JKDM' : 'Mark Cleared'}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {d.status !== 'Cleared' && (
                          <button
                            type="button"
                            onClick={() => openEdit(d)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="Edit declaration"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {d.status === 'Draft' && (
                          <button
                            type="button"
                            onClick={() =>
                              void deleteRecord('customsDeclarations', d.id)
                                .then(() => notify('success', `Deleted ${d.formNo}.`))
                                .catch((e) => notify('error', formatUserFriendlyError(e)))
                            }
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                            title="Delete draft"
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
    );

  const reportTitle =
    tab === 'import'
      ? 'JKDM Borang Kastam K1 — Import Report'
      : tab === 'export'
        ? 'JKDM Borang Kastam K2 — Export Report'
        : tab === 'lmw'
          ? lmwSubTab === 'M1'
            ? 'LMW Lampiran M1 — Penyata Bulanan Bahan Mentah / Komponen'
            : lmwSubTab === 'M2'
              ? 'LMW Lampiran M2 — Penyata Bulanan Barang Keluaran Siap'
              : `LMW Lampiran M4 — Annual Statement Summary (${periodYear})`
          : 'JKDM Customs Declarations Register';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Kastam &amp; LMW Reports
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Royal Malaysian Customs (JKDM) Import (K1), Export (K2), Transfer (K8/K9), and LMW Lampiran M1 / M2 / M4 submission reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canExportCsv && (
            <button type="button" onClick={handleExportCurrentCsv} className={btnSecondary}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          <button type="button" onClick={() => setPrintOpen(true)} className={btnSecondary}>
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          {canEdit && (
            <button type="button" onClick={() => openNew('K1')} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              New Declaration
            </button>
          )}
        </div>
      </div>

      {!canEdit && (
        <ReadOnlyNotice
          department="Kastam & LMW Declarations"
          ownerLabel="Logistics & Warehouse Head"
        />
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiBlock
          label="Import Value (K1)"
          value={formatMYR(totals.importMyr)}
          meta={`${k1List.length} import declaration${k1List.length === 1 ? '' : 's'}`}
        />
        <KpiBlock
          label="Export Value (K2)"
          value={formatMYR(totals.exportMyr)}
          meta={`${k2List.length} export declaration${k2List.length === 1 ? '' : 's'}`}
          tone="positive"
        />
        <KpiBlock
          label="Duty & SST Exempted"
          value={formatMYR(totals.taxExemptedMyr)}
          meta="LMW Sec. 65A exemption"
        />
        <KpiBlock
          label="Pending Clearance"
          value={String(totals.pendingCount)}
          meta="Submit M1/M2 by 28th next month"
          tone={totals.pendingCount > 0 ? 'warning' : 'neutral'}
        />
      </div>

      {/* Period Filter & Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            { key: 'declarations', label: 'All Declarations', count: periodDeclarations.length },
            { key: 'import', label: 'Import (K1)', count: k1List.length },
            { key: 'export', label: 'Export (K2)', count: k2List.length },
            { key: 'lmw', label: 'LMW (M1 / M2 / M4)' },
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'declarations' | 'import' | 'export' | 'lmw')}
        />
        <div className="flex flex-wrap items-center gap-2.5">
          {tab !== 'lmw' && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search form no, HS code..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-48"
              />
            </div>
          )}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={filterAllMonths}
              onChange={(e) => setFilterAllMonths(e.target.checked)}
              className="rounded border-slate-300"
            />
            All months
          </label>
          {!filterAllMonths && (
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            />
          )}
        </div>
      </div>

      {/* Quick Draft Helpers from PO / DO */}
      {canEdit && tab === 'declarations' && (unlinkedPOs.length > 0 || unlinkedShipments.length > 0) && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
              <ArrowDownLeft className="w-3.5 h-3.5 text-[#1D4ED8]" />
              Purchase Orders Ready for K1 Import ({unlinkedPOs.length})
            </p>
            {unlinkedPOs.length === 0 ? (
              <p className="text-xs text-slate-500">All Purchase Orders already have K1 entries.</p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {unlinkedPOs.slice(0, 5).map((po) => (
                  <div
                    key={po.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-slate-900">{po.poNumber}</span>
                      <span className="text-slate-500"> · {po.vendorName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openFromPo(po)}
                      className="text-[#1D4ED8] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      + Draft K1
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-700" />
              Delivery Orders Ready for K2 Export ({unlinkedShipments.length})
            </p>
            {unlinkedShipments.length === 0 ? (
              <p className="text-xs text-slate-500">All Delivery Orders already have K2 entries.</p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {unlinkedShipments.slice(0, 5).map((sh) => (
                  <div
                    key={sh.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-slate-900">{sh.doNumber}</span>
                      <span className="text-slate-500"> · {sh.customerName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openFromShipment(sh)}
                      className="text-emerald-700 font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      + Draft K2
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content */}
      {tab === 'declarations' &&
        renderDeclTable(
          periodDeclarations,
          'No Kastam declarations recorded yet',
          'Record K1 (Import), K2 (Export), K8/K9 (Transfer), or LMW Scrap declarations—or draft one directly from an open Purchase Order or Delivery Order above.',
        )}

      {tab === 'import' &&
        renderDeclTable(
          k1List,
          'No K1 Import declarations in this period',
          'Add a K1 Import declaration to populate your JKDM import submission report and LMW Lampiran M1 statement.',
        )}

      {tab === 'export' &&
        renderDeclTable(
          k2List,
          'No K2 Export declarations in this period',
          'Add a K2 Export declaration to populate your JKDM export submission report and LMW Lampiran M2 statement.',
        )}

      {tab === 'lmw' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-[#1D4ED8] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  LMW / Gudang Pengilangan Berlesen (GPB) Monthly &amp; Annual Returns
                </p>
                <p className="text-[11px] text-slate-500">
                  Lampiran M1 &amp; M2 are due to JKDM Industry Branch by the 28th of the following month. Lampiran M4 annual roll-up is due 31 January.
                </p>
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 shrink-0">
              {(['M1', 'M2', 'M4'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLmwSubTab(k)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    lmwSubTab === k
                      ? 'bg-white text-[#1D4ED8] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Lampiran {k}
                </button>
              ))}
            </div>
          </div>

          {lmwSubTab === 'M1' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Lampiran M1 — Penyata Bulanan Bahan Mentah / Komponen
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reconciles raw material stock balances against K1 Imports, K8 Transfers, and LMW Scrap/Disposal records.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Item Code</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right">Opening</th>
                      <th className="py-2.5 px-3 text-right">K1 Import</th>
                      <th className="py-2.5 px-3 text-right">K8 / Local</th>
                      <th className="py-2.5 px-3 text-right">Scrap / Disp.</th>
                      <th className="py-2.5 px-3 text-right">Closing Bal.</th>
                      <th className="py-2.5 px-3 text-right">Tax Exempt (RM)</th>
                      <th className="py-2.5 px-4">Form Refs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {m1Rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-500">
                          No raw materials or K1 declarations found for this period.
                        </td>
                      </tr>
                    ) : (
                      m1Rows.map((r) => (
                        <tr key={r.itemCode} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">{r.itemCode}</td>
                          <td className="py-2.5 px-3 text-slate-700">{r.description}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">{r.openingQty} {r.uom}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">{r.k1ImportQty}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">{r.localPurchaseQty}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-red-700">{r.scrapQty}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">{r.closingQty} {r.uom}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-800">{formatMYR(r.taxExemptedMyr)}</td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{r.k1Refs.join(', ') || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {lmwSubTab === 'M2' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Lampiran M2 — Penyata Bulanan Barang Keluaran Siap
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reconciles finished goods production output (Work Orders) against K2 Exports and K9 local releases.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Item Code</th>
                      <th className="py-2.5 px-3">Finished Goods</th>
                      <th className="py-2.5 px-3 text-right">Opening</th>
                      <th className="py-2.5 px-3 text-right">Production</th>
                      <th className="py-2.5 px-3 text-right">K2 Export</th>
                      <th className="py-2.5 px-3 text-right">Export Value (RM)</th>
                      <th className="py-2.5 px-3 text-right">Local / K9</th>
                      <th className="py-2.5 px-3 text-right">Closing Bal.</th>
                      <th className="py-2.5 px-4">Form Refs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {m2Rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-500">
                          No finished goods output or K2 export declarations found for this period.
                        </td>
                      </tr>
                    ) : (
                      m2Rows.map((r) => (
                        <tr key={r.itemCode} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">{r.itemCode}</td>
                          <td className="py-2.5 px-3 text-slate-700">{r.description}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">{r.openingQty} {r.uom}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">{r.productionQty}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-emerald-700">{r.k2ExportQty}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">{formatMYR(r.k2ExportMyr)}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">{r.localSalesQty}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">{r.closingQty} {r.uom}</td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{r.formRefs.join(', ') || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {lmwSubTab === 'M4' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Lampiran M4 — Annual LMW Statement Summary ({periodYear})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Monthly roll-up of K1 imports, K2 exports, duty/SST exemptions, and scrap disposal for annual auditor certification (due 31 Jan).
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Month</th>
                      <th className="py-2.5 px-3 text-right">K1 Forms</th>
                      <th className="py-2.5 px-3 text-right">Import Value (RM)</th>
                      <th className="py-2.5 px-3 text-right">K2 Forms</th>
                      <th className="py-2.5 px-3 text-right">Export Value (RM)</th>
                      <th className="py-2.5 px-3 text-right">Tax Exempt (RM)</th>
                      <th className="py-2.5 px-4 text-right">Scrap Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {m4Summary.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">
                          No declarations recorded in {periodYear} yet.
                        </td>
                      </tr>
                    ) : (
                      m4Summary.map((r) => (
                        <tr key={r.month} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{r.month}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">{r.k1Count}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">{formatMYR(r.importMyr)}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">{r.k2Count}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-emerald-700">{formatMYR(r.exportMyr)}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">{formatMYR(r.taxExemptedMyr)}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right text-red-700">{r.scrapQty}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Declaration Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit ${editing.formType} — ${editing.formNo}` : 'New Kastam / LMW Declaration'}
        subtitle="Record JKDM customs forms (K1 Import, K2 Export, K8/K9 Transfer, or Scrap) for monthly LMW reconciliation."
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Form Type" required>
              <select
                value={form.formType}
                onChange={(e) => {
                  const next = e.target.value as CustomsFormType;
                  setForm({
                    ...form,
                    formType: next,
                    dutyRatePct: next === 'K1' ? form.dutyRatePct || 5 : 0,
                    sstRatePct: next === 'K1' ? form.sstRatePct || 10 : 0,
                  });
                }}
                className={inputCls}
              >
                {(Object.keys(FORM_LABELS) as CustomsFormType[]).map((k) => (
                  <option key={k} value={k}>
                    {FORM_LABELS[k].title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kastam Form No" required>
              <input
                type="text"
                required
                value={form.formNo}
                onChange={(e) => setForm({ ...form, formNo: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Declaration Date" required>
              <input
                type="date"
                required
                value={form.declarationDate}
                onChange={(e) => setForm({ ...form, declarationDate: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={form.formType === 'K2' ? 'Customer / Consignee' : 'Supplier / Consignor'} required>
              <input
                type="text"
                required
                value={form.partyName}
                onChange={(e) => setForm({ ...form, partyName: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Reference (PO / DO No)">
              <input
                type="text"
                value={form.referenceNo}
                onChange={(e) => setForm({ ...form, referenceNo: e.target.value })}
                placeholder="e.g. PO-2027-401 or DO-2027-501"
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label={form.formType === 'K2' ? 'Destination Country' : 'Country of Origin'}>
              <input
                type="text"
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="JKDM Station / Port">
              <input
                type="text"
                value={form.customsStation}
                onChange={(e) => setForm({ ...form, customsStation: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="LMW License No">
              <input
                type="text"
                value={form.lmwLicenseNo}
                onChange={(e) => setForm({ ...form, lmwLicenseNo: e.target.value })}
                placeholder="e.g. LMW/PG/2026/001"
                className={`${inputCls} font-mono`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="HS / Tariff Code">
              <input
                type="text"
                value={form.hsCode}
                onChange={(e) => setForm({ ...form, hsCode: e.target.value })}
                placeholder="e.g. 7604.29"
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Item Code / SKU">
              <input
                type="text"
                list="kastam-sku-list"
                value={form.itemCode}
                onChange={(e) => setForm({ ...form, itemCode: e.target.value })}
                className={`${inputCls} font-mono`}
              />
              <datalist id="kastam-sku-list">
                {inventory.map((i) => (
                  <option key={i.id} value={i.sku}>{i.itemName}</option>
                ))}
              </datalist>
            </Field>
            <Field label="Status">
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as CustomsDeclarationStatus })}
                className={inputCls}
              >
                <option value="Draft">Draft</option>
                <option value="Submitted">Submitted to JKDM</option>
                <option value="Cleared">Cleared</option>
              </select>
            </Field>
          </div>

          <Field label="Goods Description" required>
            <input
              type="text"
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputCls}
            />
          </Field>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="Quantity" required>
              <input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="UOM" required>
              <input
                type="text"
                required
                value={form.uom}
                onChange={(e) => setForm({ ...form, uom: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Net Weight (kg)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.netWeightKg}
                onChange={(e) => setForm({ ...form, netWeightKg: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Currency">
              <select
                value={form.currency}
                onChange={(e) => {
                  const curr = e.target.value as CompanyCurrency;
                  setForm({
                    ...form,
                    currency: curr,
                    exchangeRateToMyr: DEFAULT_FX_TO_MYR[curr] || 1,
                  });
                }}
                className={inputCls}
              >
                <option value="MYR">MYR</option>
                <option value="USD">USD</option>
                <option value="SGD">SGD</option>
                <option value="EUR">EUR</option>
                <option value="JPY">JPY</option>
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label={`Declared Value (${form.currency})`}>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.declaredValue}
                onChange={(e) => setForm({ ...form, declaredValue: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="FX Rate to MYR">
              <input
                type="number"
                min={0.0001}
                step="0.0001"
                value={form.exchangeRateToMyr}
                onChange={(e) => setForm({ ...form, exchangeRateToMyr: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Duty Exempt %">
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={form.dutyRatePct}
                onChange={(e) => setForm({ ...form, dutyRatePct: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="SST Exempt %">
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={form.sstRatePct}
                onChange={(e) => setForm({ ...form, sstRatePct: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              Converted Value:{' '}
              <strong className="font-mono text-slate-900">{formatMYR(computedMyrValue)}</strong>
            </span>
            <span>
              Est. Duty + SST Exempted:{' '}
              <strong className="font-mono text-emerald-700">
                {formatMYR(computedTaxExemptedMyr)}
              </strong>
            </span>
          </div>

          <Field label="Notes / Exemption Remarks">
            <textarea
              rows={2}
              maxLength={400}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
            />
          </Field>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editing ? 'Update Declaration' : 'Save Declaration'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Print / Submission Summary Modal */}
      <Modal
        open={printOpen}
        title="JKDM Submission Report Preview"
        subtitle="Formatted for printing or saving as PDF for Royal Malaysian Customs review."
        onClose={() => setPrintOpen(false)}
        maxWidth="max-w-4xl"
      >
        <div className="space-y-5">
          <div className="border border-slate-300 rounded-lg p-5 bg-white space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Jabatan Kastam Diraja Malaysia (JKDM) Submission
                </p>
                <h3 className="text-base font-bold text-slate-900 mt-0.5">{reportTitle}</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {activeCompany?.name || 'Company Name'}
                  {activeCompany?.registrationNo ? ` (${activeCompany.registrationNo})` : ''}
                </p>
              </div>
              <div className="text-xs text-slate-600 sm:text-right font-mono">
                <p>Period: {tab === 'lmw' && lmwSubTab === 'M4' ? periodYear : filterAllMonths ? 'All Months' : periodMonth}</p>
                <p>Currency: MYR (RM)</p>
                <p>Generated: {new Date().toISOString().slice(0, 10)}</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-50 rounded p-2.5">
                <p className="text-slate-500">Total K1 Import (RM)</p>
                <p className="font-mono font-bold text-slate-900 mt-0.5">{formatMYR(totals.importMyr)}</p>
              </div>
              <div className="bg-slate-50 rounded p-2.5">
                <p className="text-slate-500">Total K2 Export (RM)</p>
                <p className="font-mono font-bold text-slate-900 mt-0.5">{formatMYR(totals.exportMyr)}</p>
              </div>
              <div className="bg-slate-50 rounded p-2.5">
                <p className="text-slate-500">Duty + SST Exempted (RM)</p>
                <p className="font-mono font-bold text-emerald-700 mt-0.5">{formatMYR(totals.taxExemptedMyr)}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              {tab === 'import'
                ? `${k1List.length} K1 Import declarations included.`
                : tab === 'export'
                  ? `${k2List.length} K2 Export declarations included.`
                  : tab === 'lmw'
                    ? lmwSubTab === 'M1'
                      ? `${m1Rows.length} raw material / component lines included.`
                      : lmwSubTab === 'M2'
                        ? `${m2Rows.length} finished goods lines included.`
                        : `${m4Summary.length} monthly periods summarized for ${periodYear}.`
                    : `${periodDeclarations.length} total declarations included.`}
              {' '}Use Export CSV for spreadsheet submission to your customs broker or auditor.
            </p>

            <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-slate-600">
              <div className="border-t border-slate-400 pt-2">
                <p className="font-semibold text-slate-900">Disediakan Oleh (Prepared By)</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Name / IC / Designation / Date</p>
              </div>
              <div className="border-t border-slate-400 pt-2">
                <p className="font-semibold text-slate-900">Disahkan Oleh (Authorized Officer)</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Company Stamp / Signature / Date</p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            {canExportCsv && (
              <button type="button" onClick={handleExportCurrentCsv} className={btnSecondary}>
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            )}
            <button type="button" onClick={() => window.print()} className={btnPrimary}>
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
