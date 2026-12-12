import type { ApiResult } from './api';

export type AuditRow = ApiResult<'get', '/audit'>['items'][number];
export type AuditFilters = { staff: string; action: string; result: string; from: string; through: string; reference?: string };

export function filterAudit(rows: AuditRow[], filters: AuditFilters, zone: string) {
  const { staff, action, result, from, through } = filters;
  const reference = filters.reference?.trim().toLowerCase();
  const format = from || through
    ? new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    : null;
  return rows.filter((row) => {
    if ((staff && row.staffId !== staff) || (action && row.action !== action) || (result && row.outcome !== result)) return false;
    if (reference && !row.id.toLowerCase().includes(reference) && !row.objectRef?.toLowerCase().includes(reference)) return false;
    if (!format) return true;
    const date = format.format(new Date(row.occurredAt));
    return (!from || date >= from) && (!through || date <= through);
  });
}
