import { createHmac, timingSafeEqual } from 'node:crypto';

export const leadReceiptCookie = 'bse_lead_receipt';
export const leadReceiptOptions = { path: '/spasibo/', httpOnly: true, sameSite: 'lax', maxAge: 120 } as const;

function sign(body: string, key: string) {
  return createHmac('sha256', key).update('bse/lead-receipt/v1:').update(body).digest();
}

export function createLeadReceipt(leadId: string, serviceType: string, key: string) {
  const body = `${leadId}.${serviceType}.${Date.now() + leadReceiptOptions.maxAge * 1000}`;
  return `${body}.${sign(body, key).toString('hex')}`;
}

export function readLeadReceipt(value: string | undefined, key: string | undefined) {
  if (!value || !key) return null;
  const match = /^([A-Za-z0-9_-]{1,64})\.([a-z_]{1,40})\.(\d{13})\.([a-f0-9]{64})$/.exec(value);
  if (!match) return null;
  const [, leadId, serviceType, expires, signature] = match;
  if (Number(expires) <= Date.now()) return null;
  if (!timingSafeEqual(sign(`${leadId}.${serviceType}.${expires}`, key), Buffer.from(signature, 'hex'))) return null;
  return { leadId, serviceType };
}
