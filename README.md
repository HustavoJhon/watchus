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
- **Inicio** con «Continuar viendo», «¿Qué vemos hoy?», la cola de Hogar, estadísticas y actividad reciente.
- **Búsqueda** en el catálogo propio y en TMDB, y **recomendaciones** basadas en lo que ya tenéis.
- **Notas** de 0,5 a 5 por título y por episodio, favoritos y una reseña por persona.
- **Hogar de dos personas** con invitación por código; los cambios de Hogar llegan a la pareja en tiempo real.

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
- Cada tarjeta explica el motivo («Porque tenéis «La llegada» e «Interstellar»»). «Otras sugerencias» y «Ver más» piden rondas nuevas.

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

## Documentación

- [Arquitectura](./docs/architecture.md)
- [Modelo de datos](./docs/data-model.md)
- [Listas y progreso](./docs/lists-and-progress.md) — Hogar / Para mí, episodios y recomendaciones.
- [Producción](./docs/production.md) — checklist Vercel + Supabase Cloud, variables y decisiones diferidas.

## Requisitos

- Node.js ≥ 20 y `pnpm`.
- Supabase CLI para la base de datos local (`~/.local/bin/supabase`, o el binario de tu PATH).
- Una clave de API v3 de TMDB (opcional en local; sin ella la búsqueda y el detalle muestran un error claro).

## Instalación

```sh
pnpm install
cp .env.example .env.local   # rellena los valores (ver "Variables de entorno")
```

## Variables de entorno

Solo existen tres, todas de cliente. `.env.example` se versiona con valores vacíos; `.env.local` está en `.gitignore` y **nunca** se sube a Git.

| Variable                 | Uso                                                                    |
| ------------------------ | ---------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`      | URL del proyecto Supabase (Cloud o `http://127.0.0.1:54321` en local). |
| `VITE_SUPABASE_ANON_KEY` | Key `anon` del proyecto. **Nunca** la `service_role`.                  |
| `VITE_TMDB_API_KEY`      | API key v3 de TMDB (read-only, pensada para clientes).                 |

## Desarrollo local

```sh
pnpm dev   # arranca Vite en http://localhost:5173
```

### Supabase local

```sh
~/.local/bin/supabase start    # Postgres, Studio (54323), Mailpit (54324)
pnpm dev                       # la app apunta a http://127.0.0.1:54321
```

Para restablecer la base a cero (aplica migraciones en orden y limpia datos):

```sh
~/.local/bin/supabase db reset
```

Studio: http://localhost:54323 · Mailpit (emails): http://localhost:54324

Regenerar tipos locales de la BD (`src/types/database.ts`):

```sh
~/.local/bin/supabase gen types typescript --local --schema public > src/types/database.ts
```

## Comandos principales

```sh
pnpm dev          # servidor de desarrollo
pnpm build        # build de producción (output: dist/)
pnpm preview      # previsualiza el build
pnpm typecheck    # tsc -b
pnpm lint         # eslint
pnpm format       # prettier --write .
pnpm format:check # prettier --check .
pnpm test         # vitest run (unitarios)
```

### Suite SQL RLS

Los tests de RLS corren con `psql` contra la base local. El runner ejecuta cada archivo y compara las filas `tag|got|expected`; los errores dentro de un `SAVEPOINT` son parte del diseño, no un fallo:

```sh
DB=postgresql://postgres:postgres@127.0.0.1:54322/postgres ./supabase/tests/run-rls-tests.sh
```

Más detalles de los comandos exactos en `docs/production.md` y en los comentarios de `supabase/tests/rls/`.

## Producción

Ver [docs/production.md](./docs/production.md): pasos para Supabase Cloud, migraciones (`db push`), Auth (site/redirect URLs), variables en Vercel y la rewrite SPA (`vercel.json`). Producción desplegada en `https://watchus-orcin.vercel.app`.

> **Importante:** el frontend y la base de datos se despliegan por separado. Si el deploy va por delante de las migraciones, el cliente sigue funcionando con datos degradados (catálogo sin ámbitos, cola personal vacía, sin notas por episodio), pero las funciones nuevas —cola «solo para mí» y calificaciones por episodio— no estarán operativas hasta ejecutar `supabase db push` contra el proyecto Cloud.
