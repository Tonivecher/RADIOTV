import seoLocales from '../../server/seo-locales.json' with { type: 'json' };
import type { RadioLocale } from './translations';

export function syncDocumentSeoMetadata(document: Document, search: string, locale: RadioLocale): void {
  document.documentElement.lang = locale;
  // Saved UI preferences can localize the interface at either canonical URL.
  const routeLocale = new URLSearchParams(search).get('lang')?.toLowerCase() === 'ru' ? 'ru' : 'en';
  const meta = seoLocales[routeLocale];
  document.title = meta.title;

  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonical) canonical.href = meta.canonical;

  const setMeta = (selector: string, value: string) => {
    const element = document.querySelector<HTMLMetaElement>(`meta[${selector}]`);
    if (element) element.content = value;
  };
  setMeta('name="description"', meta.description);
  setMeta('property="og:url"', meta.canonical);
  setMeta('property="og:title"', meta.title);
  setMeta('property="og:description"', meta.description);
  setMeta('property="og:locale"', meta.ogLocale);
  setMeta('property="og:locale:alternate"', meta.ogLocaleAlternate);
  setMeta('property="og:image:alt"', meta.imageAlt);
  setMeta('name="twitter:title"', meta.title);
  setMeta('name="twitter:description"', meta.description);
  setMeta('name="twitter:image:alt"', meta.imageAlt);

  const structured = document.getElementById('radio-structured-data');
  if (structured?.textContent) {
    const graph = JSON.parse(structured.textContent);
    const page = graph['@graph']?.find((node: { '@type': string }) => node['@type'] === 'WebPage');
    if (page && page.inLanguage !== routeLocale) {
      Object.assign(page, {
        '@id': `${meta.canonical}#webpage`,
        url: meta.canonical,
        name: meta.title,
        description: meta.description,
        inLanguage: routeLocale,
      });
      structured.textContent = JSON.stringify(graph);
    }
  }
}
