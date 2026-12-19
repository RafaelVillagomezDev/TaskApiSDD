import {
  changePasswordBodySchema,
  createAuthBodySchemas,
  deleteAccountBodySchema,
  resetPasswordBodySchema,
  updateProfileBodySchema,
  verifyEmailBodySchema,
} from '../user.schema.js';

// En modo opcional, el registro y el login aceptan los mismos cuerpos que en la 002 (RF-15 de la 005)
const { registerBodySchema, loginBodySchema } = createAuthBodySchemas({ turnstileRequired: false });
const required = createAuthBodySchemas({ turnstileRequired: true });

const LOCAL_PART = 'a'.repeat(64);
// 254 caracteres en total, con etiquetas de dominio de 63 como máximo
const EMAIL_254 = `${LOCAL_PART}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`;
const EMAIL_255 = `${LOCAL_PART}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.com`;
const valid = { email: 'ana@example.com', password: 'correct horse battery', name: 'Ana' };

describe('registerBodySchema', () => {
  it('recorta y pasa a minúsculas el email (RF-03)', () => {
    expect(registerBodySchema.parse({ ...valid, email: '  Ana@Example.COM ' }).email).toBe('ana@example.com');
  });

  it('acepta un email de 254 caracteres y rechaza uno de 255 (RF-02)', () => {
    expect(EMAIL_254).toHaveLength(254);
    expect(registerBodySchema.safeParse({ ...valid, email: EMAIL_254 }).success).toBe(true);
    expect(registerBodySchema.safeParse({ ...valid, email: EMAIL_255 }).success).toBe(false);
  });

  it.each(['no-es-un-email', 'ana@', '@example.com', '', undefined])('rechaza el email %p (RF-02)', (email) => {
    expect(registerBodySchema.safeParse({ ...valid, email }).success).toBe(false);
  });

  it('acepta contraseñas de 12 y 128 caracteres y rechaza las de 11 y 129 (RF-04)', () => {
    const withPassword = (password: string) => registerBodySchema.safeParse({ ...valid, password }).success;
    expect(withPassword('a'.repeat(12))).toBe(true);
    expect(withPassword('a'.repeat(128))).toBe(true);
    expect(withPassword('a'.repeat(11))).toBe(false);
    expect(withPassword('a'.repeat(129))).toBe(false);
  });

  it('no recorta la contraseña ni exige composición: espacios y no ASCII tal cual (RF-04)', () => {
    const password = ' contraseña con ñ 🙂 ';
    expect(registerBodySchema.parse({ ...valid, password }).password).toBe(password);
    expect(registerBodySchema.parse({ ...valid, password: 'todoenminuscula' }).password).toBe('todoenminuscula');
  });

  it('rechaza una contraseña ausente o que no es texto', () => {
    expect(registerBodySchema.safeParse({ ...valid, password: undefined }).success).toBe(false);
    expect(registerBodySchema.safeParse({ ...valid, password: 123456789012 }).success).toBe(false);
  });

  it.each([
    ['  Ana García  ', 'Ana García'],
    ['   ', null],
    [null, null],
    [undefined, null],
  ])('nombre %p → %p (RF-05)', (name, expected) => {
    expect(registerBodySchema.parse({ ...valid, name }).name).toBe(expected);
  });

  it('acepta un nombre de 100 caracteres y rechaza uno de 101 (RF-05)', () => {
    expect(registerBodySchema.safeParse({ ...valid, name: 'n'.repeat(100) }).success).toBe(true);
    expect(registerBodySchema.safeParse({ ...valid, name: 'n'.repeat(101) }).success).toBe(false);
  });
});

describe('loginBodySchema', () => {
  const credentials = { email: 'ana@example.com', password: 'correct horse battery' };

  it('recorta y pasa a minúsculas el email, como en el registro (RF-02, RF-03)', () => {
    expect(loginBodySchema.parse({ ...credentials, email: '  Ana@Example.COM ' })).toEqual(credentials);
  });

  it.each(['no-es-un-email', EMAIL_255, undefined])('rechaza el email %p (RF-02)', (email) => {
    expect(loginBodySchema.safeParse({ ...credentials, email }).success).toBe(false);
  });

  it('aplica los límites de la contraseña sin recortarla (RF-04)', () => {
    const withPassword = (password: unknown) => loginBodySchema.safeParse({ ...credentials, password });
    expect(withPassword(' contraseña con ñ 🙂 ').data?.password).toBe(' contraseña con ñ 🙂 ');
    expect(withPassword('a'.repeat(11)).success).toBe(false);
    expect(withPassword('a'.repeat(129)).success).toBe(false);
    expect(withPassword(undefined).success).toBe(false);
  });

  it('ignora el nombre y cualquier otro campo desconocido', () => {
    expect(loginBodySchema.parse({ ...credentials, name: 'Ana' })).toEqual(credentials);
  });
});

