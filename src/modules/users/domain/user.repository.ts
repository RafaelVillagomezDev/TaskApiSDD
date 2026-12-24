import type { NewUser, User } from './user.entity.js';

// Puerto de salida de cuentas
export interface UserRepository {
  // Si el email ya existe lanza EMAIL_ALREADY_REGISTERED, también en una carrera entre dos registros (RF-03)
  create(user: NewUser): Promise<User>;
  findById(id: string): Promise<User | null>;
  // Recibe el email ya normalizado (recortado y en minúsculas)
  findByEmail(email: string): Promise<User | null>;
  updateName(id: string, name: string | null): Promise<User>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  // Marca el email como verificado en `at`, solo si aún no lo estaba: conserva la primera fecha (D-9 de la 006)
  markEmailVerified(id: string, at: Date): Promise<void>;
  // Borra la cuenta y, en cascada, todos sus datos (RF-29, D-9)
  // true si ha borrado la fila; false si ya no existía (RF-02 y D-4 de la 007)
  delete(id: string): Promise<boolean>;
}
