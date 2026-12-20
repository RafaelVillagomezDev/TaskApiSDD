import type { PrismaClient } from '@prisma/client';

import type {
  ConsumeEmailToken,
  EmailTokenRepository,
  IssueEmailToken,
} from '../domain/email-token.repository.js';

// Una sola fila afectada: el token se ha emitido en esta petición
const ISSUED_ROWS = 1;

// Plantillas etiquetadas: los valores viajan como parámetros enlazados (AGENTS.md §8)
export class PrismaEmailTokenRepository implements EmailTokenRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // Una sola sentencia atómica (plan de la 006, D-1): inserta el token o sustituye al de la misma cuenta y propósito,
  // salvo que ese se enviara después de `throttleCutoff`; entonces no toca la fila y afecta a 0 filas, también con
  // peticiones simultáneas (RF-24, RF-25)
  async issue(input: IssueEmailToken): Promise<boolean> {
    const affectedRows = await this.prisma.$executeRaw`
      INSERT INTO "email_tokens" ("token_hash", "user_id", "purpose", "created_at", "expires_at")
      VALUES (${input.tokenHash}, ${input.userId}::uuid, ${input.purpose}::"email_token_purpose", ${input.now}, ${input.expiresAt})
      ON CONFLICT ("user_id", "purpose") DO UPDATE SET
        "token_hash" = EXCLUDED."token_hash",
        "created_at" = EXCLUDED."created_at",
        "expires_at" = EXCLUDED."expires_at"
      WHERE "email_tokens"."created_at" <= ${input.throttleCutoff}`;
    return affectedRows === ISSUED_ROWS;
  }

  // Borra y devuelve en la misma sentencia: dos peticiones con el mismo token no pueden ganar las dos (RF-23, D-2)
  async consume(input: ConsumeEmailToken): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<{ user_id: string }[]>`
      DELETE FROM "email_tokens"
      WHERE "token_hash" = ${input.tokenHash}
        AND "purpose" = ${input.purpose}::"email_token_purpose"
        AND "expires_at" > ${input.now}
      RETURNING "user_id"`;
    return rows[0]?.user_id ?? null;
  }

  async deleteExpired(now: Date): Promise<void> {
    await this.prisma.emailToken.deleteMany({ where: { expiresAt: { lte: now } } });
  }
}
