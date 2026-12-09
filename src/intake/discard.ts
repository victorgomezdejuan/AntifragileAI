/**
 * Descarte y borrado de Dilemas (sin React). Máquina de estados: `draft`/`evaluated` -> `discarded`
 * (terminal); solo un `discarded` se puede borrar (borrado físico con cascada a Opciones y Hechos).
 * Un `committed` nunca se descarta ni se borra por esta vía. Los errores llevan solo código e id.
 */
import { createDilemmaRepository } from '@/db';
import type { SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { DilemmaNotDeletableError, DilemmaNotDiscardableError } from './errors';

export interface DiscardedSummary {
  id: number;
  text: string;
  updatedAt: number;
}

// Las lecturas no usan el reloj; el repositorio lo pide en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/** Pasa un Dilema `draft` o `evaluated` a `discarded`; si no, lanza `DilemmaNotDiscardableError`. */
export async function discardDilemma(db: SqlDatabase, clock: Clock, id: number): Promise<void> {
  const discarded = await createDilemmaRepository(db, clock).discard(id);
  if (!discarded) throw new DilemmaNotDiscardableError(id);
}

/** Borra un Dilema `discarded` con sus Opciones y Hechos; si no, lanza `DilemmaNotDeletableError`. */
export async function deleteDiscardedDilemma(db: SqlDatabase, clock: Clock, id: number): Promise<void> {
  const deleted = await createDilemmaRepository(db, clock).deleteDiscarded(id);
  if (!deleted) throw new DilemmaNotDeletableError(id);
}

/** Dilemas descartados, del descartado más recientemente al más antiguo. */
export async function listDiscarded(db: SqlDatabase): Promise<DiscardedSummary[]> {
  const discarded = await createDilemmaRepository(db, READ_ONLY_CLOCK).listByStatus('discarded');
  return discarded.map((dilemma) => ({ id: dilemma.id, text: dilemma.text, updatedAt: dilemma.updatedAt }));
}