describe('turnstileToken en el registro y el login (RF-01, RF-02, RF-15 y RF-17 de la 005)', () => {
  const bodies = {
    register: { email: 'ana@example.com', password: 'correct horse battery', name: 'Ana' },
    login: { email: 'ana@example.com', password: 'correct horse battery' },
  };
  const schemasOf = (turnstileRequired: boolean) => {
    const schemas = createAuthBodySchemas({ turnstileRequired });
    return { register: schemas.registerBodySchema, login: schemas.loginBodySchema };
  };

  describe.each(['register', 'login'] as const)('%s', (route) => {
    const body = bodies[route];

    it.each([true, false])('con turnstileRequired=%p acepta tokens de 1 y de 2048 caracteres tal cual', (turnstileRequired) => {
      const schema = schemasOf(turnstileRequired)[route];
      expect(schema.parse({ ...body, turnstileToken: 'x' }).turnstileToken).toBe('x');
      expect(schema.parse({ ...body, turnstileToken: ' t'.repeat(1024) }).turnstileToken).toBe(' t'.repeat(1024));
    });

    it.each([
      ['vacío', ''],
      ['de 2049 caracteres', 'x'.repeat(2049)],
      ['numérico', 12345],
      ['null', null],
      ['un objeto', { token: 'x' }],
    ])('rechaza un token %s en los dos modos, nombrando el campo (RF-02)', (_case, turnstileToken) => {
      for (const turnstileRequired of [true, false]) {
        const result = schemasOf(turnstileRequired)[route].safeParse({ ...body, turnstileToken });
        expect(result.success).toBe(false);
        expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['turnstileToken']);
      }
    });

    it('sin token: error en modo obligatorio (RF-17) y aceptado en modo opcional (RF-15)', () => {
      expect(schemasOf(true)[route].safeParse(body).success).toBe(false);
      expect(schemasOf(false)[route].safeParse(body).success).toBe(true);
    });

    it('sigue ignorando los campos desconocidos, como en la 002', () => {
      const parsed = schemasOf(true)[route].parse({ ...body, turnstileToken: 'x', rol: 'admin' });
      expect(parsed).not.toHaveProperty('rol');
    });
  });

  it('el modo obligatorio sigue aplicando el resto de reglas del cuerpo', () => {
    expect(required.loginBodySchema.safeParse({ email: 'no-es-email', password: 'x', turnstileToken: 't' }).success).toBe(
      false,
    );
  });
});

