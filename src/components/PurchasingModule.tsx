import React, { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  Send,
  History,
  Check,
  X,
  Download,
  AlertTriangle,
  ArrowRight,
  FileText,
  Mail,
  Copy,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react';
import { generateDocId, useErp } from '../context/ErpContext';
import { downloadCsv } from '../utils/exportCsv';
import { buildPoMailtoUrl, generatePurchaseOrderPdf } from '../utils/poPdf';
import {
  formatApprovalLimitSummary,
  isBuyItemType,
  type CompanyCurrency,
  type MaterialPriceQuote,
  type PurchaseOrder,
  type PurchaseOrderStatus,
  type PurchaseRequisition,
  type Vendor,
} from '../types/erp';
import { formatUserFriendlyError } from '../firebase/errors';
import { inferItemType } from '../utils/bomTree';
import { MaterialSourcingTab } from './MaterialSourcingTab';
import {
  findEngineeringItemByCode,
  MaterialCodeLookupField,
} from './MaterialCodeLookupField';
import {
  AuditDiffModal,
  btnPrimary,
  btnSecondary,
  EmptyState,
  Field,
  formatCurrency,
  inputCls,
  Modal,
  ModuleTabs,
  ReadOnlyNotice,
  StatusText,
} from './ui/Primitives';

export function PurchasingModule({ onOpenEngineering }: { onOpenEngineering?: () => void } = {}) {
  const {
    purchaseRequisitions,
    purchaseOrders,
    vendors,
    boms,
    materialPrices,
    workOrders,
    salesOrders,
    auditLogs,
    profile,
    activeCompany,
    securitySettings,
    isRealAdmin,
    previewRole,
    canManage,
    canApproveDept,
    canApprovePoAmount,
    canManageMaster,
    createRecord,
    updateRecord,
    deleteRecord,
    approvePartyRecord,
    previewNextDocumentNumber,
    consumeDocumentNumber,
    canExportCsv,
    notify,
  } = useErp();

  const canPo = canManage('purchasing_head');
  const canEditVendors = canManageMaster('vendors');
  const canEditBoms = canManageMaster('boms');
  const isPurchasingHead = canApproveDept('purchasing_head');
  const isApprover = isRealAdmin && !previewRole;
  const defaultCurrency = (activeCompany?.currency || 'USD') as CompanyCurrency;
  const myApprovalLimitText = formatApprovalLimitSummary(
    isPurchasingHead || isApprover,
    profile?.approvalLevel,
    profile?.approvalLimit,
    profile?.unlimitedApproval,
    defaultCurrency,
    isApprover,
  );
  const [historyTarget, setHistoryTarget] = useState<Vendor | null>(null);
  const [tab, setTab] = useState<'pos' | 'prs' | 'sourcing' | 'vendors'>('pos');
  const [openQuoteSignal, setOpenQuoteSignal] = useState(0);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // PO Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [convertingPr, setConvertingPr] = useState<PurchaseRequisition | null>(null);
  const [poForm, setPoForm] = useState({
    poNumber: '',
    vendorId: '',
    linkedWoId: '',
    linkedPrId: '',
    linkedPrNumber: '',
    itemCode: '',
    materialDesc: '',
    quantity: 10,
    unitPrice: 50,
    currency: defaultCurrency as CompanyCurrency,
    expectedDate: '2027-01-18',
    notes: '',
    status: 'Draft' as PurchaseOrderStatus,
  });

  // PO Reject Modal
  const [rejectTarget, setRejectTarget] = useState<PurchaseOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Approved PO PDF & Email Dispatch Modal
  const [dispatchPo, setDispatchPo] = useState<PurchaseOrder | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Vendor Modal
  const [vendModalOpen, setVendModalOpen] = useState(false);
  const [editingVend, setEditingVend] = useState<Vendor | null>(null);
  const [vendForm, setVendForm] = useState({
    code: '',
    companyName: '',
    category: 'Raw Aluminum & Steel',
    contactPerson: '',
    email: '',
    phone: '',
    paymentTerms: 'Net 30',
    leadTimeDays: 7,
    rating: 4.5,
    status: 'Approved' as Vendor['status'],
  });

  const filteredPOs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseOrders.filter((p) => {
      if (!q) return true;
      return (
        p.poNumber.toLowerCase().includes(q) ||
        p.vendorName.toLowerCase().includes(q) ||
        (p.itemCode || '').toLowerCase().includes(q) ||
        p.materialDesc.toLowerCase().includes(q) ||
        p.linkedWoNumber.toLowerCase().includes(q)
      );
    });
  }, [purchaseOrders, search]);

  const matchedPoBom = useMemo(
    () => findEngineeringItemByCode(poForm.itemCode, boms),
    [poForm.itemCode, boms],
  );
  const isPoBuyItem = Boolean(matchedPoBom && isBuyItemType(inferItemType(matchedPoBom)));

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors.filter((v) => {
      if (!q) return true;
      return (
        v.code.toLowerCase().includes(q) ||
        v.companyName.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q)
      );
    });
  }, [vendors, search]);

  const pendingPrs = useMemo(
    () =>
      purchaseRequisitions
        .filter((pr) => pr.status === 'Pending PO')
        .sort((a, b) => a.suggestedOrderByDate.localeCompare(b.suggestedOrderByDate)),
    [purchaseRequisitions],
  );

  const pendingApprovalPOs = useMemo(
    () => purchaseOrders.filter((p) => p.status === 'Pending Approval'),
    [purchaseOrders],
  );

  const filteredPRs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...purchaseRequisitions]
      .filter((pr) => {
        if (!q) return true;
        return (
          pr.prNumber.toLowerCase().includes(q) ||
          pr.itemCode.toLowerCase().includes(q) ||
          pr.materialName.toLowerCase().includes(q) ||
          pr.linkedWoNumber.toLowerCase().includes(q) ||
          pr.preferredVendorName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.status === 'Pending PO' && b.status !== 'Pending PO') return -1;
        if (b.status === 'Pending PO' && a.status !== 'Pending PO') return 1;
        return a.suggestedOrderByDate.localeCompare(b.suggestedOrderByDate);
      });
  }, [purchaseRequisitions, search]);

  const openDispatchModal = (po: PurchaseOrder) => {
    const vendor = vendors.find((v) => v.id === po.vendorId);
    const cur = po.currency || defaultCurrency;
    const to = po.emailedTo || po.vendorEmail || vendor?.email || '';
    const cc = po.ccEmail || securitySettings.poInternalCcEmail || activeCompany?.contactEmail || '';
    const companyName = activeCompany?.name || 'ForgeLine Manufacturing';
    setDispatchPo(po);
    setEmailTo(to);
    setEmailCc(cc);
    setEmailSubject(`Approved Purchase Order ${po.poNumber} — ${companyName}`);
    setEmailBody(
      [
        `Dear ${vendor?.contactPerson || po.vendorName},`,
        '',
        `Please find attached our approved Purchase Order ${po.poNumber} for the following order:`,
        '',
        `• Material: ${po.itemCode && !po.materialDesc.toUpperCase().includes(po.itemCode.toUpperCase()) ? `${po.itemCode} — ${po.materialDesc}` : po.materialDesc}`,
        `• Quantity: ${po.quantity}`,
        `• Unit Price: ${formatCurrency(po.unitPrice, cur)}`,
        `• Total Amount: ${formatCurrency(po.totalAmount, cur)}`,
        `• Expected Delivery Date: ${po.expectedDate}`,
        po.linkedPrNumber ? `• Reference PR: ${po.linkedPrNumber}` : '',
        po.linkedWoNumber ? `• Reference WO: ${po.linkedWoNumber}` : '',
        '',
        'Kindly acknowledge receipt of this Purchase Order and confirm your delivery schedule.',
        '',
        `Best regards,`,
        `${po.approvedBy || profile?.displayName || 'Purchasing Department'}`,
        companyName,
      ]
        .filter((line) => line !== undefined)
        .join('\n')
        .replace(/\n{3,}/g, '\n\n'),
    );
  };

  const openNewPo = () => {
    setEditingPo(null);
    setConvertingPr(null);
    setPoForm({
      poNumber: previewNextDocumentNumber('purchaseOrder').number,
      vendorId: vendors[0]?.id || '',
      linkedWoId: '',
      linkedPrId: '',
      linkedPrNumber: '',
      itemCode: '',
      materialDesc: '',
      quantity: 10,
      unitPrice: 100,
      currency: defaultCurrency,
      expectedDate: '2027-01-20',
      notes: '',
      status: 'Draft',
    });
    setPoModalOpen(true);
  };

  const openPoFromPr = (pr: PurchaseRequisition) => {
    const matchedVendor =
      vendors.find((v) => v.id === pr.preferredVendorId) ||
      vendors.find((v) => v.status === 'Approved') ||
      vendors[0];
    const matchedBom = findEngineeringItemByCode(pr.itemCode, boms);
    setEditingPo(null);
    setConvertingPr(pr);
    setPoForm({
      poNumber: previewNextDocumentNumber('purchaseOrder').number,
      vendorId: matchedVendor?.id || '',
      linkedWoId: pr.linkedWoId || '',
      linkedPrId: pr.id,
      linkedPrNumber: pr.prNumber,
      itemCode: matchedBom ? matchedBom.itemCode : pr.itemCode,
      materialDesc: matchedBom ? (pr.materialName.trim() || matchedBom.partName).slice(0, 180) : '',
      quantity: Math.max(1, pr.suggestedOrderQty),
      unitPrice: pr.estimatedUnitPrice,
      currency: pr.currency || defaultCurrency,
      expectedDate: pr.requiredDate || '2027-01-20',
      notes: pr.notes || `Converted from ${pr.prNumber}.`,
      status: securitySettings.poApprovalRequired ? 'Pending Approval' : 'Draft',
    });
    setPoModalOpen(true);
  };

  const openPoFromQuote = (quote: MaterialPriceQuote) => {
    const eta = new Date();
    eta.setDate(eta.getDate() + Math.max(1, quote.leadTimeDays || 7));
    const matchedBom = findEngineeringItemByCode(quote.materialCode, boms);
    const isBuy = Boolean(matchedBom && isBuyItemType(inferItemType(matchedBom)));
    setEditingPo(null);
    setConvertingPr(null);
    setPoForm({
      poNumber: previewNextDocumentNumber('purchaseOrder').number,
      vendorId: quote.vendorId,
      linkedWoId: '',
      linkedPrId: '',
      linkedPrNumber: '',
      itemCode: matchedBom ? matchedBom.itemCode : quote.materialCode,
      materialDesc: matchedBom
        ? (isBuy && quote.materialName.trim() ? quote.materialName : matchedBom.partName).slice(0, 180)
        : '',
      quantity: Math.max(1, quote.moq || 1),
      unitPrice: quote.unitPrice,
      currency: quote.currency || defaultCurrency,
      expectedDate: eta.toISOString().slice(0, 10),
      notes: `Quote ref: ${quote.quoteRef || '-'}`,
      status: 'Draft',
    });
    setPoModalOpen(true);
  };

  const openEditPo = (p: PurchaseOrder) => {
    const directMatch = p.itemCode ? findEngineeringItemByCode(p.itemCode, boms) : undefined;
    const prefixCode = p.materialDesc.split('—')[0]?.trim() || '';
    const prefixMatch = !directMatch && prefixCode ? findEngineeringItemByCode(prefixCode, boms) : undefined;
    const resolvedMatch = directMatch || prefixMatch;
    const keepExistingDesc = Boolean(
      resolvedMatch && (isBuyItemType(inferItemType(resolvedMatch)) || p.linkedPrId),
    );
    setEditingPo(p);
    setConvertingPr(null);
    setPoForm({
      poNumber: p.poNumber,
      vendorId: p.vendorId,
      linkedWoId: p.linkedWoId,
      linkedPrId: p.linkedPrId || '',
      linkedPrNumber: p.linkedPrNumber || '',
      itemCode: resolvedMatch ? resolvedMatch.itemCode : p.itemCode || '',
      materialDesc: resolvedMatch
        ? (keepExistingDesc && p.materialDesc.trim() ? p.materialDesc : resolvedMatch.partName).slice(0, 180)
        : '',
      quantity: p.quantity,
      unitPrice: p.unitPrice,
      currency: p.currency || defaultCurrency,
      expectedDate: p.expectedDate,
      notes: p.notes || '',
      status: p.status,
    });
    setPoModalOpen(true);
  };

  const savePo = async (e: React.FormEvent) => {
    e.preventDefault();
    const vendor = vendors.find((v) => v.id === poForm.vendorId);
    if (!vendor) {
      notify('error', 'Select an approved vendor from the Vendors Master registry.');
      return;
    }
    const verifiedBom = findEngineeringItemByCode(poForm.itemCode, boms);
    if (!verifiedBom) {
      notify(
        'error',
        `Material code "${poForm.itemCode.trim() || '(blank)'}" does not exist in Engineering Items. Ask the Engineering Admin to create it first.`,
      );
      return;
    }
    const wo = workOrders.find((w) => w.id === poForm.linkedWoId);
    setSaving(true);
    try {
      const qty = Math.max(1, Number(poForm.quantity) || 1);
      const unitPrice = Math.max(0, Number(poForm.unitPrice) || 0);
      const totalAmount = Math.round(qty * unitPrice * 100) / 100;
      const nextStatus: PurchaseOrderStatus =
        securitySettings.poApprovalRequired &&
        (poForm.status === 'Approved' || poForm.status === 'Issued') &&
        !editingPo &&
        !canApprovePoAmount(totalAmount)
          ? 'Pending Approval'
          : poForm.status;

      const allowCustomPoDesc = isBuyItemType(inferItemType(verifiedBom)) || Boolean(poForm.linkedPrId);
      const finalPoDesc = allowCustomPoDesc
        ? (poForm.materialDesc.trim() || verifiedBom.partName.trim()).slice(0, 180)
        : verifiedBom.partName.trim().slice(0, 180);

      const payload: Record<string, unknown> = {
        vendorId: vendor.id,
        vendorName: vendor.companyName,
        vendorEmail: (vendor.email || '').slice(0, 180),
        linkedWoId: wo?.id || '',
        linkedWoNumber: wo?.woNumber || '',
        linkedPrId: poForm.linkedPrId || '',
        linkedPrNumber: poForm.linkedPrNumber || '',
        itemCode: verifiedBom.itemCode.trim().slice(0, 40),
        materialDesc: finalPoDesc,
        quantity: qty,
        unitPrice,
        currency: poForm.currency,
        totalAmount,
        expectedDate: poForm.expectedDate.trim().slice(0, 32),
        notes: poForm.notes.trim().slice(0, 400),
        status: nextStatus,
      };
      if (nextStatus === 'Pending Approval') {
        payload.submittedBy = (profile?.displayName || 'Purchaser').slice(0, 120);
        payload.rejectionReason = '';
      }
      if (editingPo) {
        await updateRecord('purchaseOrders', editingPo.id, payload);
        notify('success', `Updated ${editingPo.poNumber}.`);
      } else {
        const finalPoNumber = await consumeDocumentNumber('purchaseOrder', poForm.poNumber);
        const newPoId = generateDocId('po');
        await createRecord('purchaseOrders', newPoId, {
          poNumber: finalPoNumber.trim().slice(0, 40),
          ...payload,
        });
        if (convertingPr) {
          await updateRecord('purchaseRequisitions', convertingPr.id, {
            status: 'Converted to PO',
            convertedPoId: newPoId,
            convertedPoNumber: finalPoNumber.trim().slice(0, 40),
          });
        }
        notify(
          'success',
          convertingPr
            ? `Converted ${convertingPr.prNumber} to ${finalPoNumber}${nextStatus === 'Pending Approval' ? ' and submitted for Manager approval.' : '.'}`
            : `Created ${finalPoNumber}.`,
        );
      }
      setPoModalOpen(false);
      setConvertingPr(null);
      if (tab === 'prs') setTab('pos');
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const submitPoForApproval = async (p: PurchaseOrder) => {
    try {
      await updateRecord('purchaseOrders', p.id, {
        status: 'Pending Approval',
        submittedBy: (profile?.displayName || 'Purchaser').slice(0, 120),
        rejectionReason: '',
      });
      notify('success', `${p.poNumber} submitted for Purchasing Manager approval.`);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const approvePo = async (p: PurchaseOrder) => {
    if (!canApprovePoAmount(p.totalAmount)) {
      notify('error', `PO value exceeds your approval authority (${myApprovalLimitText}).`);
      return;
    }
    const approvedBy = (profile?.displayName || 'Approver').slice(0, 120);
    const approvedLevel = (
      isApprover ? 'System Admin' : profile?.approvalLevel?.trim() || 'Dept. Head'
    ).slice(0, 40);
    const approvedAt = new Date().toISOString();
    try {
      await updateRecord('purchaseOrders', p.id, {
        status: 'Approved',
        approvedBy,
        approvedLevel,
        approvedAt,
        rejectionReason: '',
      });
      const updatedPo: PurchaseOrder = {
        ...p,
        status: 'Approved',
        approvedBy,
        approvedLevel,
        approvedAt,
        rejectionReason: '',
      };
      notify('success', `${p.poNumber} approved. Ready to download PDF & email supplier.`);
      openDispatchModal(updatedPo);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    }
  };

  const confirmRejectPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setSaving(true);
    try {
      await updateRecord('purchaseOrders', rejectTarget.id, {
        status: 'Rejected',
        rejectionReason: rejectReason.trim().slice(0, 300) || 'Rejected by approver',
      });
      notify('success', `${rejectTarget.poNumber} returned as Rejected.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const markPoIssued = async () => {
    if (!dispatchPo) return;
    setSaving(true);
    try {
      const issuedAt = new Date().toISOString();
      await updateRecord('purchaseOrders', dispatchPo.id, {
        status: 'Issued',
        emailedTo: emailTo.trim().slice(0, 180),
        ccEmail: emailCc.trim().slice(0, 180),
        issuedAt,
      });
      notify('success', `${dispatchPo.poNumber} marked as Issued to ${emailTo || dispatchPo.vendorName}.`);
      setDispatchPo(null);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCopyDispatchEmail = async () => {
    const text = `To: ${emailTo}\nCC: ${emailCc}\nSubject: ${emailSubject}\n\n${emailBody}`;
    try {
      await navigator.clipboard.writeText(text);
      notify('success', 'Email text copied to clipboard.');
    } catch {
      notify('info', 'Select and copy the email message manually.');
    }
  };

  const issuePo = async (p: PurchaseOrder) => {
    if (securitySettings.poApprovalRequired && p.status === 'Draft') {
      await submitPoForApproval(p);
      return;
    }
    openDispatchModal(p);
  };

  const openNewVend = () => {
    setEditingVend(null);
    setVendForm({
      code: previewNextDocumentNumber('vendor').number,
      companyName: '',
      category: 'Raw Aluminum & Steel',
      contactPerson: '',
      email: '',
      phone: '',
      paymentTerms: 'Net 30',
      leadTimeDays: 7,
      rating: 4.5,
      status: 'Approved',
    });
    setVendModalOpen(true);
  };

  const openEditVend = (v: Vendor) => {
    setEditingVend(v);
    setVendForm({
      code: v.code,
      companyName: v.companyName,
      category: v.category,
      contactPerson: v.contactPerson,
      email: v.email,
      phone: v.phone,
      paymentTerms: v.paymentTerms,
      leadTimeDays: v.leadTimeDays,
      rating: v.rating,
      status: v.status,
    });
    setVendModalOpen(true);
  };

  const saveVend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: vendForm.code.trim().slice(0, 32),
        companyName: vendForm.companyName.trim().slice(0, 140),
        category: vendForm.category.trim().slice(0, 60),
        contactPerson: vendForm.contactPerson.trim().slice(0, 120),
        email: vendForm.email.trim().slice(0, 180),
        phone: vendForm.phone.trim().slice(0, 40),
        paymentTerms: vendForm.paymentTerms.trim().slice(0, 40),
        leadTimeDays: Math.max(0, Number(vendForm.leadTimeDays) || 0),
        rating: Math.min(5, Math.max(0, Number(vendForm.rating) || 0)),
        status: vendForm.status,
      };
      if (editingVend) {
        await updateRecord('vendors', editingVend.id, payload);
        notify('success', `Updated vendor ${payload.companyName}.`);
      } else {
        const finalCode = await consumeDocumentNumber('vendor', vendForm.code);
        await createRecord('vendors', generateDocId('vend'), {
          ...payload,
          code: finalCode.trim().slice(0, 32),
          approvalStatus: isApprover ? 'Approved' : 'Pending Approval',
          approvedBy: isApprover ? (profile?.displayName || 'System Admin') : '',
        });
        notify(
          'success',
          isApprover
            ? `Added and approved vendor ${payload.companyName} (${finalCode}).`
            : `Submitted ${payload.companyName} (${finalCode}) for Admin approval.`,
        );
      }
      setVendModalOpen(false);
    } catch (err) {
      notify('error', formatUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Purchasing</h1>
          <p className="text-sm text-slate-500 mt-1">
            Source raw materials from suppliers, update purchase prices, issue Purchase Orders, and govern vendor master data.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {canExportCsv &&
            ((tab === 'pos' && filteredPOs.length > 0) ||
              (tab === 'vendors' && filteredVendors.length > 0)) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'pos') {
                  downloadCsv(
                    'forgeline-purchase-orders',
                    ['PO No', 'Vendor', 'Material Code', 'Material Description', 'Linked WO', 'Qty', 'Unit Price', 'Total', 'ETA', 'Status'],
                    filteredPOs.map((p) => [
                      p.poNumber,
                      p.vendorName,
                      p.itemCode || '',
                      p.materialDesc,
                      p.linkedWoNumber,
                      p.quantity,
                      p.unitPrice,
                      p.totalAmount,
                      p.expectedDate,
                      p.status,
                    ]),
                  );
                } else {
                  downloadCsv(
                    'forgeline-vendors',
                    ['Code', 'Company', 'Category', 'Contact Person', 'Email', 'Phone', 'Terms', 'Lead Time (d)', 'Rating', 'Approval', 'Status'],
                    filteredVendors.map((v) => [
                      v.code,
                      v.companyName,
                      v.category,
                      v.contactPerson,
                      v.email,
                      v.phone,
                      v.paymentTerms,
                      v.leadTimeDays,
                      v.rating,
                      v.approvalStatus || 'Approved',
                      v.status,
                    ]),
                  );
                }
              }}
              className={btnSecondary}
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {tab !== 'prs' && (tab === 'pos' ? canPo : canEditVendors) && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'pos') openNewPo();
                else if (tab === 'sourcing') setOpenQuoteSignal((n) => n + 1);
                else openNewVend();
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              {tab === 'pos'
                ? 'New Purchase Order'
                : tab === 'sourcing'
                  ? 'Add Material Quote'
                  : 'Add Vendor'}
            </button>
          )}
        </div>
      </div>

      {(tab === 'pos' || tab === 'prs') && !canPo && (
        <ReadOnlyNotice department="Purchase Orders & PRs" ownerLabel="Purchasing Department" />
      )}
      {tab === 'sourcing' && !canEditVendors && (
        <ReadOnlyNotice department="Raw Material Sourcing & Prices" ownerLabel="Vendors Master" />
      )}
      {tab === 'vendors' && !canEditVendors && (
        <ReadOnlyNotice department="Vendors Master" ownerLabel="Vendors Master" />
      )}

      {/* PR -> PO Conversion Prompt Banner */}
      {tab === 'pos' && pendingPrs.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-blue-50 border border-blue-200">
          <div className="flex items-start gap-2.5">
            <ClipboardList className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-semibold text-slate-900">
                {pendingPrs.length} Purchase {pendingPrs.length === 1 ? 'Requisition' : 'Requisitions'} ready to convert to PO
              </p>
              <p className="text-slate-600 mt-0.5">
                Raised by Planning based on Work Order required dates and material lead times.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('prs')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-blue-300 rounded-lg text-[#1D4ED8] hover:bg-blue-100/50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Convert PRs to PO
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* PO Approval Prompt Banner for Managers/Admins */}
      {tab === 'pos' && (isPurchasingHead || isApprover) && pendingApprovalPOs.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-semibold text-amber-900">
                {pendingApprovalPOs.length} Purchase {pendingApprovalPOs.length === 1 ? 'Order' : 'Orders'} awaiting manager approval
              </p>
              <p className="text-amber-800/80 mt-0.5">
                Your approval limit: <strong>{myApprovalLimitText}</strong>. Approved POs generate a downloadable PDF and pre-filled supplier email with internal CC.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ModuleTabs
          tabs={[
            { key: 'pos', label: 'Purchase Orders', count: purchaseOrders.length },
            { key: 'prs', label: 'Purchase Requisitions', count: pendingPrs.length || purchaseRequisitions.length },
            { key: 'sourcing', label: 'Raw Material Sourcing', count: materialPrices.length },
            { key: 'vendors', label: 'Vendors Master', count: vendors.length },
          ]}
          active={tab}
          onChange={(k) => setTab(k as 'pos' | 'prs' | 'sourcing' | 'vendors')}
        />
        {tab !== 'sourcing' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] w-52"
            />
          </div>
        )}
      </div>

      {tab === 'sourcing' ? (
        <MaterialSourcingTab
          canEditSourcing={canEditVendors}
          canPo={canPo}
          openCreateSignal={openQuoteSignal}
          onCreatePoFromQuote={openPoFromQuote}
        />
      ) : tab === 'prs' ? (
        filteredPRs.length === 0 ? (
          <EmptyState
            title="No purchase requisitions received"
            description="When Planning raises a PR from backward-scheduled Work Order material demand, it will appear here for PO conversion."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">PR No</th>
                    <th className="py-2.5 px-3">Material & WO</th>
                    <th className="py-2.5 px-3">Preferred Vendor</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Est. Total</th>
                    <th className="py-2.5 px-3">Order By / Req</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPRs.map((pr) => (
                    <tr key={pr.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {pr.prNumber}
                        {pr.isUrgent && (
                          <span className="block text-[10px] font-sans font-semibold text-red-700">
                            Urgent
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{pr.materialName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {pr.itemCode} · {pr.linkedWoNumber || 'General'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-700">{pr.preferredVendorName}</td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {pr.suggestedOrderQty} {pr.uom}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {formatCurrency(pr.estimatedTotal, pr.currency)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                        <div>By: {pr.suggestedOrderByDate}</div>
                        <div className="text-slate-400">Req: {pr.requiredDate}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusText status={pr.status} />
                        {pr.convertedPoNumber && (
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {pr.convertedPoNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canPo && pr.status === 'Pending PO' ? (
                          <button
                            type="button"
                            onClick={() => openPoFromPr(pr)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF] cursor-pointer"
                          >
                            Convert to PO
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {pr.convertedPoNumber ? 'Linked' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : tab === 'pos' ? (
        filteredPOs.length === 0 ? (
          <EmptyState
            title="No purchase orders found"
            description="Issue purchase orders for raw stock, CNC billet, sheet metal, servo kits, or subcontract finishing."
            actionLabel={canPo ? 'Create Purchase Order' : undefined}
            onAction={canPo ? openNewPo : undefined}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">PO No</th>
                    <th className="py-2.5 px-4">Vendor</th>
                    <th className="py-2.5 px-4">Material Description</th>
                    <th className="py-2.5 px-3">Ref (PR / WO)</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3">ETA</th>
                    <th className="py-2.5 px-3">Status / Approval</th>
                    {canPo && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPOs.map((p) => {
                    const poCurrency = p.currency || defaultCurrency;
                    const withinMyLimit = canApprovePoAmount(p.totalAmount);
                    return (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {p.poNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-800 whitespace-nowrap">{p.vendorName}</td>
                      <td className="py-3 px-4 text-slate-700 max-w-[260px]">
                        <div className="truncate font-medium text-slate-900">{p.materialDesc}</div>
                        {p.itemCode && (
                          <div className="text-[11px] font-mono text-slate-500">{p.itemCode}</div>
                        )}
                        {p.status === 'Rejected' && p.rejectionReason && (
                          <div className="mt-0.5 text-[10px] text-red-700 font-medium line-clamp-1" title={p.rejectionReason}>
                            Rejected: {p.rejectionReason}
                          </div>
                        )}
                        {(() => {
                          if (!p.linkedWoId) return null;
                          const wo = workOrders.find((w) => w.id === p.linkedWoId);
                          if (!wo) return null;
                          const so = salesOrders.find((s) => s.id === wo.salesOrderId);
                          const remark = wo.remarks || so?.leadTimeAlertRemark || '';
                          const isAlert = Boolean(wo.leadTimeAlert || so?.leadTimeAlert);
                          if (!remark) return null;
                          return (
                            <div
                              className={`mt-0.5 flex items-start gap-1 text-[10px] leading-snug ${
                                isAlert ? 'text-amber-800 font-medium' : 'text-slate-500'
                              }`}
                              title={remark}
                            >
                              {isAlert && <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />}
                              <span className="line-clamp-1">{remark}</span>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {p.linkedPrNumber && <div>{p.linkedPrNumber}</div>}
                        <div>{p.linkedWoNumber || (p.linkedPrNumber ? '' : '—')}</div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700">
                        {p.quantity}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 font-medium whitespace-nowrap">
                        {formatCurrency(p.totalAmount, poCurrency)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {p.expectedDate}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusText status={p.status} />
                        {p.approvedBy && (p.status === 'Approved' || p.status === 'Issued' || p.status === 'Received' || p.status === 'Partially Received' || p.status === 'Closed') && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            by {p.approvedBy}{p.approvedLevel ? ` (${p.approvedLevel})` : ''}
                          </div>
                        )}
                      </td>
                      {canPo && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {(p.status === 'Draft' || p.status === 'Rejected') && (
                              <button
                                type="button"
                                onClick={() => void issuePo(p)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-blue-50 rounded cursor-pointer"
                              >
                                <Send className="w-3 h-3" />
                                {securitySettings.poApprovalRequired ? 'Submit' : 'Issue'}
                              </button>
                            )}
                            {p.status === 'Pending Approval' && (
                              withinMyLimit ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void approvePo(p)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded cursor-pointer"
                                    title="Approve PO and dispatch PDF email"
                                  >
                                    <Check className="w-3 h-3" />
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectTarget(p);
                                      setRejectReason('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                    title="Reject PO"
                                  >
                                    <X className="w-3 h-3" />
                                    Reject
                                  </button>
                                </>
                              ) : (
                                <span
                                  className="text-[10px] font-medium text-amber-700 px-1.5"
                                  title={`Your limit: ${myApprovalLimitText}`}
                                >
                                  {isPurchasingHead ? 'Exceeds limit' : 'Awaiting Mgr'}
                                </span>
                              )
                            )}
                            {(p.status === 'Approved' || p.status === 'Issued') && (
                              <button
                                type="button"
                                onClick={() => openDispatchModal(p)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded cursor-pointer"
                                title="Download PDF & email supplier with internal CC"
                              >
                                <FileText className="w-3 h-3" />
                                PDF / Email
                              </button>
                            )}
                            {(p.status === 'Draft' || p.status === 'Rejected' || p.status === 'Pending Approval' || isApprover) && p.status !== 'Closed' && (
                              <button
                                type="button"
                                onClick={() => openEditPo(p)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(p.status === 'Draft' || p.status === 'Rejected') && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('purchaseOrders', p.id)
                                    .then(() => notify('success', `Deleted ${p.poNumber}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredVendors.length === 0 ? (
        <EmptyState
          title="No vendors registered"
          description="Only authorized editors can create or modify vendor contacts. New entries start pending Admin approval."
          actionLabel={canEditVendors ? 'Add First Vendor' : undefined}
          onAction={canEditVendors ? openNewVend : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Company & Category</th>
                  <th className="py-2.5 px-4">Contact</th>
                  <th className="py-2.5 px-4">Terms</th>
                  <th className="py-2.5 px-4 text-right">Lead Time</th>
                  <th className="py-2.5 px-4 text-right">Rating</th>
                  <th className="py-2.5 px-4">Approval</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredVendors.map((v) => {
                  const approval = v.approvalStatus || 'Approved';
                  return (
                    <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {v.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{v.companyName}</div>
                        <div className="text-slate-500">{v.category}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{v.contactPerson}</div>
                        <div className="text-slate-500">{v.email} · {v.phone}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{v.paymentTerms}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {v.leadTimeDays}d
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                        {v.rating.toFixed(1)} / 5
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={approval} />
                        {v.approvedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[120px]">
                            by {v.approvedBy}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={v.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isApprover && approval !== 'Approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                void approvePartyRecord('vendors', v.id, 'Approved').catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              title="Approve vendor"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isApprover && approval === 'Pending Approval' && (
                            <button
                              type="button"
                              onClick={() =>
                                void approvePartyRecord('vendors', v.id, 'Rejected').catch((e) =>
                                  notify('error', formatUserFriendlyError(e)),
                                )
                              }
                              className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="Reject vendor"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(v)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                            title="View audit history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {canEditVendors && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditVend(v)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                title="Edit vendor"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteRecord('vendors', v.id)
                                    .then(() => notify('success', `Deleted ${v.companyName}.`))
                                    .catch((e) => notify('error', formatUserFriendlyError(e)))
                                }
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                title="Delete vendor"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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

      {/* PO Modal */}
      <Modal
        open={poModalOpen}
        title={editingPo ? `Edit ${editingPo.poNumber}` : 'New Purchase Order'}
        subtitle="Select an approved vendor from the Purchasing master registry."
        onClose={() => setPoModalOpen(false)}
      >
        <form onSubmit={(e) => void savePo(e)} className="space-y-4">
          {!editingPo && materialPrices.some((m) => m.unitPrice > 0) && (
            <Field label="Apply Sourced Material Price (Optional)">
              <select
                value=""
                onChange={(e) => {
                  const picked = materialPrices.find((m) => m.id === e.target.value);
                  if (!picked) return;
                  const eta = new Date();
                  eta.setDate(eta.getDate() + Math.max(1, picked.leadTimeDays || 7));
                  const matchedBom = findEngineeringItemByCode(picked.materialCode, boms);
                  setPoForm({
                    ...poForm,
                    vendorId: picked.vendorId,
                    itemCode: matchedBom ? matchedBom.itemCode : picked.materialCode,
                    materialDesc: matchedBom ? matchedBom.partName.slice(0, 180) : '',
                    unitPrice: picked.unitPrice,
                    currency: picked.currency || poForm.currency,
                    quantity: Math.max(1, picked.moq || poForm.quantity),
                    expectedDate: eta.toISOString().slice(0, 10),
                  });
                }}
                className={inputCls}
              >
                <option value="">Pick an awarded / quoted raw material price...</option>
                {[...materialPrices]
                  .filter((m) => m.unitPrice > 0)
                  .sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.materialCode} — {m.vendorName} · {formatCurrency(m.unitPrice, m.currency)}/{m.uom}
                      {m.isPreferred ? ' (Preferred)' : ''}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="PO Number" required>
              <input
                type="text"
                required
                disabled={Boolean(editingPo)}
                value={poForm.poNumber}
                onChange={(e) => setPoForm({ ...poForm, poNumber: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Approved Vendor" required>
              <select
                required
                value={poForm.vendorId}
                onChange={(e) => setPoForm({ ...poForm, vendorId: e.target.value })}
                className={inputCls}
              >
                <option value="">Select vendor...</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} — {v.companyName}
                    {v.approvalStatus && v.approvalStatus !== 'Approved' ? ` (${v.approvalStatus})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <MaterialCodeLookupField
            datalistId="po-engineering-items"
            label="Material Code (Engineering Item)"
            value={poForm.itemCode}
            boms={boms}
            canCreateEngineeringItem={canEditBoms}
            onOpenEngineering={() => {
              setPoModalOpen(false);
              onOpenEngineering?.();
            }}
            documentLabel="PO"
            onChange={(nextCode, matched) => {
              setPoForm((prev) => ({
                ...prev,
                itemCode: nextCode,
                materialDesc: matched ? matched.partName.slice(0, 180) : '',
              }));
            }}
          />
          <Field
            label={
              convertingPr
                ? `Material Description (Copied from ${convertingPr.prNumber}${isPoBuyItem ? ' · Editable' : ''})`
                : isPoBuyItem
                  ? 'Material Description (Editable — e.g. color, size, or model)'
                  : 'Material Description (Auto-filled from Engineering Item)'
            }
            required
          >
            <input
              type="text"
              required
              readOnly={!isPoBuyItem}
              maxLength={180}
              value={poForm.materialDesc}
              onChange={(e) => {
                if (isPoBuyItem) {
                  setPoForm((prev) => ({ ...prev, materialDesc: e.target.value }));
                }
              }}
              placeholder={
                poForm.itemCode.trim()
                  ? isPoBuyItem
                    ? 'e.g. Marker Pen - Red'
                    : 'Waiting for valid Engineering Item code...'
                  : 'Enter a Material Code above to auto-fill description'
              }
              className={
                isPoBuyItem
                  ? inputCls
                  : `${inputCls} bg-slate-50 text-slate-700 cursor-not-allowed`
              }
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Link Work Order (Optional)">
              <select
                value={poForm.linkedWoId}
                onChange={(e) => setPoForm({ ...poForm, linkedWoId: e.target.value })}
                className={inputCls}
              >
                <option value="">General Stock Replenishment</option>
                {workOrders.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.woNumber} — {w.partName}
                    {w.leadTimeAlert ? ' [ALERT]' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Expected Delivery Date" required>
              <input
                type="date"
                required
                value={poForm.expectedDate}
                onChange={(e) => setPoForm({ ...poForm, expectedDate: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          {(() => {
            if (!poForm.linkedWoId) return null;
            const wo = workOrders.find((w) => w.id === poForm.linkedWoId);
            if (!wo) return null;
            const so = salesOrders.find((s) => s.id === wo.salesOrderId);
            const remark = wo.remarks || so?.leadTimeAlertRemark || '';
            const isAlert = Boolean(wo.leadTimeAlert || so?.leadTimeAlert);
            if (!remark) return null;
            return (
              <div
                className={`rounded-lg border px-3 py-2 text-[11px] flex items-start gap-2 ${
                  isAlert
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {isAlert && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />}
                <span>{remark}</span>
              </div>
            );
          })()}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Field label="Quantity" required>
              <input
                type="number"
                min={1}
                required
                value={poForm.quantity}
                onChange={(e) => setPoForm({ ...poForm, quantity: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label={`Unit Price (${poForm.currency})`} required>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={poForm.unitPrice}
                onChange={(e) => setPoForm({ ...poForm, unitPrice: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Currency">
              <select
                value={poForm.currency}
                onChange={(e) =>
                  setPoForm({ ...poForm, currency: e.target.value as CompanyCurrency })
                }
                className={inputCls}
              >
                {(['USD', 'MYR', 'SGD', 'EUR', 'JPY'] as CompanyCurrency[]).map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status" required>
              <select
                value={poForm.status}
                onChange={(e) => setPoForm({ ...poForm, status: e.target.value as PurchaseOrderStatus })}
                className={inputCls}
              >
                <option value="Draft">Draft</option>
                <option value="Pending Approval">Pending Approval</option>
                {(!securitySettings.poApprovalRequired || isApprover) && (
                  <>
                    <option value="Approved">Approved</option>
                    <option value="Issued">Issued</option>
                    <option value="Partially Received">Partially Received</option>
                    <option value="Received">Received</option>
                    <option value="Closed">Closed</option>
                  </>
                )}
              </select>
            </Field>
          </div>
          <Field label="Notes / Supplier Instructions (Optional)">
            <textarea
              rows={2}
              maxLength={400}
              value={poForm.notes}
              onChange={(e) => setPoForm({ ...poForm, notes: e.target.value })}
              placeholder="Delivery dock instructions, cert requirements, or PR reference notes..."
              className={inputCls}
            />
          </Field>
          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <span className="text-xs font-mono text-slate-500">
              Total:{' '}
              <strong className="text-slate-900">
                {formatCurrency(
                  Math.max(0, Number(poForm.quantity) || 0) * Math.max(0, Number(poForm.unitPrice) || 0),
                  poForm.currency,
                )}
              </strong>
            </span>
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => setPoModalOpen(false)} className={btnSecondary}>
                Cancel
              </button>
              <button type="submit" disabled={saving || !matchedPoBom} className={btnPrimary}>
                {saving ? 'Saving...' : editingPo ? 'Update PO' : convertingPr ? 'Create PO from PR' : 'Create PO'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Vendor Modal */}
      <Modal
        open={vendModalOpen}
        title={editingVend ? `Edit ${editingVend.companyName}` : 'Add Vendor Master Record'}
        subtitle="Only authorized editors granted Vendors Master access can edit. New records require Admin approval and all changes are audit logged."
        onClose={() => setVendModalOpen(false)}
      >
        <form onSubmit={(e) => void saveVend(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Vendor Code" required>
              <input
                type="text"
                required
                value={vendForm.code}
                onChange={(e) => setVendForm({ ...vendForm, code: e.target.value })}
                className={`${inputCls} font-mono`}
              />
            </Field>
            <Field label="Company Name" required>
              <input
                type="text"
                required
                value={vendForm.companyName}
                onChange={(e) => setVendForm({ ...vendForm, companyName: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Supply Category" required>
              <input
                type="text"
                required
                value={vendForm.category}
                onChange={(e) => setVendForm({ ...vendForm, category: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Contact Person" required>
              <input
                type="text"
                required
                value={vendForm.contactPerson}
                onChange={(e) => setVendForm({ ...vendForm, contactPerson: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email" required>
              <input
                type="email"
                required
                value={vendForm.email}
                onChange={(e) => setVendForm({ ...vendForm, email: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Phone" required>
              <input
                type="text"
                required
                value={vendForm.phone}
                onChange={(e) => setVendForm({ ...vendForm, phone: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Field label="Terms" required>
              <input
                type="text"
                required
                value={vendForm.paymentTerms}
                onChange={(e) => setVendForm({ ...vendForm, paymentTerms: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Lead (Days)" required>
              <input
                type="number"
                min={0}
                required
                value={vendForm.leadTimeDays}
                onChange={(e) => setVendForm({ ...vendForm, leadTimeDays: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Rating (0–5)" required>
              <input
                type="number"
                min={0}
                max={5}
                step="0.1"
                required
                value={vendForm.rating}
                onChange={(e) => setVendForm({ ...vendForm, rating: Number(e.target.value) })}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </Field>
            <Field label="Status" required>
              <select
                value={vendForm.status}
                onChange={(e) => setVendForm({ ...vendForm, status: e.target.value as Vendor['status'] })}
                className={inputCls}
              >
                <option value="Approved">Approved</option>
                <option value="Conditional">Conditional</option>
                <option value="Blocked">Blocked</option>
              </select>
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setVendModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editingVend ? 'Update Vendor' : 'Save Vendor'}
            </button>
          </div>
        </form>
      </Modal>
      <AuditDiffModal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Audit History — ${historyTarget.companyName}` : ''}
        logs={historyTarget ? auditLogs.filter((l) => l.entityType === 'vendors' && l.recordId === historyTarget.id) : []}
        onClose={() => setHistoryTarget(null)}
      />

      {/* Reject PO Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        title={rejectTarget ? `Reject ${rejectTarget.poNumber}` : 'Reject PO'}
        subtitle="Provide a reason so the Purchaser can revise and resubmit."
        onClose={() => setRejectTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={(e) => void confirmRejectPo(e)} className="space-y-4">
          <Field label="Rejection Reason" required>
            <textarea
              rows={3}
              required
              maxLength={300}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Unit price above quoted rate; please renegotiate or split order."
              className={inputCls}
            />
          </Field>
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setRejectTarget(null)} className={btnSecondary}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Rejecting...' : 'Return as Rejected'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Approved PO PDF Download & Supplier Email Dispatch Modal */}
      <Modal
        open={Boolean(dispatchPo)}
        title={dispatchPo ? `Dispatch Approved PO — ${dispatchPo.poNumber}` : 'Dispatch PO'}
        subtitle={
          dispatchPo
            ? `${dispatchPo.vendorName} · ${formatCurrency(dispatchPo.totalAmount, dispatchPo.currency || defaultCurrency)}${dispatchPo.approvedBy ? ` · Approved by ${dispatchPo.approvedBy}` : ''}`
            : ''
        }
        onClose={() => setDispatchPo(null)}
        maxWidth="max-w-xl"
      >
        {dispatchPo && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Step 1: Download the authorized PDF. Step 2: Open your email client, attach the PDF, and send.
                </p>
                <p className="text-[11px] text-emerald-800/80 mt-0.5">
                  Browser security does not allow auto-attaching local files to email links—after sending, click <strong>Mark as Issued</strong> to record the dispatch.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="To (Supplier Email)" required>
                <input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="sales@supplier.com"
                  className={inputCls}
                />
              </Field>
              <Field label="CC (Internal Email)">
                <input
                  type="email"
                  value={emailCc}
                  onChange={(e) => setEmailCc(e.target.value)}
                  placeholder="procurement@company.com"
                  className={inputCls}
                />
              </Field>
            </div>

            <Field label="Email Subject">
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className={inputCls}
              />
            </Field>

            <Field label="Email Message">
              <textarea
                rows={7}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className={`${inputCls} font-mono text-[11px] leading-relaxed`}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const vendor = vendors.find((v) => v.id === dispatchPo.vendorId);
                    generatePurchaseOrderPdf({
                      po: dispatchPo,
                      company: activeCompany,
                      vendor,
                      ccEmail: emailCc,
                    });
                    notify('success', `Downloaded ${dispatchPo.poNumber}.pdf`);
                  }}
                  className={btnPrimary}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Download PO PDF
                </button>
                <a
                  href={buildPoMailtoUrl({
                    to: emailTo,
                    cc: emailCc,
                    subject: emailSubject,
                    body: emailBody,
                  })}
                  className={btnSecondary}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Open Email Client
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyDispatchEmail()}
                  className={btnSecondary}
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Text
                </button>
              </div>
              {dispatchPo.status === 'Approved' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void markPoIssued()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {saving ? 'Updating...' : 'Mark as Issued'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
