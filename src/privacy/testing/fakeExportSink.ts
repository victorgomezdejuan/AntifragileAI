// In-memory fake export sink. Tests only: never imported from app code.
import type { ExportFile, ExportSink } from '../exportSink';

export type FakeExportSink = ExportSink & {
  /** Every file handed to the share sheet, in order. */
  shared: ExportFile[];
  /** Files currently in the (simulated) export directory. */
  stored: () => ExportFile[];
  /** Number of `clear()` calls. */
  cleared: () => number;
  /** Whether `isAvailable()` resolves `true` (default). */
  setAvailable(available: boolean): void;
};

export function createFakeExportSink(): FakeExportSink {
  let available = true;
  let clears = 0;
  let directory: ExportFile[] = [];
  const shared: ExportFile[] = [];
  return {
    shared,
    stored: () => [...directory],
    cleared: () => clears,
    setAvailable(value: boolean) {
      available = value;
    },
    isAvailable: async () => available,
    async share(file: ExportFile) {
      directory = [...directory.filter((entry) => entry.fileName !== file.fileName), file];
      shared.push(file);
    },
    async clear() {
      clears += 1;
      directory = [];
    },
  };
}
