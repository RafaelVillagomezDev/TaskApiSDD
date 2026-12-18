# Cómo funciona TaskApiSDD: obtener y crear una tarea

Esta guía explica cómo está montado el proyecto y sigue paso a paso dos peticiones reales:
`GET /tasks/:id` (obtener una tarea) y `POST /tasks` (crear una tarea).

---

## 1. El proyecto en una página

TaskApiSDD es una API REST en **Node.js + TypeScript + Express**. Guarda los datos en **PostgreSQL** a través de **Prisma**, valida las entradas con **Zod** y se ejecuta siempre en **Docker**.

El código se organiza en **módulos verticales** (`src/modules/tasks`, `streaks`, `alerts`, `users`, `pomodoros`). Cada módulo sigue una **arquitectura hexagonal** de tres capas:

| Capa | Qué contiene | Ejemplo en `tasks` |
| :--- | :--- | :--- |
| `domain/` | Entidades, reglas de negocio y **puertos** (interfaces) | `task.entity.ts`, `task.repository.ts` |
| `application/` | **Casos de uso**: una acción de negocio cada uno | `create-task.use-case.ts`, `get-task.use-case.ts` |
| `infrastructure/` | **Adaptadores**: rutas, controladores, schemas Zod, repositorio Prisma, mapper | `task.routes.ts`, `task.controller.ts`, `prisma-task.repository.ts` |

La regla de dependencias apunta hacia dentro: la infraestructura conoce la aplicación y el dominio, pero el dominio no sabe nada de Express ni de Prisma. El caso de uso depende de la **interfaz** `TaskRepository`, no de `PrismaTaskRepository`.

### Quién conecta las piezas

```mermaid
flowchart LR
    main["server.main.ts<br/>arranca el servidor"] --> container["dependency.container.ts<br/>crea todas las instancias"]
    main --> app["app.factory.ts<br/>monta Express"]
    container -->|routers| app
    container --> repo["PrismaTaskRepository"]
    repo --> uc["CreateTaskUseCase / GetTaskUseCase / ..."]
    uc --> ctrl["TaskController"]
    ctrl --> router["createTaskRouter()"]
```

- **`src/server.main.ts`**: crea el contenedor, monta la app, abre el puerto y arranca los planificadores (avisos, limpieza de sesiones, pomodoros).
- **`src/dependency.container.ts`**: es el único sitio donde se hace `new`. Inyecta dependencias a mano:

  ```ts
  const taskRepository = new PrismaTaskRepository(prisma);
  const taskController = new TaskController(
    new CreateTaskUseCase(taskRepository),
    new ListTasksUseCase(taskRepository),
    new UpdateTaskUseCase(taskRepository),
    new GetTaskUseCase(taskRepository),
    new DeleteTaskUseCase(taskRepository),
  );
  const taskRouter = createTaskRouter({ controller: taskController, session, requestContext });
  ```

  En los tests, `tests/support/test.container.ts` hace lo mismo con repositorios en memoria (`InMemoryTaskRepository`).
- **`src/app.factory.ts`**: crea Express **sin parsers ni middlewares globales** de negocio. Solo añade CORS, el control de métodos permitidos, los routers, el 404 de ruta y el manejador de errores, en ese orden.

---

## 2. Las rutas de `/tasks`

`src/modules/tasks/infrastructure/task.routes.ts`:

```ts
router.post('/tasks',       session, requestContext, jsonBodyMiddleware, controller.create);
router.get('/tasks',        session, requestContext, controller.list);
router.get('/tasks/:id',    session, requestContext, controller.get);
router.patch('/tasks/:id',  session, requestContext, jsonBodyMiddleware, controller.update);
router.delete('/tasks/:id', session, requestContext, controller.remove);
```

Cada ruta encadena sus middlewares de forma explícita, sin `router.use`. Así el orden en que se comprueban los errores es siempre el mismo y está a la vista.

| Paso | Middleware | Qué hace | Qué deja preparado |
| :--- | :--- | :--- | :--- |
| 1 | `session` | Lee la cookie `access_token` y, en POST/PATCH/DELETE, exige `X-CSRF-Token` | `SessionContext` (`userId`, `sessionId`) |
| 2 | `requestContext` | Valida `X-Client-Time` y `X-Timezone` y calcula el día actual del usuario | `RequestContext` (`userId`, `sessionId`, `today`, `timeZone`) |
| 3 | `jsonBodyMiddleware` | Solo en rutas con cuerpo: parsea el JSON (máximo 100 kB) | `req.body` |
| 4 | `controller.*` | Traduce HTTP a una llamada al caso de uso | La respuesta |

