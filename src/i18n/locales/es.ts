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
  },
  intake: {
    intro: 'Escribe la decisión que te ronda y tus alternativas. Se guarda solo en este dispositivo.',
    newDilemma: 'Plantear un Dilema',
    newTitle: 'Nuevo Dilema',
    editTitle: 'Borrador',
    draftsLabel: 'Borradores',
    emptyDrafts: 'Aún no tienes borradores. Plantea tu primer Dilema.',
    openDraft: 'Abrir borrador: {{preview}}',
    draftChip: 'BORRADOR',
    optionCount_one: '{{count}} Opción + statu quo',
    optionCount_other: '{{count}} Opciones + statu quo',
    dilemmaLabel: 'Tu Dilema',
    dilemmaPlaceholder: '¿Qué decisión tienes delante? Cuéntala con tus palabras.',
    charCount: '{{count}}/{{max}}',
    archetypesLabel: 'Arquetipo (opcional)',
    archetypes: {
      career: {
        label: 'Carrera',
        template: 'Me planteo un cambio en mi trabajo: … Lo que me empuja es … y lo que me frena es …',
      },
      money: {
        label: 'Dinero',
        template: 'Tengo que decidir qué hacer con mi dinero: … Lo que está en juego es …',
      },
      housing: {
        label: 'Vivienda',
        template: 'Estoy valorando un cambio de vivienda: … Me preocupa …',
      },
      relationships: {
        label: 'Relaciones',
        template: 'Tengo que tomar una decisión sobre una relación: … Lo que más me importa es …',
      },
      learning: {
        label: 'Formación',
        template: 'Me planteo formarme o estudiar: … Lo que espero conseguir es …',
      },
    },
    optionsLabel: 'Opciones',
    optionPlaceholder: 'Escribe una alternativa',
    optionInput: 'Opción {{n}}',
    addOption: 'Añadir Opción',
    removeOption: 'Quitar Opción {{n}}',
    statusQuoOption: 'No actuar / mantener la situación actual',
    statusQuoChip: 'STATU QUO',
    save: 'Guardar borrador',
    saving: 'Guardando…',
    errors: {
      text_required: 'Escribe el Dilema antes de guardar.',
      text_too_long: 'El Dilema puede tener como mucho {{max}} caracteres.',
      option_too_long: 'Cada Opción puede tener como mucho {{max}} caracteres.',
      too_many_options: 'Puedes añadir como mucho {{max}} Opciones propias.',
      duplicate_option: 'Hay dos Opciones iguales (o una igual al statu quo). Cambia una de ellas.',
      invalid_archetype: 'El arquetipo elegido no es válido.',
      save_failed: 'No se pudo guardar el borrador. Inténtalo de nuevo.',
      unknown_option: 'Una de las Opciones ya no existe. Vuelve a abrir el borrador.',
    },
    leave: {
      title: '¿Salir sin guardar?',
      body: 'Los cambios que no has guardado se perderán.',
      stay: 'Seguir editando',
      leave: 'Salir',
    },
    unavailable: {
      title: 'Este Dilema ya no está disponible',
      back: 'Volver a Intake',
    },
    facts: {
      section: 'Hechos',
      pending: 'Pendientes de confirmar',
      confirmed: 'Hechos confirmados',
      open: 'Completar Hechos',
      review: 'Revisar Hechos',
      saveFirst: 'Guarda el borrador antes de completar los Hechos.',
    },
    factsConfirmedChip: 'HECHOS CONFIRMADOS',
    discard: {
      action: 'Descartar Dilema',
      confirmTitle: '¿Descartar este Dilema?',
      confirmBody:
        'Dejará de estar entre tus Borradores y no podrás volver a editarlo. Los cambios sin guardar se perderán. Después podrás borrarlo desde Intake.',
      cancel: 'Cancelar',
      confirm: 'Descartar',
      failed: 'No se pudo descartar el Dilema. Inténtalo de nuevo.',
    },
    discarded: {
      label: 'Descartados',
      chip: 'DESCARTADO',
      delete: 'Borrar',
      deleteLabel: 'Borrar Dilema descartado: {{preview}}',
      confirmTitle: '¿Borrar este Dilema?',
      confirmBody: 'Se borrará de este dispositivo con sus Opciones y Hechos. No se puede deshacer.',
      failed: 'No se pudo borrar el Dilema. Inténtalo de nuevo.',
    },
  },
  facts: {
    title: 'Hechos',
    intro:
      'Responde por cada Opción, también por no actuar. Con estas respuestas las reglas evaluarán tu Dilema. Todo se guarda solo en este dispositivo.',
    doubtNote: 'Si no lo sabes, elige "No lo sé": se trata con prudencia, nunca como un sí o un no.',
    progress: '{{answered}}/{{total}} respuestas',
    confirm: 'Confirmar Hechos',
    confirming: 'Confirmando…',
    missing_one: 'Falta {{count}} respuesta. Responde la pregunta marcada (puedes elegir "No lo sé").',
    missing_other: 'Faltan {{count}} respuestas. Responde las preguntas marcadas (puedes elegir "No lo sé").',
    questionMissing: 'Responde esta pregunta.',
    textCount: '{{count}}/{{max}}',
    needsOptions: {
      body: 'Añade al menos una Opción propia al borrador antes de completar los Hechos. Mantener la situación actual ya está incluido.',
      back: 'Volver al borrador',
    },
    unavailable: {
      title: 'Los Hechos de este Dilema no se pueden editar',
      back: 'Volver',
    },
    answers: {
      yes: 'Sí',
      no: 'No',
      unknown: 'No lo sé',
    },
    questions: {
      reversibility: {
        label: '¿Se puede deshacer si sale mal?',
        hint: 'Volver a la situación anterior, aunque cueste.',
        yes: 'Sí',
        partial: 'En parte',
        no: 'No',
      },
      reversalCost: {
        label: '¿Cuánto costaría deshacerlo?',
        hint: 'Dinero, tiempo, relaciones o reputación.',
        low: 'Poco',
        medium: 'Algo',
        high: 'Mucho',
      },
      ruinRisk: {
        label: '¿Puede llevarte a una pérdida de la que no te recuperes?',
        hint: 'Ruina: salud, solvencia, reputación, relaciones clave o problemas legales graves.',
      },
      ruinDomains: {
        label: '¿En qué ámbitos? (opcional)',
        health: 'Salud',
        finances: 'Finanzas',
        reputation: 'Reputación',
        relationships: 'Relaciones',
        legal: 'Legal',
      },
      lMaxText: {
        label: 'Lo peor que puede pasar (opcional)',
        placeholder: 'Descríbelo con tus palabras',
      },
      lMaxBoundedness: {
        label: '¿Esa pérdida tiene un límite claro?',
        hint: 'Sabes hasta dónde puedes perder como mucho.',
        bounded: 'Sí, acotada',
        unbounded: 'No, sin límite claro',
      },
      lMaxMagnitude: {
        label: '¿Cómo de grande es esa pérdida para ti?',
        hint: 'Pequeña: la absorbes sin consecuencias. Media: duele pero te recuperas. Grande: importante, aunque recuperable.',
        low: 'Pequeña',
        medium: 'Media',
        high: 'Grande',
      },
      upsideText: {
        label: 'Lo mejor que puede pasar (opcional)',
        placeholder: 'Beneficio o aprendizaje posible',
      },
      upsideShape: {
        label: '¿El beneficio posible tiene techo?',
        hint: 'Abierto: podría crecer mucho más de lo previsto.',
        open: 'Abierto, sin techo claro',
        bounded: 'Con techo',
      },
      addsComplexity: {
        label: '¿Añade compromisos, dependencias o puntos únicos de fallo?',
        hint: 'Respecto a tu situación actual.',
      },
      subtractiveAlternativeExists: {
        label: '¿Podrías quitar algo antes, o en su lugar, para lograr lo mismo?',
        hint: 'Un gasto, una dependencia o un compromiso.',
      },
      reliesOnUntestedNovelty: {
        label: '¿Depende de algo nuevo y sin historial?',
        hint: 'Una herramienta, método, proveedor o idea que no ha demostrado aguantar.',
      },
      longStandingAlternativeExists: {
        label: '¿Hay una práctica de toda la vida que consiga lo mismo?',
        hint: 'Algo que lleva mucho tiempo funcionando para ese objetivo.',
      },
      affectsOthers: {
        label: '¿Las consecuencias recaen en otras personas sin que tú las asumas igual?',
        hint: 'Decides por otros o recomiendas sin arriesgar nada.',
      },
      reliesOnAdviceWithoutSkin: {
        label: '¿Te basas en el consejo de alguien que no pierde nada si sale mal?',
        hint: 'Por ejemplo, alguien que cobra igual pase lo que pase.',
      },
    },
    errors: {
      options_required: 'Añade al menos una Opción propia antes de confirmar.',
      answer_required: 'Responde todas las preguntas antes de confirmar.',
      option_mismatch: 'Las Opciones del borrador han cambiado. Vuelve a abrir los Hechos.',
      invalid_answer: 'Hay una respuesta no válida. Revísala.',
      text_too_long: 'Cada texto puede tener como mucho {{max}} caracteres.',
      confirm_failed: 'No se pudieron confirmar los Hechos. Inténtalo de nuevo.',
    },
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
    deleteDataLink: 'Borrar todos mis datos',
  },
  deleteData: {
    title: 'Borrar todos mis datos',
    intro: 'Se borrará todo lo que AntifragileAI guarda en este dispositivo:',
    items: {
      content: 'Tus Dilemas, Borradores, Hechos, Decisiones, Supuestos y Revisiones.',
      preferences: 'Tu preferencia de idioma y la aceptación del aviso.',
      reminders: 'Los recordatorios programados.',
    },
    irreversible: 'No se puede deshacer: no hay ninguna copia en un servidor. La app volverá a la pantalla de bienvenida.',
    confirm: 'Borrar todo',
    confirmHint: 'Borra todos tus datos de este dispositivo para siempre',
    deleting: 'Borrando…',
    cancel: 'Cancelar',
    error: 'No se pudieron borrar todos los datos. Inténtalo de nuevo.',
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
