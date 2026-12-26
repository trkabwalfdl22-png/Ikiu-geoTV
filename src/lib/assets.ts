/**
 * Resolves bundled or public asset URLs relative to Vite's configured BASE_URL
 * so assets load cleanly both at root "/" and on GitHub Pages subpaths like "/ikiu-geotv/".
 */
export function resolveAssetUrl(url: string | undefined): string {
  if (!url) return '';
  if (url.startsWith('/assets/') || url.startsWith('/src/assets/')) {
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    return `${normalizedBase}${url.slice(1)}`;
  }
  return url;
}
