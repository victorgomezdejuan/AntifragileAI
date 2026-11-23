// Catálogo fuente (español). `en.ts` debe tener exactamente la misma forma.
export const es = {
  tabs: {
    index: 'Intake',
    activas: 'Activas',
    revision: 'Revisión',
    calibracion: 'Calibración',
  },
  placeholder: {
    comingSoon: 'PRÓXIMAMENTE',
    body: 'Esta sección se construirá en las próximas features.',
    intakePrimaryAction: 'Plantear un Dilema',
  },
  settings: {
    open: 'Ajustes',
    title: 'Ajustes',
    languageSection: 'Idioma',
    languageSystem: 'Idioma del sistema',
    // Endónimos: iguales en ambos catálogos.
    languageEs: 'Español',
    languageEn: 'English',
  },
  startup: {
    databaseError: {
      title: 'No se pudieron abrir tus datos',
      body: 'AntifragileAI no ha podido preparar la base de datos local. Cierra la app por completo y vuelve a abrirla. Tus datos no salen del dispositivo.',
    },
  },
} as const;

type StringLeaves<T> = { readonly [K in keyof T]: T[K] extends string ? string : StringLeaves<T[K]> };

/** Forma de cualquier catálogo: mismas claves que `es`, hojas `string`. */
export type Catalog = StringLeaves<typeof es>;
