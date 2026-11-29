/**
 * Allows only http(s), mailto, tel and relative links. Blocks `javascript:`, `data:`, `vbscript:` etc.,
 * which could otherwise run script when a message or citation link is clicked.
 */
export function isSafeHref(url: string): boolean {
  // Browsers ignore control characters and whitespace inside schemes ("java\tscript:"), so drop them first.
  // eslint-disable-next-line no-control-regex
  const compact = url.replace(/[\u0000- \u007f]/g, '');
  if (/^(https?:|mailto:|tel:)/i.test(compact)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(compact);
}
