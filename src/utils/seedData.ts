import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import { MULTI_LEVEL_BOM_SEEDS } from './multiLevelBomSeed';
import { MATERIAL_PRICE_SEEDS } from './materialPriceSeed';

const SEED_COLLECTIONS = [
  'customers',
  'vendors',
  'materialPrices',
  'boms',
  'workCenters',
  'shifts',
  'inventory',
  'financeTerms',
  'salesOrders',
  'workOrders',
  'purchaseOrders',
  'shipments',
  'invoices',
] as const;

export async function seedSampleErpData(db: Firestore, ownerId: string): Promise<void> {
  let currentPath = 'meta/seedStatus';
  try {
    const existingKeys = new Set<string>();
    await Promise.all(
      SEED_COLLECTIONS.map(async (colName) => {
        const snap = await getDocs(collection(db, colName));
        for (const d of snap.docs) {
          existingKeys.add(`${colName}/${d.id}`);
        }
      }),
    );

    const masterBatch = writeBatch(db);
    const orderBatch = writeBatch(db);
    const closingBatch = writeBatch(db);
    let masterOps = 0;
    let orderOps = 0;
    let closingOps = 0;
    const now = serverTimestamp();

    const queueCreate = (
      target: ReturnType<typeof writeBatch>,
      colName: (typeof SEED_COLLECTIONS)[number],
      record: { id: string } & Record<string, unknown>,
      extra: Record<string, unknown> = {},
    ): number => {
      const { id, ...fields } = record;
      if (existingKeys.has(`${colName}/${id}`)) {
        return 0;
      }
      target.set(doc(db, colName, id), {
        ...fields,
        ...extra,
        ownerId,
        createdAt: now,
        updatedAt: now,
      });
      return 1;
    };

    // Customers (3)
    const customers = [
      {
        id: 'cust-apex-semi',
        code: 'CUST-1001',
        companyName: 'Apex Semiconductor Systems',
        contactPerson: 'Daniel Tan',
        email: 'procurement@apexsemi.example',
        phone: '+65 6812 4401',
        city: 'Singapore',
        paymentTerms: 'Net 30',
        creditLimit: 250000,
        currency: 'USD',
        divisionFocus: 'CNC Machining',
        status: 'Active',
      },
      {
        id: 'cust-kestrel-med',
        code: 'CUST-1002',
        companyName: 'Kestrel Medical Robotics',
        contactPerson: 'Hannah Lindqvist',
        email: 'supplychain@kestrelmed.example',
        phone: '+49 89 4521 8810',
        city: 'Munich',
        paymentTerms: 'Net 45',
        creditLimit: 400000,
        currency: 'EUR',
        divisionFocus: 'Automation',
        status: 'Active',
      },
      {
        id: 'cust-helix-pack',
        code: 'CUST-1003',
        companyName: 'Helix Packaging Machinery',
        contactPerson: 'Marcus Lim',
        email: 'orders@helixpack.example',
        phone: '+60 4 641 2980',
        city: 'Penang',
        paymentTerms: 'Net 30',
        creditLimit: 180000,
        currency: 'USD',
        divisionFocus: 'Sheet Metal Fabrication',
        status: 'Active',
      },
    ];
    for (const c of customers) {
      masterOps += queueCreate(masterBatch, 'customers', c, {
        approvalStatus: 'Approved',
        approvedBy: 'System Admin',
      });
    }

    // Vendors (3)
    const vendors = [
      {
        id: 'vend-kuroda-alu',
        code: 'VEND-2001',
        companyName: 'Kuroda Alloys & Billet',
        category: 'Raw Aluminum & Steel',
        contactPerson: 'Kenji Sato',
        email: 'sales@kuroda-alloys.example',
        phone: '+81 3 5512 9104',
        paymentTerms: 'Net 30',
        leadTimeDays: 7,
        rating: 4.8,
        status: 'Approved',
      },
      {
        id: 'vend-nordic-sheet',
        code: 'VEND-2002',
        companyName: 'Nordic Stainless Sheet Co.',
        category: 'Sheet Metal Coil & Plate',
        contactPerson: 'Ingrid Holm',
        email: 'desk@nordicsheet.example',
        phone: '+46 8 710 3320',
        paymentTerms: 'Net 45',
        leadTimeDays: 10,
        rating: 4.6,
        status: 'Approved',
      },
      {
        id: 'vend-vector-motion',
        code: 'VEND-2003',
        companyName: 'Vector Servo & Controls',
        category: 'PLC, Servo & Sensors',
        contactPerson: 'David Chen',
        email: 'quotes@vectormotion.example',
        phone: '+65 6344 7718',
        paymentTerms: 'Net 30',
        leadTimeDays: 14,
        rating: 4.9,
        status: 'Approved',
      },
    ];
    for (const v of vendors) {
      masterOps += queueCreate(masterBatch, 'vendors', v, {
        approvalStatus: 'Approved',
        approvedBy: 'System Admin',
      });
    }

    // Engineering BOMs (3-level Machine Assembly & Automation tree + structured routings)
    for (const b of MULTI_LEVEL_BOM_SEEDS) {
      masterOps += queueCreate(masterBatch, 'boms', b as unknown as { id: string } & Record<string, unknown>);
    }

    // Work Centers (4)
    const workCenters = [
      {
        id: 'wc-cnc-01',
        code: 'WC-CNC1',
        name: 'DMG Mori 5-Axis Cell A',
        division: 'CNC Machining',
        machineType: '5-Axis Vertical Mill',
        hourlyRate: 135,
        dailyCapacityHrs: 20,
        status: 'Operational',
      },
      {
        id: 'wc-sm-01',
        code: 'WC-LSR1',
        name: 'Trumpf Fiber Laser & Brake',
        division: 'Sheet Metal Fabrication',
        machineType: '6kW Laser + 170T Press Brake',
        hourlyRate: 110,
        dailyCapacityHrs: 16,
        status: 'Operational',
      },
      {
        id: 'wc-aut-01',
        code: 'WC-AUT1',
        name: 'Automation Integration Bay 2',
        division: 'Automation',
        machineType: 'PLC & Robotics FAT Bay',
        hourlyRate: 125,
        dailyCapacityHrs: 16,
        status: 'Operational',
      },
      {
        id: 'wc-asm-01',
        code: 'WC-ASM1',
        name: 'Heavy Machine Assembly Floor 1',
        division: 'Machine Assembler',
        machineType: 'Gantry Crane Integration Line',
        hourlyRate: 98,
        dailyCapacityHrs: 16,
        status: 'Operational',
      },
    ];
    for (const wc of workCenters) {
      masterOps += queueCreate(masterBatch, 'workCenters', wc);
    }

    // Shifts (2)
    const shifts = [
      {
        id: 'shift-day-cnc',
        code: 'SHF-D1',
        name: 'Day Shift Precision',
        division: 'CNC Machining',
        supervisor: 'Raymond Goh',
        startTime: '07:00',
        endTime: '15:30',
        targetOee: 84,
        headcount: 14,
        status: 'Active',
      },
      {
        id: 'shift-day-asm',
        code: 'SHF-D2',
        name: 'Integration & Sheet Metal Day',
        division: 'Automation',
        supervisor: 'Sofia Alvarez',
        startTime: '08:00',
        endTime: '17:00',
        targetOee: 80,
        headcount: 18,
        status: 'Active',
      },
    ];
    for (const s of shifts) {
      masterOps += queueCreate(masterBatch, 'shifts', s);
    }

    // Inventory (4)
    const inventory = [
      {
        id: 'inv-al6061',
        sku: 'RM-AL6061-100',
        itemName: 'Aluminum 6061-T651 Plate 100mm',
        category: 'Raw Material',
        warehouseBin: 'A-01-02',
        division: 'CNC Machining',
        onHandQty: 48,
        reservedQty: 18,
        reorderPoint: 15,
        unitCost: 145,
        uom: 'pcs',
        status: 'In Stock',
      },
      {
        id: 'inv-sus304',
        sku: 'RM-SUS304-2MM',
        itemName: 'SUS304 Brushed Sheet 1250x2500x2mm',
        category: 'Raw Material',
        warehouseBin: 'B-03-01',
        division: 'Sheet Metal Fabrication',
        onHandQty: 12,
        reservedQty: 10,
        reorderPoint: 15,
        unitCost: 182,
        uom: 'sht',
        status: 'Low Stock',
      },
      {
        id: 'inv-servo-kit',
        sku: 'CMP-SRV-750W',
        itemName: '750W EtherCAT Servo Drive & Motor',
        category: 'Component',
        warehouseBin: 'C-02-08',
        division: 'Automation',
        onHandQty: 24,
        reservedQty: 8,
        reorderPoint: 6,
        unitCost: 620,
        uom: 'set',
        status: 'In Stock',
      },
      {
        id: 'inv-ballscrew',
        sku: 'SUB-BLS-3210',
        itemName: 'Precision Ground Ballscrew 3210',
        category: 'Sub-Assembly',
        warehouseBin: 'D-01-04',
        division: 'Machine Assembler',
        onHandQty: 10,
        reservedQty: 4,
        reorderPoint: 4,
        unitCost: 480,
        uom: 'pcs',
        status: 'In Stock',
      },
    ];
    for (const inv of inventory) {
      masterOps += queueCreate(masterBatch, 'inventory', inv);
    }

    // Finance Terms (3)
    const financeTerms = [
      {
        id: 'fin-net30',
        code: 'NET-30',
        name: 'Standard Net 30 Days',
        termType: 'Payment Term',
        netDays: 30,
        ratePct: 0,
        glAccount: '1200-AR',
        status: 'Active',
      },
      {
        id: 'fin-gst9',
        code: 'TAX-9',
        name: 'Standard Goods & Services Tax',
        termType: 'Tax Code',
        netDays: 0,
        ratePct: 9,
        glAccount: '2150-TAX',
        status: 'Active',
      },
      {
        id: 'fin-cc-cnc',
        code: 'CC-CNC',
        name: 'CNC Machining Cost Center',
        termType: 'Cost Center',
        netDays: 0,
        ratePct: 0,
        glAccount: '5100-MFG',
        status: 'Active',
      },
    ];
    for (const ft of financeTerms) {
      masterOps += queueCreate(masterBatch, 'financeTerms', ft);
    }

    // Sales Orders (4 covering full O2C lifecycle)
    const salesOrders = [
      {
        id: 'so-2026-101',
        orderNumber: 'SO-2026-101',
        customerId: 'cust-apex-semi',
        customerName: 'Apex Semiconductor Systems',
        itemCode: 'FG-CNC-410',
        partName: '5-Axis Wafer Valve Manifold',
        division: 'CNC Machining',
        quantity: 25,
        unitPrice: 890,
        totalAmount: 22250,
        deliveryDate: '2027-01-12',
        notes: 'Requires CMM dimensional cert per lot.',
        status: 'In Production',
      },
      {
        id: 'so-2026-102',
        orderNumber: 'SO-2026-102',
        customerId: 'cust-helix-pack',
        customerName: 'Helix Packaging Machinery',
        itemCode: 'FG-SM-220',
        partName: 'NEMA 4X Stainless Control Cabinet',
        division: 'Sheet Metal Fabrication',
        quantity: 12,
        unitPrice: 1240,
        totalAmount: 14880,
        deliveryDate: '2027-01-08',
        notes: 'IP66 gasket installed prior to shipment.',
        status: 'Ready to Ship',
      },
      {
        id: 'so-2026-103',
        orderNumber: 'SO-2026-103',
        customerId: 'cust-kestrel-med',
        customerName: 'Kestrel Medical Robotics',
        itemCode: 'FG-AUT-505',
        partName: 'Dual-Axis Pick & Place Cell',
        division: 'Automation',
        quantity: 2,
        unitPrice: 26800,
        totalAmount: 53600,
        deliveryDate: '2027-01-22',
        notes: 'Customer FAT scheduled two days pre-dispatch.',
        status: 'Paid',
      },
      {
        id: 'so-2026-104',
        orderNumber: 'SO-2026-104',
        customerId: 'cust-helix-pack',
        customerName: 'Helix Packaging Machinery',
        itemCode: 'FG-ASM-710',
        partName: 'High-Speed Carton Indexing Machine',
        division: 'Machine Assembler',
        quantity: 1,
        unitPrice: 39500,
        totalAmount: 39500,
        deliveryDate: '2027-02-05',
        notes: 'Awaiting final PO sign-off from customer engineering.',
        status: 'Confirmed',
      },
    ];
    for (const so of salesOrders) {
      orderOps += queueCreate(orderBatch, 'salesOrders', so);
    }

    // Material Price Quotes (must run after vendors are committed in masterBatch)
    for (const mp of MATERIAL_PRICE_SEEDS) {
      orderOps += queueCreate(orderBatch, 'materialPrices', mp as unknown as { id: string } & Record<string, unknown>);
    }

    // Work Orders (2)
    const workOrders = [
      {
        id: 'wo-2026-301',
        woNumber: 'WO-2026-301',
        salesOrderId: 'so-2026-101',
        salesOrderNumber: 'SO-2026-101',
        customerName: 'Apex Semiconductor Systems',
        itemCode: 'FG-CNC-410',
        partName: '5-Axis Wafer Valve Manifold',
        division: 'CNC Machining',
        workCenter: 'DMG Mori 5-Axis Cell A',
        quantity: 25,
        completedQty: 14,
        scrapQty: 0,
        dueDate: '2027-01-09',
        priority: 'High',
        materialReady: true,
        assignedLead: 'Raymond Goh',
        status: 'In Production',
      },
      {
        id: 'wo-2026-302',
        woNumber: 'WO-2026-302',
        salesOrderId: 'so-2026-104',
        salesOrderNumber: 'SO-2026-104',
        customerName: 'Helix Packaging Machinery',
        itemCode: 'FG-ASM-710',
        partName: 'High-Speed Carton Indexing Machine',
        division: 'Machine Assembler',
        workCenter: 'Heavy Machine Assembly Floor 1',
        quantity: 1,
        completedQty: 0,
        scrapQty: 0,
        dueDate: '2027-01-30',
        priority: 'Standard',
        materialReady: false,
        assignedLead: 'Sofia Alvarez',
        status: 'Released',
      },
    ];
    for (const wo of workOrders) {
      orderOps += queueCreate(orderBatch, 'workOrders', wo);
    }

    // Purchase Orders (2)
    const purchaseOrders = [
      {
        id: 'po-2026-401',
        poNumber: 'PO-2026-401',
        vendorId: 'vend-nordic-sheet',
        vendorName: 'Nordic Stainless Sheet Co.',
        linkedWoId: 'wo-2026-302',
        linkedWoNumber: 'WO-2026-302',
        materialDesc: 'SUS304 Brushed Sheet 2.0mm — 30 Sheets',
        quantity: 30,
        unitPrice: 182,
        totalAmount: 5460,
        expectedDate: '2027-01-05',
        status: 'Issued',
      },
      {
        id: 'po-2026-402',
        poNumber: 'PO-2026-402',
        vendorId: 'vend-kuroda-alu',
        vendorName: 'Kuroda Alloys & Billet',
        linkedWoId: 'wo-2026-301',
        linkedWoNumber: 'WO-2026-301',
        materialDesc: 'Al 6061-T651 Billet Blocks — 25 pcs',
        quantity: 25,
        unitPrice: 145,
        totalAmount: 3625,
        expectedDate: '2026-12-27',
        status: 'Received',
      },
    ];
    for (const po of purchaseOrders) {
      orderOps += queueCreate(orderBatch, 'purchaseOrders', po);
    }

    // Shipments (2)
    const shipments = [
      {
        id: 'do-2026-501',
        doNumber: 'DO-2026-501',
        salesOrderId: 'so-2026-102',
        salesOrderNumber: 'SO-2026-102',
        customerName: 'Helix Packaging Machinery',
        itemCode: 'FG-SM-220',
        partName: 'NEMA 4X Stainless Control Cabinet',
        division: 'Sheet Metal Fabrication',
        quantity: 12,
        carrier: 'DHL Freight Express',
        trackingRef: 'DHL-88412904',
        shipDate: '2027-01-04',
        status: 'Packed',
      },
      {
        id: 'do-2026-502',
        doNumber: 'DO-2026-502',
        salesOrderId: 'so-2026-103',
        salesOrderNumber: 'SO-2026-103',
        customerName: 'Kestrel Medical Robotics',
        itemCode: 'FG-AUT-505',
        partName: 'Dual-Axis Pick & Place Cell',
        division: 'Automation',
        quantity: 2,
        carrier: 'Kuehne + Nagel Air',
        trackingRef: 'KN-9930142',
        shipDate: '2026-12-20',
        status: 'Delivered',
      },
    ];
    for (const sh of shipments) {
      closingOps += queueCreate(closingBatch, 'shipments', sh);
    }

    // Invoices (2)
    const invoices = [
      {
        id: 'inv-2026-601',
        invoiceNumber: 'INV-2026-601',
        salesOrderId: 'so-2026-103',
        salesOrderNumber: 'SO-2026-103',
        shipmentId: 'do-2026-502',
        customerId: 'cust-kestrel-med',
        customerName: 'Kestrel Medical Robotics',
        division: 'Automation',
        invoiceDate: '2026-12-21',
        dueDate: '2027-02-04',
        subtotal: 53600,
        taxAmount: 4824,
        totalAmount: 58424,
        paidAmount: 58424,
        status: 'Paid',
      },
      {
        id: 'inv-2026-602',
        invoiceNumber: 'INV-2026-602',
        salesOrderId: 'so-2026-101',
        salesOrderNumber: 'SO-2026-101',
        shipmentId: '',
        customerId: 'cust-apex-semi',
        customerName: 'Apex Semiconductor Systems',
        division: 'CNC Machining',
        invoiceDate: '2026-12-26',
        dueDate: '2027-01-25',
        subtotal: 22250,
        taxAmount: 2002.5,
        totalAmount: 24252.5,
        paidAmount: 10000,
        status: 'Partial',
      },
    ];
    for (const inv of invoices) {
      closingOps += queueCreate(closingBatch, 'invoices', inv);
    }

    // Meta sentinel
    closingBatch.set(doc(db, 'meta', 'seedStatus'), {
      seeded: true,
      seededBy: ownerId,
      updatedAt: now,
    });
    closingOps += 1;

    if (masterOps > 0) {
      currentPath = 'masterBatch(customers,vendors,boms,workCenters,shifts,inventory,financeTerms)';
      await masterBatch.commit();
    }
    if (orderOps > 0) {
      currentPath = 'orderBatch(salesOrders,materialPrices,workOrders,purchaseOrders)';
      await orderBatch.commit();
    }
    if (closingOps > 0) {
      currentPath = 'closingBatch(shipments,invoices,meta/seedStatus)';
      await closingBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPath);
  }
}