Si cualquier paso falla, llama a `next(error)` y la petición salta directamente a `errorHandlerMiddleware`.

### Cabeceras que necesita una petición

| Cabecera | Ejemplo | Para qué sirve |
| :--- | :--- | :--- |
| `Cookie: access_token=…` | la pone el navegador tras el login | Identifica la sesión y el usuario |
| `X-CSRF-Token` | el que devuelve `GET /me` | Solo en POST, PATCH y DELETE; protege contra CSRF |
| `X-Client-Time` | `2026-11-29T10:15:00+01:00` | Hora local del dispositivo; puede desviarse como mucho 5 minutos del reloj del servidor |
| `X-Timezone` | `Europe/Madrid` | Zona IANA; su desfase tiene que coincidir con el de `X-Client-Time` |
| `Content-Type: application/json` | | Solo en rutas con cuerpo |

El **día actual** (`context.today`) sale de la fecha local de `X-Client-Time`, no del reloj del servidor. Por eso un usuario en Madrid y otro en Lima pueden tener "hoy" distinto a la misma hora.

---

## 3. Flujo de `GET /tasks/:id` (obtener una tarea)

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant S as session middleware
    participant RC as requestContext middleware
    participant Ctl as TaskController.get
    participant UC as GetTaskUseCase
    participant R as PrismaTaskRepository
    participant DB as PostgreSQL
    participant EH as errorHandler

    C->>S: GET /tasks/3f2a... (cookie + X-Client-Time + X-Timezone)
    S->>S: AuthenticateSessionUseCase: cookie → sesión
    S->>RC: next() con SessionContext
    RC->>RC: valida hora y zona, calcula today
    RC->>Ctl: next() con RequestContext
    Ctl->>Ctl: parseOrThrow(taskIdParamsSchema, req.params)
    Ctl->>UC: execute(context, id)
    alt id sin formato UUID
        UC-->>EH: AppError TASK_NOT_FOUND (sin consultar la BD)
    else id con formato UUID
        UC->>R: findById(userId, id)
        R->>DB: SELECT ... WHERE id = ? AND user_id = ?
        DB-->>R: fila o nada
        R-->>UC: Task (vía toTaskDomain) o null
        alt null
            UC-->>EH: AppError TASK_NOT_FOUND
        else Task
            UC-->>Ctl: Task
            Ctl->>C: 200 + toTaskResponse(task)
        end
    end
    EH-->>C: sobre de error (404)
