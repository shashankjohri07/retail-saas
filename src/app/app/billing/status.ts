import type { Tone } from '@/components/page';

export const STATUS_TONE: Record<'draft' | 'submitted' | 'cancelled', Tone> = { draft: 'orange', submitted: 'green', cancelled: 'red' };
