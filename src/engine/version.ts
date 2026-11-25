/**
 * Versión del Motor Heurístico (semver). Se incluye en cada salida y se sella con la Decisión
 * (`decision.engine_version`). Sube si cambia la salida de alguna regla para la misma entrada
 * (minor también al añadir una regla). 0.1.0: regla 1. 0.2.0: + regla 2 (Asimetría).
 * 0.3.0: + regla 3 (Barbell). 0.4.0: + regla 4 (Via Negativa). 0.5.0: + regla 5 (Lindy).
 * 0.6.0: + regla 6 (Skin in the Game).
 */
export const ENGINE_VERSION = '0.6.0';
