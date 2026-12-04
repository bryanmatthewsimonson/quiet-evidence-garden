import type { Receipt } from "./types";

export function localDateInput(time: number): string {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function editIncidentDate(receipt: Receipt, incidentAt: number): Receipt {
  if (!Number.isFinite(incidentAt) || Number.isNaN(new Date(incidentAt).getTime())) throw new Error("Choose a valid date and time.");
  return { ...receipt, incidentAt, incidentUpdatedAt: Date.now() };
}