/**
 * Brings a Mermaid render into the site's shape rules before it is folded into one theme-neutral file: square
 * corners (no rx or ry on any rect), no drop shadows (neither the filter attribute Mermaid puts on sequence actors
 * nor the drop-shadow its stylesheet gives notes and label boxes), and no weight above 600 (entity titles in
 * class diagrams are set "bolder", which renders at 700).
 */
export function squareSvg(svg: string): string {
  return svg
    .replace(/<rect\b[^>]*>/g, (tag) => tag.replace(/\s(?:rx|ry)="[^"]*"/g, ''))
    .replace(/\sfilter="url\(#[^"]*drop-shadow[^"]*\)"/g, '')
    .replace(/filter:\s*drop-shadow\((?:[^()]|\([^()]*\))*\)/g, 'filter:none')
    .replace(/font-weight:\s*bolder/g, 'font-weight: 600');
}
