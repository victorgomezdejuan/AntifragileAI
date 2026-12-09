/**
 * API pública de la extracción LLM en la app: contrato, validador, cliente del proxy y mapeo al
 * formulario de Hechos. El proxy (`proxy/`) importa solo `./extraction/*`, nunca este índice.
 */
export * from './extraction/contract';
export * from './extraction/validate';
export * from './client';
export * from './mapping';
