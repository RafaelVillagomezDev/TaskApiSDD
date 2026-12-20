import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';

import { createTestUser } from '../../../../../tests/integration/test-database.helper.js';
import { emailTokenSchedule, type EmailTokenPurpose } from '../../domain/email-token.value-object.js';
import { PrismaEmailTokenRepository } from '../prisma-email-token.repository.js';

const prisma = new PrismaClient();
const repository = new PrismaEmailTokenRepository(prisma);
const at = (time: string) => new Date(`2026-12-19T${time}Z`);
// Huella única de 64 caracteres hexadecimales: cada test usa sus cuentas y huellas, sin vaciar la tabla
const uniqueHash = () => randomUUID().replaceAll('-', '').repeat(2);
// Peticiones simultáneas (CE-02 de la 006)
const CONCURRENT_REQUESTS = 20;

// Emite un token a la hora indicada con la caducidad y el límite del dominio
const issue = (userId: string, tokenHash: string, time: string, purpose: EmailTokenPurpose = 'verify_email') =>
  repository.issue({ userId, purpose, tokenHash, now: at(time), ...emailTokenSchedule(at(time)) });

const consume = (tokenHash: string, time: string, purpose: EmailTokenPurpose = 'verify_email') =>
  repository.consume({ tokenHash, purpose, now: at(time) });

describe('PrismaEmailTokenRepository', () => {
  afterAll(() => prisma.$disconnect());

  it('guarda solo la huella, el propósito, el envío y la caducidad (RF-23, RF-26)', async () => {
    const userId = await createTestUser(prisma);
    const tokenHash = uniqueHash();
    expect(await issue(userId, tokenHash, '10:00:00')).toBe(true);
    const row = await prisma.emailToken.findUniqueOrThrow({ where: { tokenHash } });
    expect(row).toEqual({
      tokenHash,
      userId,
      purpose: 'verify_email',
      createdAt: at('10:00:00'),
      expiresAt: at('10:10:00'),
    });
  });

  it('otro envío del mismo propósito antes de 1 minuto no cambia nada; a los 60 s sustituye al anterior (RF-24, RF-25, D-1)', async () => {
    const userId = await createTestUser(prisma);
    const first = uniqueHash();
    const second = uniqueHash();
    const third = uniqueHash();
    await issue(userId, first, '10:00:00');

    expect(await issue(userId, second, '10:00:59')).toBe(false);
    expect(await prisma.emailToken.findMany({ where: { userId } })).toEqual([expect.objectContaining({ tokenHash: first })]);

    expect(await issue(userId, third, '10:01:00')).toBe(true);
    expect(await prisma.emailToken.findMany({ where: { userId } })).toEqual([expect.objectContaining({ tokenHash: third })]);
  });

  it('cada propósito tiene su propio token y su propio límite', async () => {
    const userId = await createTestUser(prisma);
    await issue(userId, uniqueHash(), '10:00:00', 'verify_email');
    expect(await issue(userId, uniqueHash(), '10:00:10', 'reset_password')).toBe(true);
    expect(await prisma.emailToken.count({ where: { userId } })).toBe(2);
  });

  it(`de ${CONCURRENT_REQUESTS} envíos simultáneos a la misma cuenta, solo uno se emite (RF-25, D-1)`, async () => {
    const userId = await createTestUser(prisma);
    await issue(userId, uniqueHash(), '09:00:00');
    const results = await Promise.all(
      Array.from({ length: CONCURRENT_REQUESTS }, () => issue(userId, uniqueHash(), '10:00:00')),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('consumir un token vigente devuelve su cuenta y lo borra; el segundo intento no vale (RF-23, D-2)', async () => {
    const userId = await createTestUser(prisma);
    const tokenHash = uniqueHash();
    await issue(userId, tokenHash, '10:00:00');
    expect(await consume(tokenHash, '10:09:59')).toBe(userId);
    expect(await consume(tokenHash, '10:09:59')).toBeNull();
    expect(await prisma.emailToken.count({ where: { tokenHash } })).toBe(0);
  });

  it('a los 10 minutos exactos el token ha caducado (RF-23)', async () => {
    const userId = await createTestUser(prisma);
    const tokenHash = uniqueHash();
    await issue(userId, tokenHash, '10:00:00');
    expect(await consume(tokenHash, '10:10:00')).toBeNull();
  });

  it('un token de otro propósito no se consume ni se borra (RF-05, RF-20, D-2)', async () => {
    const userId = await createTestUser(prisma);
    const tokenHash = uniqueHash();
    await issue(userId, tokenHash, '10:00:00', 'verify_email');
    expect(await consume(tokenHash, '10:01:00', 'reset_password')).toBeNull();
    expect(await consume(tokenHash, '10:01:00', 'verify_email')).toBe(userId);
  });

  it('un token sustituido ya no se puede consumir (RF-24)', async () => {
    const userId = await createTestUser(prisma);
    const old = uniqueHash();
    await issue(userId, old, '10:00:00');
    await issue(userId, uniqueHash(), '10:02:00');
    expect(await consume(old, '10:03:00')).toBeNull();
  });

  it(`de ${CONCURRENT_REQUESTS} consumos simultáneos del mismo token, solo uno gana (RF-23, CE-02)`, async () => {
    const userId = await createTestUser(prisma);
    const tokenHash = uniqueHash();
    await issue(userId, tokenHash, '10:00:00');
    const results = await Promise.all(
      Array.from({ length: CONCURRENT_REQUESTS }, () => consume(tokenHash, '10:01:00')),
    );
    expect(results.filter((result) => result === userId)).toHaveLength(1);
  });

  it('borrar la cuenta borra sus tokens', async () => {
    const userId = await createTestUser(prisma);
    const tokenHash = uniqueHash();
    await issue(userId, tokenHash, '10:00:00');
    await prisma.user.delete({ where: { id: userId } });
    expect(await prisma.emailToken.count({ where: { tokenHash } })).toBe(0);
  });

  it('la limpieza borra solo los tokens caducados (RF-27)', async () => {
    const userId = await createTestUser(prisma);
    const expired = uniqueHash();
    const current = uniqueHash();
    await issue(userId, expired, '10:00:00', 'verify_email');
    await issue(userId, current, '10:05:00', 'reset_password');
    await repository.deleteExpired(at('10:10:00'));
    const remaining = await prisma.emailToken.findMany({ where: { userId }, select: { tokenHash: true } });
    expect(remaining).toEqual([{ tokenHash: current }]);
  });
});
