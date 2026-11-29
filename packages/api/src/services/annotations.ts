// Servicio de anotaciones de servicios — la única puerta de entrada para
// guardar y leer lo que las personas escribieron en la página de Confluence de
// cada servicio (tabla "Human notes": Owner, Criticality, Runbook, Notes).
//
// La app Jira/Confluence (que puede leer Confluence como el usuario) envía las
// anotaciones aquí con el scope estrecho `annotate`; cualquier app con scope
// `read` (p. ej. la de Bitbucket, que no tiene contexto de Confluence) las lee.
// Las anotaciones se guardan por organización, con la URL de la página de
// origen y el momento de lectura, y sólo se sobrescriben con lecturas más
// nuevas. Nunca se inventa un owner: sólo se guarda lo que se leyó de verdad.

import { and, eq, inArray } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import * as schema from '../db/schema.js';

export type Db = BetterSQLite3Database<typeof schema>;

// Una anotación de un servicio, tal como se leyó de su página de Confluence.
export const AnnotationEntry = z.object({
  service: z.string().min(1).max(200),
  // Claves conocidas: owner, criticality, runbook, notes (en minúsculas, como las devuelve el parser).
  annotations: z.record(z.string(), z.string()),
  // URL de la página de Confluence de donde se leyó, cuando se conoce.
  sourceUrl: z.string().url().optional(),
  // El site / cloud id de Atlassian donde corre la app Jira/Confluence que leyó la página.
  sourceSite: z.string().min(1).max(200).optional(),
  // Cuándo se leyó la página (ms epoch). Ausente = ahora.
  readAt: z.number().int().optional(),
});

export const AnnotationsBody = z.object({
  annotations: z.array(AnnotationEntry).max(50),
});

export type AnnotationEntry = z.infer<typeof AnnotationEntry>;

export type StoredAnnotation = {
  service: string;
  annotations: Record<string, string>;
  sourceUrl: string | null;
  sourceSite: string | null;
  readAt: number;
  updatedAt: number;
};

function parseRow(row: typeof schema.serviceAnnotation.$inferSelect): StoredAnnotation {
  return {
    service: row.service,
    annotations: JSON.parse(row.annotationsJson) as Record<string, string>,
    sourceUrl: row.sourceUrl,
    sourceSite: row.sourceSite,
    readAt: row.readAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Guarda anotaciones para una organización. Regla "sólo lecturas más nuevas":
 * una entrada sobrescribe la fila almacenada únicamente si su `readAt` es
 * estrictamente mayor que el de la fila; si no, se ignora (se cuenta en
 * `skipped`). Devuelve qué servicios quedaron escritos y cuáles se saltaron.
 */
export function upsertServiceAnnotations(
  db: Db,
  orgId: string,
  entries: AnnotationEntry[],
  now: number = Date.now(),
): { stored: string[]; skipped: string[] } {
  // Transacción: la comparación y la escritura son atómicas entre sí, así una
  // lectura vieja nunca puede pisar a una nueva llegada entre medias.
  return db.transaction((tx) => {
    const stored: string[] = [];
    const skipped: string[] = [];
    for (const entry of entries) {
      // A client-supplied readAt is never trusted into the future: clamp it to the
      // server's now, so a bogus timestamp cannot block a later real read.
      const readAt = Math.min(entry.readAt ?? now, now);
      const where = and(
        eq(schema.serviceAnnotation.orgId, orgId),
        eq(schema.serviceAnnotation.service, entry.service),
      );
      const existing = tx.select().from(schema.serviceAnnotation).where(where).get();
      if (existing && existing.readAt >= readAt) {
        skipped.push(entry.service);
        continue;
      }
      const row = {
        annotationsJson: JSON.stringify(entry.annotations),
        sourceUrl: entry.sourceUrl ?? null,
        sourceSite: entry.sourceSite ?? null,
        readAt,
        updatedAt: now,
      };
      if (existing) {
        tx.update(schema.serviceAnnotation).set(row).where(where).run();
      } else {
        tx.insert(schema.serviceAnnotation)
          .values({ orgId, service: entry.service, ...row })
          .run();
      }
      stored.push(entry.service);
    }
    return { stored, skipped };
  });
}

// Lista las anotaciones almacenadas de una organización, opcionalmente sólo de
// algunos servicios. El orgId siempre es el del token que llama: nunca se lee
// otro org.
export async function listServiceAnnotations(
  db: Db,
  orgId: string,
  services?: string[],
): Promise<StoredAnnotation[]> {
  const conditions = [eq(schema.serviceAnnotation.orgId, orgId)];
  if (services && services.length > 0) {
    conditions.push(inArray(schema.serviceAnnotation.service, services));
  }
  const rows = await db
    .select()
    .from(schema.serviceAnnotation)
    .where(and(...conditions))
    .orderBy(schema.serviceAnnotation.service);
  return rows.map(parseRow);
}
