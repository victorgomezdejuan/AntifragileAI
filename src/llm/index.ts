/**
 * API pública de la extracción LLM en la app: contrato, validador, cliente del proxy, mapeo al
 * formulario de Hechos, configuración, token de instalación y puerta inyectable (`gateway`). El
 * proxy (`proxy/`) importa solo `./extraction/*`, nunca este índice.
 */
export * from './extraction/contract';
export * from './extraction/validate';
export * from './client';
export * from './mapping';
export * from './config';
export * from './installationToken';
export * from './gateway';
// Explicaciones redactadas por el LLM (`llm-explanations`). El proxy importa solo `./explanation/*`.
export * from './explanation/contract';
export * from './explanation/validate';
export * from './explanationClient';
export * from './explanationGateway';
