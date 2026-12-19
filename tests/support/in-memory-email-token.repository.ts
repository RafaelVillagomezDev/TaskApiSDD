import type {
  ConsumeEmailToken,
  EmailTokenRepository,
  IssueEmailToken,
} from '../../src/modules/users/domain/email-token.repository.js';
import type { EmailTokenPurpose } from '../../src/modules/users/domain/email-token.value-object.js';

interface StoredEmailToken {
  userId: string;
  purpose: EmailTokenPurpose;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
}

// Implementación en memoria de EmailTokenRepository, con la misma semántica que la de Prisma: una fila por cuenta y
// propósito, sustitución salvo dentro del límite y consumo único (plan de la 006, D-1 y D-2). JavaScript no
// intercala dos llamadas en memoria, así que también es atómica
export class InMemoryEmailTokenRepository implements EmailTokenRepository {
  private readonly rows = new Map<string, StoredEmailToken>();

  async issue(input: IssueEmailToken): Promise<boolean> {
    const key = this.keyOf(input.userId, input.purpose);
    const current = this.rows.get(key);
    if (current !== undefined && current.createdAt.getTime() > input.throttleCutoff.getTime()) {
      return false;
    }
    this.rows.set(key, {
      userId: input.userId,
      purpose: input.purpose,
      tokenHash: input.tokenHash,
      createdAt: input.now,
      expiresAt: input.expiresAt,
    });
    return true;
  }

  async consume(input: ConsumeEmailToken): Promise<string | null> {
    for (const [key, row] of this.rows) {
      if (
        row.tokenHash === input.tokenHash &&
        row.purpose === input.purpose &&
        row.expiresAt.getTime() > input.now.getTime()
      ) {
        this.rows.delete(key);
        return row.userId;
      }
    }
    return null;
  }

  async deleteExpired(now: Date): Promise<void> {
    for (const [key, row] of this.rows) {
      if (row.expiresAt.getTime() <= now.getTime()) this.rows.delete(key);
    }
  }

  // Ayuda para los tests: huellas guardadas (nunca tokens en claro, RF-26)
  hashes(): string[] {
    return [...this.rows.values()].map((row) => row.tokenHash);
  }

  // Ayuda para los tests: la cuenta borrada se lleva sus tokens, como ON DELETE CASCADE
  deleteForUser(userId: string): void {
    for (const [key, row] of this.rows) {
      if (row.userId === userId) this.rows.delete(key);
    }
  }

  private keyOf(userId: string, purpose: EmailTokenPurpose): string {
    return `${userId}:${purpose}`;
  }
}
