import { branchUpload } from './platform';
import { supplierUpload } from './buying';
import { customerUpload } from './selling';
import { itemUpload } from './stock';

/** Record types that can be uploaded in bulk. Add one here to light up its Import button site-wide. */
export const UPLOADS = { item: itemUpload, customer: customerUpload, supplier: supplierUpload, branch: branchUpload };
export type UploadType = keyof typeof UPLOADS;