```

### Paso a paso

1. **Sesión** (`modules/users/infrastructure/session.middleware.ts`). Como es GET, no pide CSRF. `AuthenticateSessionUseCase` comprueba en orden:
   - Falta la cookie → `MISSING_TOKEN`.
   - No hay sesión con la huella de ese token → `INVALID_TOKEN`.
   - El token ha caducado → `TOKEN_EXPIRED`.

   Si todo va bien, guarda `{ userId, sessionId }` en `res.locals`.

2. **Contexto** (`shared/infrastructure/http/request-context.middleware.ts`). Valida `X-Client-Time` (formato y desviación de 5 minutos como mucho → si no, `INVALID_CLIENT_TIME`) y `X-Timezone` (zona válida y coherente con el desfase → si no, `INVALID_TIMEZONE`). Guarda la zona aceptada del usuario y deja el `RequestContext` con `today`.

3. **Controlador** (`task.controller.ts`):

   ```ts
   get: RequestHandler = async (req, res) => {
     const context = getRequestContext(res);
     const { id } = parseOrThrow(taskIdParamsSchema, req.params);
     const task = await this.getTask.execute(context, id);
     sendSuccess(res, 200, 'Operación realizada con éxito', toTaskResponse(task));
   };
   ```

   `taskIdParamsSchema` solo exige que `id` sea una cadena. Un id con formato raro no da error de validación: responde `TASK_NOT_FOUND`, igual que una tarea que no existe.

4. **Caso de uso** (`application/get-task.use-case.ts`):

   ```ts
   const task = Task.isValidId(id) ? await this.tasks.findById(context.userId, id) : null;
   if (!task) throw new AppError('TASK_NOT_FOUND');
   return task;
   ```

   Si el id no es un UUID, ni siquiera consulta la base de datos. Las tareas de días pasados también se pueden leer.

5. **Repositorio** (`infrastructure/prisma-task.repository.ts`):

   ```ts
   const row = await this.prisma.task.findFirst({ where: { id, userId } });
   return row ? toTaskDomain(row) : null;
   ```

   El filtro siempre incluye `userId`. Una tarea de otro usuario se comporta igual que una que no existe, así que la API no revela que existe.

6. **Mapper** (`infrastructure/task.mapper.ts`). `toTaskDomain` convierte la fila de Prisma en la entidad `Task` (la columna `DATE` llega como `Date` a medianoche UTC y se pasa a `LocalDate`). `toTaskResponse` convierte la entidad en el JSON público (`date` como `AAAA-MM-DD`, fechas de auditoría en ISO).

### Respuesta correcta (200)

```json
{
  "success": true,
  "status": 200,
  "message": "Operación realizada con éxito",
  "data": {
    "id": "3f2a6c1e-8b7d-4e2a-9c11-5a0d2f7b9e44",
    "title": "Preparar la demo",
    "description": null,
    "date": "2026-11-29",
    "completed": false,
    "createdAt": "2026-11-29T09:00:00.000Z",
    "updatedAt": "2026-11-29T09:00:00.000Z"
  }
}
```

---

## 4. Flujo de `POST /tasks` (crear una tarea)

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant S as session middleware
    participant RC as requestContext middleware
    participant J as jsonBodyMiddleware
    participant Ctl as TaskController.create
    participant UC as CreateTaskUseCase
    participant R as PrismaTaskRepository
    participant DB as PostgreSQL
    participant EH as errorHandler

    C->>S: POST /tasks (cookie + X-CSRF-Token + cabeceras de hora + JSON)
    S->>S: exige X-CSRF-Token y lo verifica contra la sesión
    S->>RC: next() con SessionContext
    RC->>J: next() con RequestContext (today)
    J->>J: express.json({ limit: '100kb' })
    J->>Ctl: next() con req.body
    Ctl->>Ctl: parseOrThrow(createTaskBodySchema, req.body)
    Ctl->>UC: execute(context, { title, description, date })
    alt date anterior a today
        UC-->>EH: AppError DAY_CLOSED (409)
    else hoy o futuro
        UC->>R: create({ userId, title, description, date })
        R->>DB: INSERT INTO tasks ...
        DB-->>R: fila nueva (id, completed=false, fechas)
        R-->>UC: Task
        UC-->>Ctl: Task
        Ctl->>C: 201 + toTaskResponse(task)
    end
    EH-->>C: sobre de error
```

### Paso a paso

1. **Sesión con CSRF**. Al ser POST, `session` exige `X-CSRF-Token`. Si falta, responde `INVALID_CSRF_TOKEN` antes de mirar la cookie. Después autentica la sesión y comprueba que el token CSRF corresponde a esa sesión.

2. **Contexto**. Igual que en el GET: valida la hora y la zona y calcula `today`.

3. **Cuerpo JSON** (`shared/infrastructure/http/json-body.middleware.ts`). Parsea el cuerpo. Un JSON mal formado o de más de 100 kB se convierte en `VALIDATION_ERROR` con un mensaje en español, en lugar del error genérico de Express.

4. **Validación con Zod** (`task.schema.ts` + `shared/infrastructure/http/task-text.schema.ts`):

   ```ts
   export const createTaskBodySchema = z.object({
     title: titleSchema,             // texto recortado, de 1 a 200 caracteres
     description: descriptionSchema, // hasta 1000 caracteres; vacía o ausente → null
     date: daySchema,                // "AAAA-MM-DD" válido → LocalDate
   });
   ```

   Zod no solo valida, también **transforma**: recorta espacios, convierte una descripción vacía en `null` y la fecha en un objeto `LocalDate`. Si algo falla, `parseOrThrow` lanza `VALIDATION_ERROR` con **todos** los campos erróneos en `details`.

5. **Caso de uso** (`application/create-task.use-case.ts`):

   ```ts
   if (input.date.isBefore(context.today)) {
     throw new AppError('DAY_CLOSED');
   }
   return this.tasks.create({ userId: context.userId, ...input });
   ```

   La única regla de negocio es esta: solo se crean tareas para **hoy o un día futuro**. El `userId` sale de la sesión, nunca del cuerpo, así que nadie puede crear tareas para otro usuario.

6. **Repositorio**. `prisma.task.create(...)` inserta la fila. La base de datos pone el `id` (UUID), `completed = false` y las fechas de creación y actualización. La fila vuelve a la entidad con `toTaskDomain`.

