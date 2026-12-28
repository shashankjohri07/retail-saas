import { getRequestConfig } from 'next-intl/server';
import en from '../messages/en.json';

// One language for now; add a messages file and pick it here to support more.
export default getRequestConfig(async () => ({ locale: 'en', messages: en, timeZone: 'UTC' }));
