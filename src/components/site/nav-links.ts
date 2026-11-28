/** Site navigation links (sentence case). Protocol links come from the collection. */
export interface NavLink {
  href: string;
  label: string;
  /** One plain line for the menus and the footer. */
  description?: string;
}

export const PRIMARY_LINKS: NavLink[] = [
  { href: '/compare/', label: 'Compare' },
  { href: '/stack/', label: 'Stack' },
  { href: '/controls/', label: 'Controls' },
  { href: '/scenarios/', label: 'Scenarios' },
  { href: '/timeline/', label: 'Timeline' },
  { href: '/glossary/', label: 'Glossary' },
  { href: '/library/', label: 'Library' },
];

export const MORE_LINKS: NavLink[] = [
  { href: '/learn/', label: 'Learn', description: 'A learning path through the layers' },
  { href: '/personas/', label: 'Personas', description: 'Who does what in each protocol' },
  { href: '/orbit/', label: 'Orbit', description: 'Related protocols and standards' },
  { href: '/whats-new/', label: "What's new", description: 'Recent changes across the atlas' },
  { href: '/methodology/', label: 'Methodology', description: 'How claims are sourced and checked' },
  { href: '/notes/', label: 'Notes', description: 'Your notes, kept in this browser' },
];

export function isCurrent(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href);
}
