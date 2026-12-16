import { Completion, Delivery, Filing, OfficeApproval, Tax, WorkSheet } from './worksheet.types.js';

export const EMPTY_FILING: Filing = {
  itFiledDate: '',
  ackNo: '',
  udin: '',
  udinDate: '',
  itrVSentDate: '',
  itVerified: '',
  itVerifiedMode: '',
  itVerifiedDate: '',
};

export const EMPTY_TAX: Tax = {
  kind: '',
  amount: null,
  fy: '',
  paymentDate: '',
  paymentMode: '',
  receiptDate: '',
  receiptMode: '',
};

export const EMPTY_DELIVERY: Delivery = {
  mode: '',
  items: '',
  date: '',
  receiverName: '',
  receiverPhone: '',
  invoiceNo: '',
  invoiceAmount: null,
  receiptAmount: null,
  receiptDate: '',
  receiptMode: '',
};

export const EMPTY_APPROVAL: OfficeApproval = { decision: '', stamp: null, comments: '' };

export function emptyCompletion(checklist: readonly string[]): Completion {
  return {
    finished: { stamp: null, comments: '' },
    finalized: { stamp: null, comments: '' },
    documented: { stamp: null, comments: '' },
    checklist: checklist.map((label) => ({ label, done: false })),
    folderLocations: [],
  };
}

/** A new sheet in the first stage; the database issues the id and the Work No. */
export function emptySheet(
  stage: string,
  createdById: string,
  checklist: readonly string[],
): WorkSheet {
  return {
    id: '',
    workNo: '',
    stage,
    createdById,
    receivedDate: '',
    assignDate: '',
    targetDate: '',
    agentId: '',
    mobile: '',
    others: '',
    contacts: [],
    assignedById: null,
    assignedOpsId: null,
    assignedTlId: null,
    assignedTmId: null,
    clientId: '',
    workIds: [],
    requirements: [],
    pendingBills: [],
    documents: [],
    returned: [],
    filing: { ...EMPTY_FILING },
    tax: { ...EMPTY_TAX },
    completion: emptyCompletion(checklist),
    officeApproval: { ...EMPTY_APPROVAL },
    delivery: { ...EMPTY_DELIVERY },
    reworkCount: 0,
    closedAt: '',
    history: [],
  };
}
