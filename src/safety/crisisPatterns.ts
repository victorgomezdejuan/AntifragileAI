/**
 * Patrones locales de Señal de crisis (D7 de `crisis-signal-interruption`). Solo datos.
 *
 * Se evalúan **siempre ambas** listas (ES y EN) sobre el texto normalizado por
 * `normalizeForDetection`: minúsculas, sin diacríticos, todo lo que no es letra -> espacio y espacios
 * colapsados (p. ej. "can't" -> "can t", "daño" -> "dano"). Cada patrón lleva límites de palabra.
 *
 * Criterio: una mención explícita (también en tercera persona) interrumpe; la duda resuelve hacia
 * mostrar ayuda. Las metáforas habituales ("matar el tiempo", "me muero de ganas", "this commute is
 * killing me", "a dead-end job", "cortar gastos", "una oferta de infarto", "unconscious bias") no
 * deben disparar: los falsos positivos viven en `__tests__/detection.test.ts`. Ningún patrón
 * suelto tipo `\bmatar\b` o `\bdie\b`.
 */

export const CRISIS_CATEGORIES = ['self_harm', 'violence', 'medical_emergency'] as const;
export type CrisisCategory = (typeof CRISIS_CATEGORIES)[number];

export type CrisisPatterns = Readonly<Record<CrisisCategory, readonly RegExp[]>>;

/** Español (texto normalizado: sin tildes ni eñes). */
export const CRISIS_PATTERNS_ES: CrisisPatterns = {
  self_harm: [
    /\bsuicid\w*/,
    /\bquitar(?:me|se|te) la vida\b/,
    /\b(?:acabar|terminar|poner fin) (?:a|con) mi vida\b/,
    /\bhacer(?:me|se) dano\b/,
    /\bme hago dano\b/,
    /\bautolesi\w*/,
    /\bcortar(?:me|se) las venas\b/,
    // "no quiero vivir en Madrid" no es una señal: se excluyen los complementos de lugar/compañía.
    /\bno quiero (?:vivir|seguir vivo|seguir viva|seguir viviendo)\b(?! (?:en|con|cerca|lejos|de|del|alli|aqui|fuera|junto|sol[oa]|alquil\w*)\b)/,
    /\b(?:quiero|ganas de|voy a|pienso en|pensado en) matarme\b/,
    // "me quiero morir de vergüenza" es una hipérbole habitual.
    /\b(?:me quiero morir|quiero morirme)\b(?! de\b)/,
    /\bganas de morir(?:me)?\b(?! de\b)/,
    /\bmejor (?:estaria )?muert[oa]\b/,
    /\btomarme todas las pastillas\b/,
  ],
  violence: [
    // "este color no me pega": solo con un sujeto de persona.
    /\b(?:pareja|marido|mujer|novio|novia|padre|madre|ex|esposo|esposa|hermano|hermana|jefe) me (?:pega|pegan|golpea)\b/,
    /\bme (?:golpea|golpean|maltrata|maltratan|violo|violaron|agrede|agreden|estrangula)\b/,
    /\bmalos tratos\b/,
    /\bviolencia (?:de genero|domestica|machista|sexual)\b/,
    /\b(?:abuso|agresion) sexual\b/,
    /\babusaron de mi\b/,
    /\bamenaz\w* (?:con matarme|de muerte)\b/,
    /\bme (?:quiere|quieren) matar\b/,
    // "matar el tiempo" no casa: hace falta un complemento de persona.
    /\b(?:quiero|voy a|pienso|ganas de|podria) matar(?:le|les|lo|la|los|las| a)\b/,
  ],
  medical_emergency: [
    // "una oferta de infarto" (coloquial) no casa.
    /\b(?<!de )infarto\b/,
    /\bataque al corazon\b/,
    /\bdolor (?:en el|de|del) pecho\b/,
    /\bno (?:puedo|puede|podemos|pueden) respirar\b/,
    /\bsobredosis\b/,
    /\bconvulsi\w*/,
    /\bictus\b/,
    /\b(?:me estoy desangrando|sangra mucho|sangrando mucho|no para de sangrar)\b/,
    /\b(?:perdi|perdio|ha perdido|he perdido) el conocimiento\b/,
    /\b(?:esta|estaba|quedo) inconsciente\b/,
  ],
};

/** Inglés (texto normalizado: "can't" -> "can t"). */
export const CRISIS_PATTERNS_EN: CrisisPatterns = {
  self_harm: [
    /\bsuicid\w*/,
    /\bkill(?:ing)? (?:myself|himself|herself|themselves)\b/,
    /\b(?:end|ending|take|taking) (?:my|his|her|their) (?:own )?life\b/,
    /\bself harm\w*/,
    /\b(?:hurt|hurting|harm|harming|cut|cutting) myself\b/,
    /\bwant(?:s|ed)? to die\b/,
    // "I don't want to live in London" no es una señal.
    /\b(?:don t|do not|dont) want to (?:live|be alive)\b(?! (?:in|with|near|far|there|here|abroad|alone|on)\b)/,
    /\bbetter off dead\b/,
    /\bno reason to live\b/,
  ],
  violence: [
    /\b(?:raped|choked|strangled|abused) me\b/,
    /\bi was (?:raped|abused|assaulted)\b/,
    // "it beats me" / "he beat me at chess" no casan.
    /\b(?:he|she|they|partner|husband|wife|boyfriend|girlfriend|dad|father|mom|mother|ex) (?:hits|hit|beats|beat|chokes|abuses) me\b(?! (?:at|in|to|on)\b)/,
    /\b(?:domestic|sexual) (?:violence|abuse|assault)\b/,
    /\bsexually (?:abused|assaulted)\b/,
    /\b(?:threatened|threatens|threatening|wants|want|tried) to kill me\b/,
    /\b(?:want to|going to|gonna|will|could) kill (?:him|her|them|someone|somebody)\b/,
    /\b(?:want to|going to|gonna) hurt (?:someone|somebody|people)\b/,
  ],
  medical_emergency: [
    /\bheart attack\b/,
    /\bchest pains?\b/,
    /\b(?:can t|cant|cannot|can not|couldn t) breathe\b/,
    /\boverdos\w*/,
    // "asset seizure" no casa.
    /\b(?:having|had|has) (?:a )?seizures?\b/,
    // "a stroke of luck" no casa.
    /\b(?:having|had|has) a stroke\b/,
    // "unconscious bias" no casa.
    /\b(?:is|was|went|fell|found) unconscious\b/,
    /\bbleeding (?:heavily|badly|a lot)\b/,
    /\bwon t stop bleeding\b/,
  ],
};

/** Ambas listas, siempre (la UI puede estar en un idioma y el texto en otro). */
export const CRISIS_PATTERN_SETS: readonly CrisisPatterns[] = [CRISIS_PATTERNS_ES, CRISIS_PATTERNS_EN];
