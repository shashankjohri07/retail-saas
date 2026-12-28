import { customerUpload } from './selling';
import { itemUpload } from './stock';

/** Record types that can be uploaded in bulk. */
export const UPLOADS = { item: itemUpload, customer: customerUpload };
export type UploadType = keyof typeof UPLOADS;
