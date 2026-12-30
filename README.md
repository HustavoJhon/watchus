<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/watchus-logo.svg" />
    <img src="public/brand/watchus-logo-light.svg" alt="WatchUs" width="300" />
  </picture>
</p>

<p align="center">
  Películas y series para ver en pareja o por tu cuenta: dos listas ordenadas, el estado de cada persona y el progreso de cada serie.
</p>

<p align="center">
  <img src="docs/screenshots/hogar.webp" alt="Lista Hogar: cola ordenada con la posición de cada título, su estado y el progreso de las series" width="860" />
</p>

WatchUs es una aplicación web para dos personas que comparten hogar. Cada título existe una sola vez en el catálogo y puede estar en dos listas: **Hogar**, lo que quieren ver juntos, y **Para mí**, lo que cada uno quiere ver por su cuenta. Los datos de películas y series vienen de [TMDB](https://www.themoviedb.org/); cuentas, listas, notas y progreso se guardan en Supabase, protegidos con políticas RLS. La interfaz está en español.

## Características

- **Dos listas independientes**, Hogar y Para mí, cada una con su propia cola numerada (`#1` es lo siguiente) que se reordena arrastrando (ratón, táctil o teclado) o desde un menú.
- **Estado por persona y por lista**: Pendiente, Viendo o Visto, con fecha de visto editable y «Deshacer».
- **Progreso de series** por episodio, temporada o serie completa, con siguiente episodio y porcentaje.
- **Inicio** con un título destacado, «Continuar viendo», «¿Qué vemos hoy?», tus colas, lo popular de la semana y actividad reciente.
- **Ficha de cualquier título** de TMDB (sinopsis, tráiler, reparto y similares) sin necesidad de añadirlo.
- **Perfil** con tus cifras, favoritos, estadísticas, nombre, contraseña y hogar.
- **Búsqueda** en el catálogo propio y en TMDB, y **recomendaciones** basadas en lo que ya tenéis.
- **Notas** de 0,5 a 5 por título y por episodio, favoritos y una reseña por persona.
- **Dónde ver**: una lista global de páginas, con sugerencias (con su logo). Lo que añade una persona lo ven todas; solo quien lo añadió, o su pareja, lo edita o quita. Los logos pertenecen a sus respectivos titulares.
- **Hogar de dos personas**, opcional, con invitación por código: hasta crearlo, la app funciona solo con Para mí; los cambios de Hogar llegan a la pareja en tiempo real.

<p align="center">
  <img src="docs/screenshots/inicio.webp" alt="Inicio: Continuar viendo con el siguiente episodio de cada serie y la sugerencia de ¿Qué vemos hoy?" width="860" />
</p>

## Hogar y Para mí

Las dos listas responden a preguntas distintas y no se influyen: terminar algo en Para mí no cambia Hogar, y lo que hace un miembro nunca cambia el estado del otro.

|                       | Hogar                                           | Para mí                                  |
| --------------------- | ----------------------------------------------- | ---------------------------------------- |
| Quién la ve           | Los dos miembros                                | Solo su dueño; la pareja no puede leerla |
| Orden                 | Una cola común que ambos reordenan              | Una cola propia                          |
| Estado                | Uno por miembro: las tarjetas dicen quién falta | El tuyo                                  |
| Cuándo sale un título | Cuando los dos lo han terminado                 | Cuando lo terminas                       |

Reglas comunes:

- Lo nuevo entra al final de la cola; «Viendo» sigue en la cola hasta marcarlo como visto.
- Lo terminado pasa a una sección plegable «Terminados» con la opción «Ver otra vez», que conserva notas, reseñas y la fecha anterior y empieza un visionado nuevo.
- Un título puede estar en las dos listas a la vez, con posiciones y progreso independientes.
- Quitar un título de Hogar no está permitido si la pareja ya empezó a verlo; en ese caso se marca como visto.

<p align="center">
  <img src="docs/screenshots/hogar-movil.webp" alt="Lista Hogar en el móvil, con navegación inferior" width="300" />
</p>

## Películas, series y episodios

- **Películas**: estado por lista y fecha de visto (por defecto, hoy). Marcar como visto no toca la nota ni la reseña.
- **Series**: en la ficha se marca un episodio, una temporada o la serie entera. Marcar el primer episodio pasa la serie de Pendiente a Viendo; desmarcar el último la devuelve a Pendiente. Al completarla, la app propone marcarla como vista.
- **Porcentaje**: cuenta solo episodios ya emitidos de temporadas regulares; los especiales (temporada 0) no cuentan. Una serie al día que sigue en emisión queda «al día», no terminada.
- **Siguiente episodio**: el posterior al más avanzado que hayas visto. Aparece en las tarjetas y en «Continuar viendo».
- **Progreso por lista**: ver una serie en Para mí no avanza la de Hogar. En Hogar se ve, de forma discreta, el progreso de la pareja.
- **Notas por episodio**: cada persona puntúa capítulos y ve la nota de su pareja.

Los episodios no se guardan en la base de datos: se piden a TMDB al abrir una temporada. De cada episodio visto solo se guardan su identificador de TMDB, la temporada y el número.

## Búsqueda y recomendaciones

<p align="center">
  <img src="docs/screenshots/busqueda-recomendaciones.webp" alt="Búsqueda con recomendaciones para Hogar y el motivo de cada sugerencia" width="860" />
</p>

**Búsqueda.** Una sola caja muestra primero «En vuestro catálogo» (en memoria, sin peticiones) y después «En TMDB». La búsqueda local ignora tildes, mayúsculas y puntuación, tolera erratas en palabras largas y busca también por título original. La de TMDB espera 350 ms tras la última tecla, cancela las peticiones superadas y pagina. Cada resultado indica tipo, año, valoración de TMDB y, si ya está en el catálogo, en qué lista; desde ahí se añade a Hogar o a Para mí.

**Recomendaciones.** Sin IA y sin servicios adicionales: se calculan en el navegador con datos de TMDB.

- Dos contextos: **Para ustedes** (a partir de Hogar y las notas de ambos) y **Para mí** (solo la lista propia), con películas y series por separado.
- Cada ronda toma cuatro títulos semilla, priorizando los mejor valorados o ya vistos; los puntuados con 2 o menos no se usan.
- Señales: recomendaciones de TMDB de cada semilla, su saga, otras películas del mismo director y un `discover` por los géneros y palabras clave compartidos.
- Se descarta lo que ya está en el catálogo, lo que no tiene póster o casi no tiene votos y lo ya mostrado.
- Con la lista vacía (una cuenta nueva) se muestra lo más popular de la semana en TMDB.
- Cada tarjeta explica el motivo («Porque tenéis «La llegada» e «Interstellar»»). «Otras sugerencias» y «Ver más» piden rondas nuevas.
- **«¿Qué vemos hoy?»**, en Inicio, propone un título cada vez y dice por qué: según lo visto en los últimos 7 días, algo pendiente, o algo de géneros distintos.

## Stack

| Capa              | Tecnología                                                             |
| ----------------- | ---------------------------------------------------------------------- |
| Aplicación        | React 19, TypeScript 6, Vite 8                                         |
| Rutas y datos     | TanStack Router (rutas por archivo, code splitting), TanStack Query 5  |
| Interfaz          | Tailwind CSS 4, shadcn/ui sobre Radix UI, lucide-react, dnd-kit, Geist |
| Backend           | Supabase: PostgreSQL 17, Auth (correo y contraseña), RLS, Realtime     |
| Catálogo externo  | TMDB API v3                                                            |
| Pruebas y calidad | Vitest, pruebas SQL de RLS con `psql`, ESLint, Prettier                |
| Despliegue        | Vercel (SPA con rewrite a `index.html`)                                |

## Arquitectura

```mermaid
flowchart LR
  subgraph Navegador
    App["SPA React<br/>TanStack Router + Query"]
  end
  subgraph Supabase
    API["Auth · PostgREST · Realtime"]
    DB[("PostgreSQL<br/>RLS y RPC")]
  end
  TMDB["TMDB API v3"]

  App -- "supabase-js con clave anon y sesión" --> API
  API --> DB
  API -. cambios de Hogar .-> App
  App -- "búsqueda, fichas, temporadas, recomendaciones" --> TMDB
```

- **Sin backend propio.** La SPA habla directamente con Supabase y con TMDB. No hay lógica que necesite secretos de servidor.
- **La base de datos es la autoridad.** RLS decide qué puede leer cada persona; las escrituras de listas, estados y episodios pasan por funciones RPC `security definer` que validan `auth.uid()`, el hogar y el estado. Triggers mantienen las colas sin huecos y la fecha de visto.
- **TMDB bajo demanda.** De cada título solo se guarda lo necesario para pintar las listas (TMDB id, tipo, título, título original, año, sinopsis, póster, fondo y géneros). Reparto, temporadas, episodios y recomendaciones se piden al abrirlos y se cachean en TanStack Query.
- **Derivación en el cliente.** Estadísticas, porcentaje de progreso, siguiente episodio y recomendaciones son funciones puras sobre consultas ya cacheadas, cubiertas por pruebas unitarias.

Las decisiones de diseño, con su motivo, están en [docs/architecture.md](docs/architecture.md); el esquema completo y las políticas, en [docs/data-model.md](docs/data-model.md); el modelo de listas y episodios, en [docs/lists-and-progress.md](docs/lists-and-progress.md).

## Estructura del repositorio

```text
src/
  routes/             Rutas de TanStack Router (una por archivo; routeTree.gen.ts es generado)
  components/         Componentes de la aplicación; ui/ contiene los de shadcn/ui
  lib/                Dominio y acceso a datos: listas, progreso, búsqueda, recomendaciones, estadísticas
    auth/             Sesión de Supabase Auth
    tmdb/             Cliente, tipos, mapeo y búsqueda de TMDB
  types/database.ts   Tipos generados del esquema de Supabase
supabase/
  migrations/         Esquema, políticas RLS, triggers y RPC, en orden de aplicación
  tests/rls/          Pruebas SQL de políticas y RPC
  config.toml         Configuración de Supabase local
public/brand/         Logo, símbolo e icono en SVG
docs/                 Arquitectura, modelo de datos, listas y progreso, producción y capturas
```

## Requisitos previos

- Node.js `^20.19` o `>=22.12` (lo exige Vite 8).
- pnpm: el repositorio incluye `pnpm-lock.yaml`.
- [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) y Docker, para la base de datos local.
- `psql`, solo para las pruebas de RLS.
- Una clave de API v3 de TMDB. Es opcional en local: sin ella, búsqueda, fichas y recomendaciones muestran un error claro y el resto de la aplicación funciona.

## Instalación local

```sh
git clone <url-del-repositorio> watchus
cd watchus
pnpm install
cp .env.example .env.local
supabase start        # Postgres, Auth, Realtime, Studio y Mailpit; aplica las migraciones
supabase status       # muestra la API URL y la clave anon para .env.local
pnpm dev              # http://localhost:5173
```

Después de rellenar `.env.local`, crea dos cuentas desde `/register`. La primera crea el hogar en la pantalla de bienvenida y comparte el código o el enlace de invitación (menú de usuario, «Pareja e invitación»); la segunda lo introduce en «Unirme a un hogar» o abre el enlace. En local la confirmación por correo está desactivada; los correos de recuperación de contraseña se ven en Mailpit.

## Variables de entorno

Solo hay tres y todas son de cliente: Vite las incluye en el bundle. `.env.example` se versiona vacío; `.env.local` está en `.gitignore`.

| Variable                 | Uso                                                                         |
| ------------------------ | --------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`      | URL del proyecto Supabase: `http://127.0.0.1:54321` en local o la de Cloud. |
| `VITE_SUPABASE_ANON_KEY` | Clave `anon` (publishable) del proyecto. Nunca la `service_role`.           |
| `VITE_TMDB_API_KEY`      | Clave de API v3 de TMDB, de solo lectura y pensada para clientes.           |

## Supabase

### Local

| Servicio                  | Dirección                |
| ------------------------- | ------------------------ |
| API                       | `http://127.0.0.1:54321` |
| PostgreSQL                | `127.0.0.1:54322`        |
| Studio                    | `http://localhost:54323` |
| Mailpit (correos de Auth) | `http://localhost:54324` |

```sh
supabase db reset     # recrea la base local aplicando todas las migraciones (borra los datos locales)
supabase gen types typescript --local --schema public > src/types/database.ts
```

Regenera los tipos después de cambiar el esquema.

### Cloud

```sh
supabase link --project-ref <ref-del-proyecto>
supabase migration list --linked    # comprueba qué falta antes de desplegar el frontend
supabase db push                    # aplica las migraciones pendientes, sin borrar datos remotos
```

En Auth hay que configurar la Site URL y las Redirect URLs con el dominio de producción; la recuperación de contraseña vuelve a `/reset-password`. El procedimiento completo, con las comprobaciones posteriores, está en [docs/production.md](docs/production.md).

## Migraciones y políticas RLS

Las migraciones son incrementales y no borran datos de usuario; se aplican en orden por nombre.

| Migración                             | Contenido                                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| `20260907154700_initial_schema`       | Tablas base (`profiles`, `households`, `titles`, `user_title_state`, `reviews`), RLS y grants |
| `20260907170000` / `180000`           | Hogar de dos personas, código de invitación rotable y límite de miembros                      |
| `20260907190000_catalog`              | `get_or_create_title` sin carreras y fecha de visto mantenida por trigger                     |
| `20260908120000_catalog_management`   | Borrado de títulos solo por RPC, sin tocar datos de la pareja                                 |
| `20260908130000` / `20260913100000`   | Cola ordenada del hogar y reordenamiento atómico                                              |
| `20260913110000` / `120000`           | Cola personal y su privacidad frente a la pareja                                              |
| `20261113100000_episode_ratings`      | Notas por episodio                                                                            |
| `20261202100000_title_original_title` | Título original para la búsqueda local                                                        |
| `20261203100000_watch_progress`       | Hogar y Para mí: participación por persona y lista, RPC de listas y estado                    |
| `20261203110000_episode_progress`     | Progreso de episodios por persona y lista, y vista agregada por temporada                     |
| `20261228100000_watch_sites`          | Páginas de «Dónde ver», compartidas por el hogar                                              |
| `20261230100000_global_watch_sites`   | «Dónde ver» pasa a ser global, con autoría                                                    |

Reglas principales:

- RLS activa en todas las tablas expuestas. Solo el rol `authenticated` tiene acceso a las tablas de negocio; `anon` no lee ni escribe nada de ellas.
- `watch_sites` es global: cualquier persona con sesión lee y añade; solo quien añadió la página, o su pareja, la edita o borra. Solo admite direcciones `http(s)`.
- En el resto, cada persona escribe solo sus filas y lee las de su hogar, con una excepción: todo lo de **Para mí** (participaciones, progreso, cola, y también notas por episodio y reseñas de títulos que el otro tiene solo en su lista privada) es invisible para la pareja.
- `watch_progress` y `episode_progress` solo admiten `select`: toda escritura pasa por RPC (`add_title_to_list`, `set_title_status`, `remove_title_from_list`, `set_episodes_watched`, `reorder_*_watchlist`).
- Las funciones `security definer` fijan `search_path = ''` y comprueban `auth.uid()`.
- Un hogar admite como máximo dos miembros (trigger con bloqueo para evitar carreras).
- Realtime publica `user_title_state`, `household_watchlist_order` y `personal_watchlist_order`, y Supabase solo entrega filas visibles por RLS. El cliente se suscribe a las dos primeras; las tablas de progreso no se publican.

Las pruebas de `supabase/tests/rls/` comprueban estas reglas con varios usuarios y hogares, incluidos los intentos que deben fallar.

## Comandos

| Comando          | Descripción                                                          |
| ---------------- | -------------------------------------------------------------------- |
| `pnpm dev`       | Servidor de desarrollo de Vite                                       |
| `pnpm build`     | Build de producción en `dist/`                                       |
| `pnpm preview`   | Sirve el build localmente                                            |
| `pnpm typecheck` | Comprobación de tipos (`tsc -b`)                                     |
| `pnpm lint`      | ESLint (`pnpm lint:fix` para corregir)                               |
| `pnpm format`    | Prettier sobre todo el repositorio (`pnpm format:check` solo valida) |
| `pnpm test`      | Pruebas unitarias con Vitest                                         |
| `pnpm test:db`   | Pruebas SQL de RLS contra la base local                              |

`pnpm test:db` usa por defecto `postgresql://postgres:postgres@127.0.0.1:54322/postgres`; se cambia con la variable `DB`. Los errores que `psql` imprime dentro de un `SAVEPOINT` forman parte de las pruebas: el resultado lo decide cada fila `tag|got|expected`.

## Integración con TMDB

- API v3 desde el navegador, con la clave como parámetro `api_key` e idioma `es-ES`.
- Endpoints: `/search/{movie,tv,multi}`, `/genre/{movie,tv}/list`, `/{movie,tv}/{id}` (con `credits,videos` para la ficha y `recommendations,keywords,credits` para recomendar), `/tv/{id}/season/{n}`, `/collection/{id}` y `/discover/{movie,tv}`. Las imágenes se sirven desde `image.tmdb.org`.
- Cada petición se cancela a los 8 segundos; los errores HTTP se traducen a mensajes en español (clave ausente o inválida, no encontrado, límite de peticiones, error del servidor).
- Los nombres de géneros se piden una vez por sesión; las búsquedas repetidas en el último minuto salen de caché.

Este producto usa la API de TMDB, pero TMDB no lo respalda ni lo certifica.

## Seguridad y privacidad

- El cliente solo recibe la URL de Supabase, la clave `anon` y la clave de TMDB. Ninguna es un secreto de servidor; la `service_role` no se usa en el frontend.
- La seguridad de los datos no depende del cliente: la aplican las políticas RLS y las RPC de la base de datos.
- La sesión la gestiona Supabase Auth; la aplicación no guarda tokens por su cuenta.
- Lo que está solo en Para mí no es visible para la pareja, ni por consulta ni por Realtime.
- No se envían datos de usuario a TMDB: solo textos de búsqueda e identificadores de títulos.
- Los errores de la interfaz no muestran trazas técnicas; el detalle queda en la consola.

## Estado actual y limitaciones

La aplicación está desplegada en Vercel con Supabase Cloud y todas las funciones descritas arriba están implementadas. Limitaciones conocidas:

- Pensado para hogares de exactamente dos personas. La tabla `titles` es común a todos los hogares (solo guarda metadatos públicos de TMDB).
- La nota por episodio de la pareja aparece al recargar la ficha, no en tiempo real.
- Sin modo sin conexión ni PWA: la aplicación necesita red para Supabase y TMDB.
- Sin pruebas end-to-end; la cobertura viene de las pruebas unitarias y de la suite SQL de RLS.
- Interfaz solo en español y solo con tema oscuro.
- La interfaz todavía no muestra la atribución a TMDB que piden sus condiciones de uso.
- Frontend y migraciones se despliegan por separado. Si el frontend va por delante, la aplicación degrada sin romperse, pero las funciones nuevas no funcionan hasta aplicar las migraciones.
