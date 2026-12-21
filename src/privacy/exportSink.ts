// Registry of the export sink (`local-data-export`, D5/D6). No React. The real adapter
// (`expoExportSink.ts`) is the only importer of `expo-file-system` and `expo-sharing`.
import { expoExportSink } from './expoExportSink';

/** A file handed to the system share sheet. The name carries no user content. */
export interface ExportFile {
  fileName: string;
  contents: string;
  mimeType: 'application/json';
  dialogTitle: string;
}

/** Writes the export to the app cache and opens the system share sheet; never uses the network. */
export interface ExportSink {
  /** Whether the system share sheet can be used on this device. */
  isAvailable(): Promise<boolean>;
  /** Writes the file to the export directory and opens the share sheet; resolves when it closes. */
  share(file: ExportFile): Promise<void>;
  /** Empties the export directory (before each export and in `deleteAllData`). Idempotent. */
  clear(): Promise<void>;
}

let current: ExportSink = expoExportSink;

/** The active sink (by default, the Expo adapter). */
export function getExportSink(): ExportSink {
  return current;
}

/** Replaces the active sink (a fake one in tests). */
export function setExportSink(sink: ExportSink): void {
  current = sink;
}
