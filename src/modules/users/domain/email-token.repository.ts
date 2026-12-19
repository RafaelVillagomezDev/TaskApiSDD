import type { EmailTokenPurpose } from './email-token.value-object.js';

export interface IssueEmailToken {
  userId: string;
  purpose: EmailTokenPurpose;
  // Huella SHA-256 del token; nunca el token en claro (RF-26)
  tokenHash: string;
  now: Date;
  expiresAt: Date;
  throttleCutoff: Date;
}

export interface ConsumeEmailToken {
  tokenHash: string;
  purpose: EmailTokenPurpose;
  now: Date;
}

// Puerto de salida de los tokens de email: una fila por cuenta y propósito (plan de la 006, D-1 y D-2)
export interface EmailTokenRepository {
  // Guarda el token sustituyendo al anterior del mismo propósito (RF-24), salvo que ese se enviara después de
  // `throttleCutoff` (RF-25): entonces no cambia nada y devuelve false. Atómico también con peticiones simultáneas
  issue(input: IssueEmailToken): Promise<boolean>;
  // Borra el token si existe, es de ese propósito y no ha caducado, y devuelve su cuenta; si no, null. Solo una
  // petición puede consumir cada token (RF-23)
  consume(input: ConsumeEmailToken): Promise<string | null>;
  // Limpieza: tokens caducados (RF-27)
  deleteExpired(now: Date): Promise<void>;
}
