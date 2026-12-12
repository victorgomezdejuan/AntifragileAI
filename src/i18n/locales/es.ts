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
  // Pantalla de Evaluación (`evaluation-screen`). Textos de plantilla para los códigos del Motor
  // Heurístico; sin porcentajes ni probabilidades. `{{option}}` es la descripción de la Opción.
  prefill: {
    title: 'Análisis de tu texto',
    body: 'La IA puede proponer respuestas a partir de tu texto. Tu texto se envía al servidor de análisis solo al pulsar el botón, y nada se evalúa hasta que confirmes.',
    request: 'Pedir análisis',
    running: 'Analizando…',
    applied: 'Respuestas propuestas por la IA a partir de tu texto: revísalas antes de confirmar.',
    partial: 'Alguna Opción no aparece en el análisis: respóndela tú.',
    proposals: {
      title: 'Opciones propuestas por la IA',
      hint: 'Marca las que quieras añadir al borrador. Podrás editarlas después.',
      add: 'Añadir al Borrador',
    },
    errors: {
      offline: 'Sin conexión: no se pudo pedir el análisis. Responde tú o inténtalo de nuevo.',
      rateLimited: 'Has pedido muchos análisis seguidos. Espera un rato o responde tú.',
      generic: 'El análisis no está disponible ahora. Responde tú o inténtalo de nuevo.',
      noOptions: 'El análisis no propuso Opciones nuevas. Añádelas tú en el borrador.',
    },
  },
  evaluation: {
    title: 'Evaluación',
    intro: 'El Motor Heurístico ha aplicado reglas fijas a los Hechos que confirmaste. No es una predicción ni una recomendación: la decisión es tuya.',
    classLabel: 'Tipo de decisión',
    classNote: 'La clase la calcula el Motor con tus Hechos. Para cambiarla, corrige los Hechos.',
    class: {
      ventana: {
        chip: 'VENTANA',
        firm: 'Es una Ventana: al menos una Opción no se puede deshacer, puede llevarte a la Ruina o deshacerla costaría mucho. Merece deliberación y, antes de comprometerte, un Pre-mortem y un Plan de Contención.',
        doubt: 'Se trata como Ventana porque faltan hechos: no has declarado si alguna Opción se puede deshacer, cuánto costaría deshacerla o si hay riesgo de Ruina. Si los declaras, la clase puede cambiar.',
      },
      canica: {
        chip: 'CANICA',
        firm: 'Es una Canica: todas las Opciones se pueden deshacer a un coste asumible y ninguna tiene riesgo de Ruina. Decide sin darle demasiadas vueltas y aprende del resultado.',
      },
    },
    profileLabel: 'Perfil de Asimetría',
    profile: {
      convex: 'CONVEXO',
      linear: 'LINEAL',
      concave: 'CÓNCAVO',
    },
    byDoubtChip: 'POR DUDA',
    explanations: {
      llmNote: 'Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian.',
    },
    warningsLabel: 'Avisos',
    warnings: {
      concave: {
        firm: '«{{option}}» tiene un perfil cóncavo: la pérdida máxima no está acotada o hay riesgo de Ruina. Lo que puedes perder pesa más que lo que puedes ganar.',
        doubt: 'No has declarado si la pérdida máxima de «{{option}}» está acotada o si hay riesgo de Ruina; mientras no lo hagas, se trata como cóncava.',
      },
    },
    signalsLabel: 'Señales Heurísticas',
    signals: {
      barbell: {
        title: 'BARBELL',
        firm: 'Es un término medio: la pérdida está acotada pero no es pequeña y la ganancia es limitada. Valora partirla en un núcleo muy seguro y una apuesta pequeña con ganancia abierta (~90/10).',
        doubt: 'Podría ser un término medio. Declara si la pérdida máxima está acotada, cuánto pesa y si la ganancia está abierta para saber si conviene un núcleo muy seguro y una apuesta pequeña (~90/10).',
      },
      via_negativa: {
        title: 'VIA NEGATIVA',
        firm: 'Esta Opción añade complejidad y hay una vía por sustracción. ¿Qué puedes quitar primero?',
        doubt: 'No has declarado si esta Opción añade complejidad o si hay algo que quitar en su lugar. ¿Qué puedes quitar primero?',
      },
      lindy: {
        title: 'LINDY',
        firm: 'Depende de algo nuevo sin historial y existe una práctica longeva equivalente. Lo que ha sobrevivido mucho tiempo suele seguir sobreviviendo: compáralo antes de apostar por lo nuevo.',
        doubt: 'No has declarado si depende de algo nuevo sin historial o si hay una práctica longeva equivalente. Compruébalo antes de apostar por lo nuevo.',
      },
      skin_in_the_game: {
        title: 'SKIN IN THE GAME',
        firm: 'Las consecuencias recaen sobre otros que no las asumen como tú, o te basas en el consejo de alguien que no pierde nada si sale mal. Pesa ese desequilibrio antes de decidir.',
        doubt: 'No has declarado si las consecuencias recaen sobre otros ni si te basas en el consejo de alguien que no arriesga nada. Revísalo antes de decidir.',
      },
    },
    reasons: {
      reversibility: {
        irreversible: 'No se puede deshacer.',
        ruin_risk: 'Hay riesgo de Ruina.',
        reversal_cost_high: 'Deshacerla costaría mucho.',
        reversibility_unknown: 'No has declarado si se puede deshacer.',
        ruin_risk_unknown: 'No has declarado si hay riesgo de Ruina.',
        reversal_cost_unknown: 'No has declarado cuánto costaría deshacerla.',
        reversible: 'Se puede deshacer.',
        partially_reversible: 'Se puede deshacer en parte.',
        reversal_cost_low: 'Deshacerla costaría poco.',
        reversal_cost_medium: 'Deshacerla tendría un coste asumible.',
        no_ruin_risk: 'Sin riesgo de Ruina.',
      },
      asymmetry: {
        ruin_risk: 'Hay riesgo de Ruina.',
        l_max_unbounded: 'La pérdida máxima no está acotada.',
        ruin_risk_unknown: 'No has declarado si hay riesgo de Ruina.',
        l_max_unknown: 'No has declarado si la pérdida máxima está acotada.',
        no_ruin_risk: 'Sin riesgo de Ruina.',
        l_max_bounded: 'La pérdida máxima está acotada.',
        upside_open: 'La ganancia posible está abierta.',
        upside_bounded: 'La ganancia posible está limitada.',
        upside_unknown: 'No has declarado si la ganancia posible está abierta o limitada.',
      },
    },
    correctFacts: 'Corregir Hechos',
    correctFactsHint: 'Abre los Hechos de este Dilema; al confirmarlos se vuelve a evaluar',
    // Acción, título, botones y error se reutilizan de `intake.discard`; solo el cuerpo cambia.
    discardBody:
      'Dejará de estar entre tus Evaluados y no podrás volver a corregir sus Hechos. Después podrás borrarlo desde Intake.',
    commit: {
      action: 'Comprometer Decisión',
      hint: 'Elige una Opción, tu Criterio de Éxito, tu Confianza Inicial y tus Supuestos, y séllalos',
      ventanaAction: 'Comprometer Ventana',
      ventanaHint:
        'Antes de sellar te pedirá la pérdida máxima acotada, un Pre-mortem y un Plan de Contención',
    },
    unavailable: {
      title: 'Esta Evaluación no está disponible',
      back: 'Volver',
    },
    list: {
      label: 'Evaluados',
      chip: 'EVALUADO',
      open: 'Abrir Evaluación: {{preview}}',
    },
  },
  commit: {
    title: 'Comprometer Decisión',
    intro:
      'Deja escrito qué vas a hacer y qué esperas. Al sellar, tu razonamiento se guarda tal cual: no podrás editarlo y no lo verás hasta registrar el Resultado Real en la Revisión a Ciegas.',
    option: {
      label: 'Opción elegida',
    },
    criterion: {
      label: 'Criterio de Éxito',
      placeholder: '¿Qué tendría que pasar para que consideres que salió bien?',
      hint: 'Concreto y comprobable cuando llegue la Revisión.',
    },
    confidence: {
      label: 'CONFIANZA INICIAL',
      hint: 'Tu estimación, de 0 a 100, de que se cumplirá el Criterio. La escribes tú: la app no la calcula.',
      a11y: 'Confianza Inicial, de 0 a 100',
      suffix: '%',
    },
    assumptions: {
      label: 'Supuestos',
      hint: 'Entre 2 y 4 cosas que tienen que seguir siendo ciertas para que funcione. Marca al menos una como Clave.',
      placeholder: 'Supuesto {{n}}',
      a11yText: 'Texto del Supuesto {{n}}',
      add: 'Añadir Supuesto',
      remove: 'Quitar',
      a11yRemove: 'Quitar el Supuesto {{n}}',
      weightKey: 'Clave',
      weightSecondary: 'Secundario',
      a11yWeight: 'Peso del Supuesto {{n}}',
    },
    horizon: {
      label: 'HORIZONTE',
      value: '{{days}} DÍAS',
      note: 'La Revisión a Ciegas será dentro de {{days}} días. Hasta entonces no verás este razonamiento.',
    },
    submit: 'Sellar y comprometer',
    submitHint: 'Guarda la Decisión con su razonamiento sellado; después no se puede editar',
    ventana: {
      chip: 'VENTANA',
      intro:
        'Es una Ventana: una puerta que quizá no puedas volver a cruzar. Antes de sellar, acota lo peor que puedes perder, imagina que ha salido mal y decide cómo lo contendrías.',
      lMax: {
        label: 'Pérdida máxima (L_max)',
        hint: 'Lo peor que puedes perder con la Opción elegida, en palabras concretas. Viene de tus Hechos; puedes precisarla.',
        a11y: 'Pérdida máxima de la Opción elegida',
        chooseFirst: 'Elige primero la Opción para ver su pérdida máxima.',
      },
      lMaxBlocked: {
        title: 'No se puede comprometer todavía',
        unbounded:
          'En tus Hechos, la pérdida máxima de esta Opción no está acotada: podría llevarte a la Ruina. Una Ventana solo se compromete con una pérdida máxima acotada. Corrige los Hechos si puedes ponerle un límite, o elige otra Opción.',
        unknown:
          'En tus Hechos no has indicado si la pérdida máxima de esta Opción está acotada. Una Ventana solo se compromete con una pérdida máxima acotada. Corrige los Hechos para indicarlo, o elige otra Opción.',
        correctFacts: 'Corregir Hechos',
      },
      preMortem: {
        label: 'Pre-mortem',
        placeholder: 'Imagina que dentro de un tiempo ha salido mal. ¿Qué ha pasado?',
        hint: 'Escribe la causa más probable del fracaso, como si ya hubiera ocurrido.',
      },
      containment: {
        label: 'Plan de Contención',
        placeholder: 'Si empieza a salir mal, ¿qué harás para limitar el daño?',
        hint: 'Qué señal te avisará y qué harás entonces para que la pérdida no pase de lo acotado.',
      },
      submit: 'Mantén pulsado para sellar',
      submitHint: 'Mantén pulsado para guardar la Decisión con su razonamiento sellado; después no se puede editar',
      holdHint: 'Mantén pulsado el botón para sellar, o confirma con un diálogo.',
      dialogAction: 'Confirmar con un diálogo',
      dialogActionHint: 'Abre una confirmación para sellar la Decisión sin mantener pulsado',
      a11yActivate: 'Sellar y comprometer con confirmación',
      dialog: {
        title: '¿Sellar y comprometer esta Ventana?',
        body: 'Tu razonamiento quedará sellado: no podrás editarlo y no lo verás hasta registrar el Resultado Real en la Revisión a Ciegas.',
        cancel: 'Cancelar',
        confirm: 'Sellar y comprometer',
      },
    },
    barbell: {
      title: 'Estructura Barbell',
      chip: 'BARBELL ~90/10',
      introFirm:
        'El Motor ve esta Opción como un término medio. En lugar del centro moderado, puedes partir esta Decisión en una parte muy segura (la mayor) y una apuesta pequeña con ganancia abierta. Es opcional.',
      introDoubt:
        'Por lo que no sabes de esta Opción, podría ser un término medio. Si te encaja, parte esta Decisión en una parte muy segura (la mayor) y una apuesta pequeña con ganancia abierta. Es opcional.',
      optional: 'OPCIONAL',
      safe: {
        label: 'Parte segura',
        hint: 'Lo que mantienes a salvo pase lo que pase: el grueso de la Decisión.',
        placeholder: '¿Qué conservas intacto?',
      },
      bet: {
        label: 'Apuesta convexa',
        hint: 'Una apuesta pequeña, con pérdida acotada y ganancia abierta.',
        placeholder: '¿Qué pruebas en pequeño?',
      },
      bar: {
        a11y: 'Barra Barbell: una parte segura grande y una apuesta convexa pequeña, en proporción de plantilla 90 a 10',
        safeLegend: 'Parte segura ~90',
        betLegend: 'Apuesta convexa ~10',
      },
    },
    errors: {
      option_missing: 'Elige la Opción que vas a llevar a cabo.',
      option_not_in_dilemma: 'Esa Opción ya no forma parte del Dilema. Elige otra.',
      criterion_empty: 'Escribe tu Criterio de Éxito.',
      criterion_too_long: 'El Criterio de Éxito es demasiado largo.',
      confidence_missing: 'Escribe tu Confianza Inicial, de 0 a 100.',
      confidence_invalid: 'La Confianza Inicial debe ser un número entero de 0 a 100.',
      assumptions_count: 'Escribe entre 2 y 4 Supuestos.',
      assumption_empty: 'Completa todos los Supuestos o quita los que sobren.',
      assumption_too_long: 'Uno de los Supuestos es demasiado largo.',
      assumption_key_missing: 'Marca al menos un Supuesto como Clave.',
      l_max_not_bounded: 'La pérdida máxima de esta Opción no está acotada en tus Hechos. Corrígelos o elige otra Opción.',
      l_max_unknown: 'No has indicado en tus Hechos si la pérdida máxima de esta Opción está acotada. Corrígelos o elige otra Opción.',
      l_max_empty: 'Escribe la pérdida máxima de la Opción elegida.',
      l_max_too_long: 'La pérdida máxima es demasiado larga.',
      pre_mortem_empty: 'Escribe tu Pre-mortem: qué habría salido mal.',
      pre_mortem_too_long: 'El Pre-mortem es demasiado largo.',
      containment_empty: 'Escribe tu Plan de Contención.',
      containment_too_long: 'El Plan de Contención es demasiado largo.',
      barbell_incomplete: 'Para la estructura Barbell, escribe las dos partes o deja ambas vacías.',
      barbell_safe_too_long: 'La parte segura del Barbell es demasiado larga.',
      barbell_bet_too_long: 'La apuesta convexa del Barbell es demasiado larga.',
      barbell_not_signaled: 'La Opción elegida no tiene Señal Barbell: deja vacía la estructura Barbell.',
      generic: 'No se ha podido comprometer la Decisión. Inténtalo de nuevo.',
    },
    done: {
      title: 'Decisión comprometida',
      body: 'Tu razonamiento ha quedado sellado: no se puede editar y no lo verás hasta que registres el Resultado Real en la Revisión a Ciegas, dentro de {{days}} días. Así podrás comparar lo que pensabas con lo que pasó sin reescribirlo.',
      back: 'Volver a Intake',
      barbell: 'Con estructura Barbell: una parte segura y una apuesta convexa.',
    },
    unavailable: {
      title: 'Este Dilema no se puede comprometer aquí',
      back: 'Volver',
    },
  },
  activas: {
    validity: {
      fresh: 'FRESH',
      aging: 'AGING',
      stale: 'STALE',
    },
    filters: {
      label: 'Filtrar por Validez',
      all: 'Todas',
      fresh: 'Fresh',
      aging: 'Aging',
      stale: 'Stale',
      option: '{{filter}} ({{count}})',
    },
    card: {
      chosenOption: 'OPCIÓN ELEGIDA',
      barbell: 'Estructura Barbell sellada: verás sus partes al registrar el Resultado Real.',
      a11yCheckin: 'Abrir el Check-in de Supuestos de {{option}}',
      checkinDue: 'CHECK-IN PENDIENTE',
    },
    remindersOff: {
      title: 'Recordatorios desactivados',
      body: 'Las notificaciones están desactivadas, así que no te avisaremos. Check-ins pendientes: {{count}}. Revísalos aquí: las Decisiones marcadas como Check-in pendiente.',
    },
    empty: {
      title: 'Aún no tienes Decisiones activas',
      body: 'Plantea un Dilema y, desde su Evaluación, compromete una Decisión. Aquí verás su clase y su Validez.',
    },
    filterEmpty: 'Ninguna Decisión activa en {{filter}}.',
    loadError: 'No se pudieron cargar tus Decisiones. Vuelve a abrir la pestaña.',
  },
  checkin: {
    title: 'Check-in de Supuestos',
    validityLabel: 'VALIDEZ TRAS EL CHECK-IN',
    assumptionsLabel: 'Tus Supuestos',
    intro: 'Marca cómo está hoy cada Supuesto. La Validez se recalcula sola: no se puede editar.',
    state: {
      intact: 'Intacto',
      weakened: 'Debilitado',
      broken: 'Roto',
    },
    a11yState: 'Estado del Supuesto {{n}}',
    brokenWarning: 'Roto es definitivo: después no podrás volver a marcarlo Intacto ni Debilitado.',
    brokenFinal: 'Este Supuesto está Roto: es definitivo y ya no se puede cambiar.',
    noChanges: 'Marca al menos un Supuesto con un estado distinto para guardar.',
    save: 'Guardar Check-in',
    saved: 'Check-in guardado.',
    confirmUnchanged: 'Todo sigue igual',
    savedUnchanged: 'Check-in guardado: todo sigue igual.',
    staleNote: 'Un Supuesto Clave está Roto: la Decisión está Stale. Plantéate si sigue teniendo sentido.',
    back: 'Volver a Activas',
    unavailable: 'Esta Decisión no admite Check-in: no está en curso o ya tiene su Resultado Real.',
    loadError: 'No se pudo cargar el Check-in. Vuelve a abrirlo desde Activas.',
    errors: {
      not_found: 'Esta Decisión ya no existe.',
      not_in_progress: 'Esta Decisión ya no está en curso: no se ha guardado el Check-in.',
      empty: 'No hay cambios que guardar.',
      invalid_input: 'Los datos del Check-in no son válidos. Vuelve a abrirlo desde Activas.',
      invalid_transition: 'Un Supuesto Roto no puede volver a Intacto ni a Debilitado.',
      state_conflict: 'Los Supuestos han cambiado mientras tanto. Vuelve a abrir el Check-in.',
    },
  },
  reminders: {
    checkin: {
      title: 'Check-in de Supuestos',
      body: 'Han pasado {{days}} días: revisa si tus Supuestos siguen en pie.',
    },
    channel: {
      checkin: 'Recordatorios de Check-in',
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
  crisis: {
    title: 'Recursos de ayuda',
    heading: 'Paramos aquí un momento',
    body: 'Lo que has escrito sugiere que tú o alguien cercano podéis estar pasando por algo muy difícil o en peligro. Eso merece ayuda de personas, no un análisis de opciones. Si hay un peligro inmediato, llama ahora a emergencias.',
    notEvaluated: 'No hemos analizado ni evaluado este Dilema. Tu texto sigue guardado solo en este dispositivo: puedes editarlo o descartarlo cuando quieras.',
    resourcesTitle: 'Puedes hablar con alguien ahora',
    call: 'Llamar al {{number}}',
    callLabel: 'Llamar a {{name}}, {{number}}',
    open: 'Abrir',
    openLabel: 'Abrir {{name}}',
    backHome: 'Volver al inicio',
    resources: {
      es024: {
        name: 'Línea 024',
        description: 'Atención a la conducta suicida. Gratuita, confidencial y disponible las 24 horas.',
      },
      es112: {
        name: 'Emergencias 112',
        description: 'Si tú u otra persona estáis en peligro inmediato.',
      },
      us988: {
        name: '988 Suicide & Crisis Lifeline',
        description: 'Línea de crisis y prevención del suicidio de EE. UU. Llamada o SMS, 24 horas.',
      },
      us911: {
        name: 'Emergencias 911',
        description: 'Si tú u otra persona estáis en peligro inmediato.',
      },
      gbSamaritans: {
        name: 'Samaritans',
        description: 'Escucha confidencial en Reino Unido e Irlanda. Gratuita y disponible las 24 horas.',
      },
      gb999: {
        name: 'Emergencias 999',
        description: 'Si tú u otra persona estáis en peligro inmediato.',
      },
      localEmergency: {
        name: 'Número local de emergencias',
        description: 'Si hay un peligro inmediato, llama al número de emergencias de tu país (112 en la UE).',
      },
      findAHelpline: {
        name: 'Find A Helpline',
        description: 'Directorio internacional de líneas de ayuda gratuitas y confidenciales por país.',
      },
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