describe('updateProfileBodySchema', () => {
  it.each([
    ['  Ana  ', 'Ana'],
    ['   ', null],
    ['', null],
    [null, null],
  ])('nombre %p → %p (RF-05)', (name, expected) => {
    expect(updateProfileBodySchema.parse({ name })).toEqual({ name: expected });
  });

  it('acepta un nombre de 100 caracteres y rechaza uno de 101 (RF-05)', () => {
    expect(updateProfileBodySchema.safeParse({ name: 'n'.repeat(100) }).success).toBe(true);
    expect(updateProfileBodySchema.safeParse({ name: 'n'.repeat(101) }).success).toBe(false);
  });

  it('name es obligatorio: un cuerpo vacío o sin él se rechaza', () => {
    expect(updateProfileBodySchema.safeParse({}).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ name: 42 }).success).toBe(false);
  });

  it.each([
    ['el email', { name: 'Ana', email: 'otro@example.com' }],
    ['solo el email', { email: 'otro@example.com' }],
    ['la contraseña', { name: 'Ana', password: 'correct horse battery' }],
    ['un campo desconocido', { name: 'Ana', role: 'admin' }],
  ])('con %s se rechaza: solo se puede cambiar el nombre (RF-26)', (_case, body) => {
    expect(updateProfileBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('changePasswordBodySchema', () => {
  const body = { currentPassword: 'correct horse battery', newPassword: 'otra frase bastante larga' };

  it('acepta la contraseña actual y una nueva válida, sin recortarlas (RF-04)', () => {
    const spaced = { currentPassword: ' actual con espacios ', newPassword: ' nueva con ñ y 🙂 ' };
    expect(changePasswordBodySchema.parse(spaced)).toEqual(spaced);
  });

  it('la nueva tiene de 12 a 128 caracteres (RF-04)', () => {
    const withNew = (newPassword: string) => changePasswordBodySchema.safeParse({ ...body, newPassword }).success;
    expect(withNew('a'.repeat(12))).toBe(true);
    expect(withNew('a'.repeat(128))).toBe(true);
    expect(withNew('a'.repeat(11))).toBe(false);
    expect(withNew('a'.repeat(129))).toBe(false);
  });

  it('la nueva puede coincidir con la actual (RF-27)', () => {
    expect(changePasswordBodySchema.safeParse({ ...body, newPassword: body.currentPassword }).success).toBe(true);
  });

  it.each([
    ['sin currentPassword', { newPassword: body.newPassword }],
    ['sin newPassword', { currentPassword: body.currentPassword }],
    ['con currentPassword vacía', { ...body, currentPassword: '' }],
    ['con currentPassword de más de 128 caracteres', { ...body, currentPassword: 'a'.repeat(129) }],
    ['con un número', { ...body, currentPassword: 123456789012 }],
  ])('%s → se rechaza', (_case, input) => {
    expect(changePasswordBodySchema.safeParse(input).success).toBe(false);
  });
});

describe('deleteAccountBodySchema', () => {
  it('acepta la contraseña tal cual, sin recortarla (RF-28)', () => {
    expect(deleteAccountBodySchema.parse({ password: ' con espacios y ñ ' })).toEqual({ password: ' con espacios y ñ ' });
  });

  it.each([
    ['sin password', {}],
    ['con password vacía', { password: '' }],
    ['con password de más de 128 caracteres', { password: 'a'.repeat(129) }],
    ['con un número', { password: 123456789012 }],
  ])('%s → se rechaza', (_case, input) => {
    expect(deleteAccountBodySchema.safeParse(input).success).toBe(false);
  });
});

describe('emailRequestBodySchema (RF-10, RF-14 de la 006)', () => {
  it('normaliza el email y, en modo obligatorio, exige el token de Turnstile', () => {
    expect(required.emailRequestBodySchema.parse({ email: ' Ana@Example.COM ', turnstileToken: 't' })).toEqual({
      email: 'ana@example.com',
      turnstileToken: 't',
    });
    expect(required.emailRequestBodySchema.safeParse({ email: 'ana@example.com' }).success).toBe(false);
  });

  it('en modo opcional acepta el email sin token', () => {
    const optional = createAuthBodySchemas({ turnstileRequired: false });
    expect(optional.emailRequestBodySchema.parse({ email: 'ana@example.com' })).toEqual({ email: 'ana@example.com' });
  });

  it('un email mal formado se rechaza', () => {
    expect(required.emailRequestBodySchema.safeParse({ email: 'no-es-un-email', turnstileToken: 't' }).success).toBe(false);
  });
});

describe('verifyEmailBodySchema y resetPasswordBodySchema (RF-16, RF-28 de la 006)', () => {
  it('aceptan un token de 1 a 256 caracteres tal cual', () => {
    expect(verifyEmailBodySchema.parse({ token: 'a'.repeat(256) })).toEqual({ token: 'a'.repeat(256) });
    expect(resetPasswordBodySchema.parse({ token: 'x', newPassword: 'correct horse battery' })).toEqual({
      token: 'x',
      newPassword: 'correct horse battery',
    });
  });

  it.each([
    ['sin token', {}],
    ['con token vacío', { token: '' }],
    ['con token de 257 caracteres', { token: 'a'.repeat(257) }],
    ['con un número', { token: 123 }],
  ])('verificación %s → se rechaza', (_case, input) => {
    expect(verifyEmailBodySchema.safeParse(input).success).toBe(false);
  });

  it.each([
    ['sin newPassword', { token: 'x' }],
    ['con newPassword de 11 caracteres', { token: 'x', newPassword: 'a'.repeat(11) }],
    ['con newPassword de 129 caracteres', { token: 'x', newPassword: 'a'.repeat(129) }],
  ])('restablecimiento %s → se rechaza', (_case, input) => {
    expect(resetPasswordBodySchema.safeParse(input).success).toBe(false);
  });
});
