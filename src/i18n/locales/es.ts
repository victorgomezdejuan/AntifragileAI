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
    disclaimerLink: 'Aviso y privacidad',
  },
  onboarding: {
    title: 'Antes de empezar',
    intro: 'AntifragileAI te ayuda a pensar tus decisiones. Léelo una vez.',
    accept: 'Entiendo y acepto',
    acceptHint: 'Guarda tu aceptación y abre la app',
  },
  // Texto del aviso. Un cambio de contenido MUST subir DISCLAIMER_VERSION (src/onboarding/disclaimerStorage.ts).
  disclaimer: {
    screenTitle: 'Aviso y privacidad',
    does: {
      title: 'Qué hace',
      body: 'Estructura tus Dilemas con las heurísticas de Taleb: distingue decisiones reversibles (Canicas) de irreversibles (Ventanas), te pide acotar la pérdida máxima y revisa tus Decisiones a ciegas para medir tu calibración. La clasificación la hacen reglas fijas, no la IA. La decisión siempre es tuya.',
    },
    doesNot: {
      title: 'Qué no hace',
      body: 'No da consejo médico, legal, financiero ni de inversión, y no sustituye a un profesional. No te dice qué elegir ni calcula probabilidades de éxito o de ruina.',
    },
    data: {
      title: 'Tus datos',
      body: 'No hay cuentas: tus Dilemas y Decisiones se guardan solo en este dispositivo. Para analizarlo, el texto de un Dilema viaja cifrado a nuestro servidor intermedio, que lo envía a un proveedor de IA (Anthropic) y te devuelve el resultado. Ese servidor no guarda ni registra el texto.',
      loss: 'No hay copia en la nube: si pierdes el móvil o desinstalas la app, perderás tu historial.',
    },
    crisis: {
      title: 'Si estás en crisis',
      body: 'AntifragileAI no es un servicio de emergencias. Si piensas en hacerte daño o alguien corre peligro, llama ahora a tu número local de emergencias (por ejemplo, 112 en España y la UE).',
    },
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