7. **Respuesta**. El controlador responde **201**:

   ```json
   {
     "success": true,
     "status": 201,
     "message": "Tarea creada con éxito",
     "data": {
       "id": "7c9e1b2a-4d3f-4a8e-b6c5-0e1f2a3b4c5d",
       "title": "Preparar la demo",
       "description": "Diapositivas y datos de ejemplo",
       "date": "2026-11-30",
       "completed": false,
       "createdAt": "2026-11-29T10:15:01.234Z",
       "updatedAt": "2026-11-29T10:15:01.234Z"
     }
   }
   ```

### Ejemplo con `curl`

```bash
curl -X POST http://localhost:3000/tasks \
  -b "access_token=<token>" \
  -H "X-CSRF-Token: <csrf>" \
  -H "X-Client-Time: 2026-11-29T10:15:00+01:00" \
  -H "X-Timezone: Europe/Madrid" \
  -H "Content-Type: application/json" \
  -d '{"title":"Preparar la demo","description":"Diapositivas y datos de ejemplo","date":"2026-11-30"}'
```

---

## 5. Cómo se responden los errores

Ningún controlador escribe un `try/catch`. Los casos de uso y los helpers lanzan `AppError('CODIGO')`, Express 5 propaga el error de la función `async` y `errorHandlerMiddleware` construye **siempre** el mismo sobre:

```json
{
  "success": false,
  "status": 400,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "La petición no es válida.",
    "details": [{ "field": "title", "message": "..." }]
  }
}
```

Cada código tiene su estado HTTP y su mensaje en `src/shared/domain/error-code.constant.ts`. Cualquier error que no sea un `AppError` se registra en consola y se responde como `INTERNAL_ERROR`, sin exponer detalles internos.

Errores que pueden salir de estas dos rutas, en el orden en que se comprueban:

| Código | HTTP | Cuándo | GET | POST |
| :--- | :--- | :--- | :---: | :---: |
| `INVALID_CSRF_TOKEN` | 403 | Falta `X-CSRF-Token` o no es el de la sesión | | ✓ |
| `MISSING_TOKEN` / `INVALID_TOKEN` / `TOKEN_EXPIRED` | 401 | Sin cookie, sesión desconocida o caducada | ✓ | ✓ |
| `INVALID_CLIENT_TIME` | 400 | `X-Client-Time` ausente, mal formada o desviada más de 5 minutos | ✓ | ✓ |
| `INVALID_TIMEZONE` | 400 | `X-Timezone` inválida o incoherente con la hora | ✓ | ✓ |
| `VALIDATION_ERROR` | 400 | JSON inválido o cuerpo que no cumple el schema | | ✓ |
| `TASK_NOT_FOUND` | 404 | Id sin formato UUID, inexistente o de otro usuario | ✓ | |
| `DAY_CLOSED` | 409 | La fecha de la tarea es anterior a hoy | | ✓ |

Si una petición tiene varios fallos, gana el de menor `precedence` en `error-code.constant.ts`, que es el orden de esta tabla.

---

## 6. Dónde están los tests de este flujo

| Qué se prueba | Fichero |
| :--- | :--- |
| Regla `DAY_CLOSED` al crear | `src/modules/tasks/application/tests/create-task.use-case.test.ts` |
| Búsqueda por id y `TASK_NOT_FOUND` | `src/modules/tasks/application/tests/get-task.use-case.test.ts` |
| Rutas HTTP completas, cabeceras y sobres | `src/modules/tasks/infrastructure/tests/task.routes.test.ts` |
| Repositorio contra PostgreSQL real | `src/modules/tasks/infrastructure/tests/prisma-task.repository.int.test.ts` |

Se ejecutan dentro del contenedor:

```bash
docker compose -f docker-compose.dev.yml exec api pnpm test
```

---

## 7. Resumen

```text
Petición HTTP
  └─ task.routes.ts            elige la cadena de middlewares
      ├─ session               ¿quién eres? (cookie + CSRF en escrituras)
      ├─ requestContext        ¿qué día es para ti? (X-Client-Time + X-Timezone)
      ├─ jsonBodyMiddleware    (solo POST/PATCH) parsea el cuerpo
      └─ TaskController        valida con Zod y llama al caso de uso
          └─ *UseCase          aplica la regla de negocio
              └─ TaskRepository (puerto)
                  └─ PrismaTaskRepository → PostgreSQL
          └─ toTaskResponse + sendSuccess → JSON { success, status, message, data }
Cualquier AppError → errorHandlerMiddleware → JSON { success: false, status, error }
```
