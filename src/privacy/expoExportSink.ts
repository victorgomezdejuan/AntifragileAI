// Export sink adapter (`local-data-export`, D5/D6): the only importer of `expo-file-system` and
// `expo-sharing` (guarded by `src/privacy/__tests__/export-boundaries.test.ts`). Writes the file to
// `Paths.cache/antifragile-export/` and opens the system share sheet. It never downloads or uploads.
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { ExportFile, ExportSink } from './exportSink';

/** Directory (inside the app cache) that holds the last export. */
export const EXPORT_DIRECTORY_NAME = 'antifragile-export';

const exportDirectory = () => new Directory(Paths.cache, EXPORT_DIRECTORY_NAME);

export const expoExportSink: ExportSink = {
  isAvailable: () => Sharing.isAvailableAsync(),

  async share(file: ExportFile) {
    const directory = exportDirectory();
    directory.create({ intermediates: true, idempotent: true });
    const target = new File(directory, file.fileName);
    target.create({ overwrite: true });
    await target.write(file.contents);
    // Not deleted when the sheet closes (D6): Android receivers may read the content URI afterwards.
    await Sharing.shareAsync(target.uri, { mimeType: file.mimeType, UTI: 'public.json', dialogTitle: file.dialogTitle });
  },

  async clear() {
    const directory = exportDirectory();
    if (directory.exists) {
      directory.delete();
    }
  },
};
