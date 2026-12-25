const leadingSeparator = /^[\s\-–\u2014:|]+/;

export function tidyTitle(raw: string): string {
  return raw.trim().replaceAll('...', '…');
}

export function displayTitle(brand: string, raw: string): string {
  const title = tidyTitle(raw);
  if (!title.toLowerCase().startsWith(brand.toLowerCase())) return title;

  const rest = title.slice(brand.length);
  if (!leadingSeparator.test(rest)) return title;

  const cleaned = rest.replace(leadingSeparator, '').trim();
  return cleaned.length > 0 ? cleaned : title;
}
