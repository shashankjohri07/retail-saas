import { Indicator, type Tone } from '@/components/page';
import { AGE_BUCKETS, type Segment } from '@/modules/reports';

/** "0–30 days" … "Over 180 days", one for each age bucket. */
export const ageLabels = (days: string, older: (n: number) => string) => [
  ...AGE_BUCKETS.map((edge, i) => `${i ? AGE_BUCKETS[i - 1]! + 1 : 0}–${edge} ${days}`),
  older(AGE_BUCKETS.at(-1)!),
];

const SEGMENT_TONE: Record<Segment, Tone> = { new: 'gray', regular: 'green', occasional: 'orange', lapsed: 'red' };

export const SegmentBadge = ({ segment, label }: { segment: Segment; label: string }) => <Indicator tone={SEGMENT_TONE[segment]}>{label}</Indicator>;

export function Stat({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="panel p-4">
      <p className="text-xs text-neutral-500">{label}</p>
      <p className="mt-1.5 text-xl font-semibold text-neutral-900 tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-neutral-500">{note}</p>}
    </div>
  );
}
