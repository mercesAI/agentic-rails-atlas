/**
 * Wide blocks of the protocol sections, shared by the build step that marks their wrappers
 * (lib/build/wide-paths.ts), the page script (reader.ts) and protocol.css (its lists must match; a unit
 * test checks them).
 *
 * A section keeps its children at the reading measure. A wide block spans the whole section instead:
 * any element with the data-wide attribute, and the generic containers below. Every element between a
 * section and a wide block is a wrapper on its path and carries WIDE_PATH_ATTR, so it widens with the
 * block while its other children keep the measure.
 */

/** Classes of the generic wide containers: diagram figures, tables, the flow player, the state explorer, the playground. */
export const WIDE_CLASSES = ['diagram-figure', 'table-wrap', 'fp', 'sm', 'pg'] as const;
/** The opt-in attribute of a wide block (on the block, or on a wrapper that widens as one piece). */
export const WIDE_ATTR = 'data-wide';
/** The mark on each wrapper between a section and a wide block. */
export const WIDE_PATH_ATTR = 'data-wide-path';
/** A selector for every wide block. */
export const WIDE_BLOCKS = [`[${WIDE_ATTR}]`, ...WIDE_CLASSES.map((c) => `.${c}`)].join(', ');
/** The class of a protocol section. */
export const SECTION_CLASS = 'psec';
