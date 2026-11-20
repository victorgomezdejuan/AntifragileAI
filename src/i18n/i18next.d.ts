import 'i18next';

import type { es } from './locales/es';

// Claves tipadas: `t('clave.inexistente')` falla en typecheck.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof es };
  }
}
