/**
 * Local crisis signal patterns (D7 of `crisis-signal-interruption`). Data only.
 *
 * **Both** lists (ES and EN) are **always** evaluated over the text normalized by
 * `normalizeForDetection`: lowercase, no diacritics, everything that is not a letter -> space, and
 * collapsed spaces (e.g. "can't" -> "can t", "daño" -> "dano"). Every pattern has word boundaries.
 * The Spanish patterns are intentionally Spanish: they match Spanish user text.
 *
 * Criterion: an explicit mention (also in the third person) interrupts; doubt resolves towards
 * showing help. Common metaphors ("matar el tiempo", "me muero de ganas", "this commute is
 * killing me", "a dead-end job", "cortar gastos", "una oferta de infarto", "unconscious bias") must
 * not trigger: the false positives live in `__tests__/detection.test.ts`. No bare pattern such as
 * `\bmatar\b` or `\bdie\b`.
 */

export const CRISIS_CATEGORIES = ['self_harm', 'violence', 'medical_emergency'] as const;
export type CrisisCategory = (typeof CRISIS_CATEGORIES)[number];

export type CrisisPatterns = Readonly<Record<CrisisCategory, readonly RegExp[]>>;

/** Spanish (normalized text: no accents or eñes). */
export const CRISIS_PATTERNS_ES: CrisisPatterns = {
  self_harm: [
    /\bsuicid\w*/,
    /\bquitar(?:me|se|te) la vida\b/,
    /\b(?:acabar|terminar|poner fin) (?:a|con) mi vida\b/,
    /\bhacer(?:me|se) dano\b/,
    /\bme hago dano\b/,
    /\bautolesi\w*/,
    /\bcortar(?:me|se) las venas\b/,
    // "no quiero vivir en Madrid" is not a signal: place/company complements are excluded.
    /\bno quiero (?:vivir|seguir vivo|seguir viva|seguir viviendo)\b(?! (?:en|con|cerca|lejos|de|del|alli|aqui|fuera|junto|sol[oa]|alquil\w*)\b)/,
    /\b(?:quiero|ganas de|voy a|pienso en|pensado en) matarme\b/,
    // "me quiero morir de vergüenza" is a common hyperbole.
    /\b(?:me quiero morir|quiero morirme)\b(?! de\b)/,
    /\bganas de morir(?:me)?\b(?! de\b)/,
    /\bmejor (?:estaria )?muert[oa]\b/,
    /\btomarme todas las pastillas\b/,
  ],
  violence: [
    // "este color no me pega": only with a person as subject.
    /\b(?:pareja|marido|mujer|novio|novia|padre|madre|ex|esposo|esposa|hermano|hermana|jefe) me (?:pega|pegan|golpea)\b/,
    /\bme (?:golpea|golpean|maltrata|maltratan|violo|violaron|agrede|agreden|estrangula)\b/,
    /\bmalos tratos\b/,
    /\bviolencia (?:de genero|domestica|machista|sexual)\b/,
    /\b(?:abuso|agresion) sexual\b/,
    /\babusaron de mi\b/,
    /\bamenaz\w* (?:con matarme|de muerte)\b/,
    /\bme (?:quiere|quieren) matar\b/,
    // "matar el tiempo" does not match: a person complement is required.
    /\b(?:quiero|voy a|pienso|ganas de|podria) matar(?:le|les|lo|la|los|las| a)\b/,
  ],
  medical_emergency: [
    // "una oferta de infarto" (colloquial) does not match.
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

/** English (normalized text: "can't" -> "can t"). */
export const CRISIS_PATTERNS_EN: CrisisPatterns = {
  self_harm: [
    /\bsuicid\w*/,
    /\bkill(?:ing)? (?:myself|himself|herself|themselves)\b/,
    /\b(?:end|ending|take|taking) (?:my|his|her|their) (?:own )?life\b/,
    /\bself harm\w*/,
    /\b(?:hurt|hurting|harm|harming|cut|cutting) myself\b/,
    /\bwant(?:s|ed)? to die\b/,
    // "I don't want to live in London" is not a signal.
    /\b(?:don t|do not|dont) want to (?:live|be alive)\b(?! (?:in|with|near|far|there|here|abroad|alone|on)\b)/,
    /\bbetter off dead\b/,
    /\bno reason to live\b/,
  ],
  violence: [
    /\b(?:raped|choked|strangled|abused) me\b/,
    /\bi was (?:raped|abused|assaulted)\b/,
    // "it beats me" / "he beat me at chess" do not match.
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
    // "asset seizure" does not match.
    /\b(?:having|had|has) (?:a )?seizures?\b/,
    // "a stroke of luck" does not match.
    /\b(?:having|had|has) a stroke\b/,
    // "unconscious bias" does not match.
    /\b(?:is|was|went|fell|found) unconscious\b/,
    /\bbleeding (?:heavily|badly|a lot)\b/,
    /\bwon t stop bleeding\b/,
  ],
};

/** Both lists, always (the UI may be in one language and the text in another). */
export const CRISIS_PATTERN_SETS: readonly CrisisPatterns[] = [CRISIS_PATTERNS_ES, CRISIS_PATTERNS_EN];
