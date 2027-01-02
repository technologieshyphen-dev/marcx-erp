// The company as it is printed: shared by the PDFs (server) and the papers on the screen.
import { companyPhone, stateCode } from './format.js';

/** Where a buyer can pay. Only what is filled in: no empty "Bank:" or "UPI:". */
export const bankLines = (s) => [
  s.bankName || s.bankAccount ? `Bank: ${[s.bankName, s.bankAccount && `A/c ${s.bankAccount}`, s.bankIfsc && `IFSC ${s.bankIfsc}`].filter(Boolean).join(' · ')}` : s.bank && `Bank: ${s.bank}`,
  s.upi && `UPI: ${s.upi}`,
].filter(Boolean);

/** Address, phone numbers, e-mail, GST number and state, each only when it is filled in. */
export const companyLines = (s) =>
  [s.address, [companyPhone(s) && `Ph ${companyPhone(s)}`, s.email].filter(Boolean).join(' · '), [s.gstin && `GSTIN: ${s.gstin}`, s.state && `State: ${s.state}${stateCode(s.state) ? ` (${stateCode(s.state)})` : ''}`].filter(Boolean).join(' · ')].filter(Boolean);

export const NO_GSTIN = 'A GST bill needs the GST number (GSTIN) of the company. The owner enters it in Settings → Company, then GST bills can be made. Until then choose “Normal bill”.';
