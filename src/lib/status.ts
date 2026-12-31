import type { Tone } from '@/components/page';

/** Single source of truth for status → indicator tone across the app. */
export const STATUS_TONE: Record<string, Tone> = {
  // billing / receipts / payments / returns
  draft: 'orange',
  submitted: 'green',
  cancelled: 'red',
  // leads
  new: 'orange',
  contacted: 'orange',
  qualified: 'green',
  converted: 'green',
  lost: 'red',
  // email queue
  queued: 'orange',
  sending: 'orange',
  sent: 'green',
  delivered: 'green',
  bounced: 'red',
  complained: 'red',
  failed: 'red',
  // tax verification
  verified: 'green',
  unverified: 'orange',
};

export const statusTone = (status: string): Tone => STATUS_TONE[status] ?? 'gray';
