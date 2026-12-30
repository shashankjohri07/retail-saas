import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { Toaster } from '@/components/toaster';
import './globals.css';

export async function generateMetadata() {
  return { title: (await getTranslations('app'))('name') };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const theme = (await cookies()).get('theme')?.value === 'dark' ? 'dark' : '';
  return (
    <html lang={locale} dir={/^(ar|he|fa|ur)/.test(locale) ? 'rtl' : 'ltr'} className={theme}>
      <body><NextIntlClientProvider>{children}<Toaster /></NextIntlClientProvider></body>
    </html>
  );
}
