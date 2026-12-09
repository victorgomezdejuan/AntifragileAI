/**
 * Extracción LLM -> respuestas del formulario de Hechos (`OptionFactsAnswers`). Pura.
 *
 * Un hecho `null` del LLM ("el texto no lo dice") se mapea a pregunta **sin responder**
 * (`undefined`), nunca a "No lo sé" (`'unknown'`): la duda la elige el usuario de forma consciente,
 * y el prefill no puede convertir el silencio del texto en Señales por duda. Las condicionales que
 * no aplican se quitan. El mapeo no confirma ni escribe en la base.
 */
import { applicableFields, FACT_FIELDS, type OptionFactsAnswers } from '@/intake/facts';

import type { ExtractedFacts } from './extraction/contract';

export function toOptionFactsAnswers(extracted: ExtractedFacts): OptionFactsAnswers {
  const answers: OptionFactsAnswers = {
    ruinDomains: extracted.ruinRisk === true ? [...extracted.ruinDomains] : [],
    lMaxText: extracted.lMaxText,
    upsideText: extracted.upsideText,
  };
  const writable = answers as unknown as Record<string, unknown>;
  for (const field of FACT_FIELDS) {
    const value = extracted[field];
    if (value !== null) writable[field] = value;
  }
  const applicable = applicableFields(answers);
  for (const field of FACT_FIELDS) {
    if (!applicable.includes(field)) delete writable[field];
  }
  return answers;
}
