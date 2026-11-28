/**
 * The content-hashed data files of the cross-cutting islands that load their full data on
 * demand (build time only; imports astro:content through load.ts). See lib/data-file.ts for
 * why the names carry a hash. The compare page needs none: its matrix is static HTML, and the
 * pick-two table copies its cells from there.
 */
import { hashedDataFile, type DataFile } from '../../../lib/data-file';
import { loadLibraryItems } from './load';

/** Every library entry (LibraryItem[]), for LibraryBrowser's filters, search, "Show more" and exports. */
export async function libraryDataFile(): Promise<DataFile> {
  return hashedDataFile('library', (await loadLibraryItems()).items);
}

export async function dataFiles(): Promise<DataFile[]> {
  return [await libraryDataFile()];
}
