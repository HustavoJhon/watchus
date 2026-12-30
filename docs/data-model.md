# Modelo de datos

Diseño acordado para la Fase 1. Este documento es la fuente de verdad antes de escribir migraciones en la Fase 2.

## 1. Entidades y relaciones

```
auth.users (Supabase)
   │ 1┼1
   ▼
households ──1┼N── profiles ──1┼N── user_title_state ──N┼1── titles
                    │                                   │
                    │                                   ├── reviews
                    │                                   │
                    │                                   └── episode_ratings
                    │
                    └── N┼1 (mismo user_title_state y reviews por título)
```

| Tabla              | Propósito                                                                          |
| ------------------ | ---------------------------------------------------------------------------------- |
| `households`       | El grupo de dos (la pareja). Define "quiénes comparten la colección".              |
| `profiles`         | Perfil público de cada usuario, ligado a `auth.users`.                             |
| `titles`           | Catálogo compartido: un título existe una sola vez por `tmdb_id` + `media_type`.   |
| `user_title_state` | Relación usuario-título: estado, favorito y calificación del usuario.              |
| `reviews`          | Reseña personal por usuario-título (una por par).                                  |
| `episode_ratings`  | Calificación personal por episodio de una serie (una por usuario-título-episodio). |

**Interstellar (tmdb_id 157336) se modela así:**

| Tabla              | Filas                                                              |
| ------------------ | ------------------------------------------------------------------ |
| `titles`           | 1 fila: `tmdb_id=157336`, `media_type='movie'`                     |
| `user_title_state` | 2 filas: (Jhon, watched, rating 5.0) y (Ella, watched, rating 4.0) |
| `reviews`          | 0..2 filas: una por usuario que escribió                           |

## 2. Tablas eliminadas respecto al borrador inicial

- **`ratings`** → absorbida como columna `rating` en `user_title_state`. La calificación es una relación usuario-título sin lógica propia; una fila por par en la misma tabla que el estado evita joins y políticas duplicadas.
- **`favorites`** → absorbida como flag `is_favorite` en `user_title_state` (ver decisión 3).
- **`genres` / `title_genres`** → denormalizada: `titles.genres` es `text[]` (ver decisión 7).

Resultado: 5 tablas de negocio en vez de las 6-8 del borrador, sin perder información. (La Fase 11 añadió `episode_ratings` para las notas por capítulo.)

> **Nota (Fase 3):** la invitación al hogar se simplificó con un `join_code` rotable en `households`. El diseño inicial con tabla `invitations` (tokens de un uso) se descartó en la migración `20260907180000_simplify_household_invitations.sql` y la tabla se eliminó: con un hogar privado de máximo 2 integrantes y rotación del código a demanda, el token de un uso era sobredimensionado.

## 3. Favoritos: dónde viven

Decisión: **`is_favorite boolean not null default false` dentro de `user_title_state`**, no una tabla `favorites`.

Razones:

- Un favorito es, por naturaleza, una relación usuario-título con cero atributos propios.
- Puede existir sin estado (`watch_status null`, `is_favorite true`) si el usuario solo quiere destacarlo.
- Nos ahorramos una tabla, sus claves foráneas y dos políticas de escritura; la lista de favoritos se obtiene con un índice parcial.

## 4. Estados de visualización

`titles` no sabe nada del estado: **el estado vive por usuario** en `user_title_state.watch_status`.

Enum `watch_status`:

| Valor       | Significado                |
| ----------- | -------------------------- |
| `watchlist` | Pendiente de ver           |
| `watching`  | Empezado, aún no terminado |
| `watched`   | Visto                      |

`NULL` = el usuario todavía no lo ha añadido a la colección. Una fila existe en `user_title_state` únicamente cuando el usuario interactúa (añade a pendiente, marca visto, califica, favoritear, etc.).

**Cómo se derivan los conceptos del producto:**

| Concepto                 | Derivación                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------- |
| "Pendiente del hogar"    | mi fila o la de mi pareja con `watch_status = 'watchlist'` y `watch_scope = 'shared'` |
| "Pendiente solo para mí" | mi fila con `watch_status = 'watchlist'` y `watch_scope = 'personal'`                 |
| "Pendiente para mí"      | `watch_status = 'watchlist'` en mi fila, cualquiera de los dos ámbitos                |
| "Visto por Jhon"         | fila de Jhon con `watch_status = 'watched'`                                           |
| "Visto por ambos"        | las filas de ambos usuarios (mismo hogar) tienen `watch_status = 'watched'`           |
| "Visto por uno solo"     | exactamente una de las filas del hogar es `'watched'`                                 |

### Ámbitos de pendiente (D-24)

`watch_scope` (`shared` por defecto, `personal`) decide **en qué cola** vive un título pendiente. Vive en `user_title_state` porque el ámbito pertenece a la relación usuario-título, no al título: los dos miembros pueden tener el mismo título pendiente en colas distintas.

| Ámbito     | Cola                        | Orden en       | Quién la ve   |
| ---------- | --------------------------- | -------------- | ------------- |
| `shared`   | `household_watchlist_order` | la tabla       | el hogar      |
| `personal` | `personal_watchlist_order`  | la del usuario | solo su dueño |

Son colas **independientes**: un título puede tener posición en las dos a la vez (la pareja lo marcó `shared` y yo `personal`). Por eso cada fila de orden tiene su propia numeración 1..N y mover un título de una cola a otra lo añade al final de la destino y compacta la de origen.

#### La privacidad del ámbito personal (`20260913120000`)

`user_title_state` es legible por el hogar entero: el catálogo necesita los estados del otro miembro para derivar «visto por ambos» y las notas. Pero al vivir ahí `watch_scope`, esa lectura previa pasó a revelar la pertenencia a la cola privada:

```sql
-- antes: la pareja veía todo
using (user_id = auth.uid() or user_id in (select private.my_watch_partners()))
```

Consecuencia medida con dos cuentas reales del mismo hogar: `GET /rest/v1/user_title_state?user_id=eq.<pareja>` devolvía los tres títulos de su lista «solo para mí», y Realtime (que aplica la misma comprobación) avisaba en cuanto la pareja añadía algo. La política actual solo deja fuera lo que es información de la cola privada:

```sql
using (
  user_id = (select auth.uid())
  or (user_id in (select private.my_watch_partners())
      and (watch_status is distinct from 'watchlist' or watch_scope <> 'personal'))
)
```

Es decir: los **pendientes en `personal`** son invisibles para la pareja; los pendientes compartidos y los estados ya no pendientes (`watching`/`watched`, con el ámbito que sea) siguen viéndose, porque no pertenecen a ninguna cola —solo hay fila de orden mientras la fila está pendiente— y hacen falta para las derivaciones del catálogo. Cobertura en `supabase/tests/rls/10_personal_scope_privacy.sql`.

`personal_watchlist_order` mantiene además sus cuatro políticas `user_id = auth.uid()`, y el cliente **no** se suscribe a ella por Realtime: la plataforma no aplica RLS a los eventos `DELETE`, de modo que una suscripción revelaría a la pareja el `title_id` de cada título que sale de la lista privada. Ver `docs/production.md` §6.

"Visto por ambos" **no se almacena** (no hay columna `watched_by_both`): se deriva en memoria en el cliente con `buildCatalog` (`src/lib/catalog.ts`) agrupando las filas de `user_title_state` visibles para el hogar. Ver tests `CT14`.

Consulta "visto por ambos" (ver §9, Q2): se compara el conteo de filas `'watched'` del hogar contra el número de miembros del hogar.

`watched_at date null` registra cuándo el usuario lo vio (para "últimos vistos"); no existe `started_at` para `watching` (YAGNI por ahora).

**Regla de `watched_at` (Fase 4):** la BD es la autoridad. El trigger `private.sync_title_watched_at()` (migración `20260907190000_catalog.sql`) llena `watched_at` con `now()` al marcar `watched` y lo limpia al salir de ese estado, en `INSERT` y `UPDATE` (el cliente solo manda `watch_status`). El CHECK `watched_at is null or watch_status = 'watched'` queda como respaldo si alguien deshabilita el trigger. Ver tests `CT6`–`CT8` y `C3`/`C3b`.

## 5. Calificaciones (0.5–5)

Columna `user_title_state.rating numeric(2,1) null`.

- Paso de 0.5 (3.0, 3.5, 4.0…).
- `NULL` = no calificado (no se muestra media).
- Constraints:
  - `CHECK (rating between 0.5 and 5.0)`
  - `CHECK ((rating * 10) % 5 = 0)` — fuerza el paso de 0.5.
- La calificación es **individual por usuario**; el promedio para un título se calcula sobre las filas de los miembros del hogar que sí calificaron (`AVG(rating)` sobre `rating is not null`).

### Calificaciones por episodio (Fase 11)

Las series añaden una nota **por capítulo** en `episode_ratings`, independiente de `user_title_state.rating` (que sigue siendo la nota global de la serie). Una fila por `(user_id, title_id, tmdb_episode_id)`:

- `tmdb_episode_id` es la llave del episodio; `season_number`/`episode_number` se guardan junto a ella para pintar la lista sin volver a llamar a TMDB y para validar coherencia.
- La nota es obligatoria: quitar una nota **borra la fila** (no se almacena `rating` nulo).
- Mismas constraints que la nota del título: rango 0.5–5.0 y paso de 0.5.
- Los episodios **no se cachean**: el detalle de la serie trae las temporadas en `fetchTitleDetails` y pide los episodios de la temporada abierta con `fetchSeasonEpisodes` (TMDB on-demand).
- El hogar puede leer las notas de ambos miembros (la UI muestra «tu nota» y la de la pareja); la escritura es solo propia.

## 6. Reseñas

Decisión: **una reseña por par (usuario, título)**. Sin historial.

- PK compuesta `(user_id, title_id)` — garantiza unicidad a nivel base de datos.
- Editar reseña = `UPDATE` la misma fila (`updated_at` se refresca).
- Sin historial de versiones: no aporta valor con dos usuarios y duplica filas y complejidad.
- `content text not null check (length(btrim(content)) > 0)`.

## 7. Géneros

Decisión: **`titles.genres text[]`** con nombres (ej. `{"Drama","Adventure","Sci-Fi"}`).

- Sin tablas `genres`/`title_genres`: para un catálogo pequeño, la normalización en 3 tablas es sobreingeniería.
- Los resultados de `/search/*` solo traen `genre_ids`; la capa TMDB (`src/lib/tmdb/`) resuelve los nombres con las listas `/genre/movie/list` y `/genre/tv/list`, cacheadas una vez por sesión. El detalle on-demand (`/movie/{id}` o `/tv/{id}`) sí devuelve `genres[]` con nombres.
- Los ids de TMDB no se guardan: no son estables como llave del catálogo local (la llave es `tmdb_id` + `media_type`).

## 8. Qué se almacena de TMDB y qué se consulta bajo demanda

### Se almacena en `titles` (lo mínimo para cards y lista)

| Campo           | Tipo                                                       |
| --------------- | ---------------------------------------------------------- |
| `tmdb_id`       | integer (llave hacia TMDB)                                 |
| `media_type`    | enum (`movie` \| `tv`)                                     |
| `title`         | text — nombre unificado (movie `title` / tv `name`)        |
| `year`          | integer — año (movie `release_date` / tv `first_air_date`) |
| `overview`      | text                                                       |
| `poster_path`   | text (ruta TMDB, null si no hay)                           |
| `backdrop_path` | text (ruta TMDB, null si no hay)                           |
| `genres`        | text[]                                                     |

### Bajo demanda (nunca en BD)

Detalles completos, elenco y créditos, tráilers, proveedores de streaming, rating/popularidad de TMDB, imágenes adicionales. En Fase 4 el detalle de `/app/title/$titleId` consulta on-demand (`append_to_response=credits,videos`) cast, director, creadores, duración, fecha y tráiler; no cambian los datos propios de WatchUs.

> **Reseñas (Fase 5):** la UI de reviews ahora está implementada en el detalle de título y cubierta por RLS/suite (`06_phase5.sql`). Una reseña por par (usuario, título); el cliente hace upsert por PK y delete. Ni las estadísticas ni "¿Qué vemos hoy?" añaden tablas ni RPCs: todo se deriva en el cliente desde las queries cacheadas (ver D-13/D-14 en `architecture.md`).

## 9. Evitar títulos duplicados

1. **Constraint único**: `UNIQUE (tmdb_id, media_type)` en `titles`.
2. **RPC `get_or_create_title` (Fase 4)**: flujo get-or-create en **una sola llamada** dentro de la BD (`security definer`, migración `20260907190000_catalog.sql`):
   - `insert into titles (...) on conflict (tmdb_id, media_type) do nothing`
   - `select` posterior de la fila canónica y devolución.
   - Dos usuarios que añaden el mismo título a la vez compiten por la misma llave única: el segundo `insert` se convierte en no-op y ambos reciben la misma fila. Sin duplicados posibles.
   - Desde `20261202100000_title_original_title.sql` acepta un `p_original_title` opcional (default null). En conflicto solo actualiza `original_title` si estaba vacío; ningún otro metadato se sobrescribe. La llamada antigua de 8 argumentos sigue resolviendo a la misma función. `execute` solo para `authenticated`.
3. Estado de usuario: tras el get-or-create, el cliente hace un `upsert` con `onConflict: 'user_id,title_id'` e `ignoreDuplicates` para no tocar un estado existente. El alta indica en qué cola entra (`watch_scope`); si el título ya estaba en el catálogo, la UI no ofrece «añadir» sino cambiar de lista con una sola escritura de estado + ámbito (`queueTitle`).

## 10. Row Level Security

Reglas generales:

- Solo el rol `authenticated` tiene grants en tablas de negocio. `anon` no accede.
- El rol `service_role` se reserva al servidor/migraciones, nunca al cliente.
- Escritura: cada usuario toca solo sus filas (`user_id = auth.uid()`).
- Lectura: propia + de los miembros de su hogar.

Helpers que se usarán en las políticas:

- `auth.uid()` para identificar al usuario.
- `profiles.household_id` para resolver "mi hogar".

### `households`

| Operación | Política                                                                                                        |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| SELECT    | `id` es mi hogar: `exists (select 1 from profiles where household_id = households.id and user_id = auth.uid())` |
| INSERT    | Sin acceso directo (onboarding por RPC `create_household`)                                                      |
| UPDATE    | Solo si el hogar es el mío                                                                                      |
| DELETE    | Sin acceso directo                                                                                              |

### RPCs de hogar (Fase 3)

El onboarding y la invitación no insertan filas directamente: pasan por RPCs `security definer` (`set search_path = ''`), que validan reglas que una política RLS no puede expresar.

| Función                        | Reglas                                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_household(name)`       | El llamante no pertenece a ningún hogar; crea el hogar y lo asigna. Devuelve el hogar (con `join_code`).                                            |
| `generate_invitation_code()`   | Rota el `join_code` del hogar del llamante. Devuelve el hogar actualizado.                                                                          |
| `accept_invitation_code(code)` | El llamante no pertenece a ningún hogar; `join_code` (mayúsculas) debe existir. El trigger max-2 rechaza si el hogar está lleno. Devuelve el hogar. |

**Límite de 2 integrantes:** trigger `private.profile_household_limit()` antes de `insert`/`update of household_id` en `profiles`. Usa `pg_advisory_xact_lock` para que dos `accept` simultáneos no traspasen el límite, y eleva `check_violation` ("Household is full…") si ya hay 2 miembros. Ver tests en `supabase/tests/rls/04_household_phase3.sql`.

### `profiles`

| Operación | Política                                                                                                                                        |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| SELECT    | `user_id = auth.uid() OR user_id in (miembros de mi hogar)`                                                                                     |
| INSERT    | `user_id = auth.uid()` (con `with check`) — usado en onboarding manual; el trigger de signup corre como `security definer` y no depende de esto |
| UPDATE    | `user_id = auth.uid()` (with `with check` igual)                                                                                                |
| DELETE    | `user_id = auth.uid()`                                                                                                                          |

### `titles` (catálogo compartido)

| Operación | Política                                                                |
| --------- | ----------------------------------------------------------------------- |
| SELECT    | `true` para `authenticated` — la colección es compartida                |
| INSERT    | `authenticated` (get-or-create)                                         |
| UPDATE    | `authenticated` (corregir metadata)                                     |
| DELETE    | **cerrado desde Fase 8** (sin política ni `grant` para `authenticated`) |

> **Decisión (Fase 8, D-17):** el DELETE directo sobre `titles` se cerró en la migración `20260908120000_catalog_management.sql`. Antes existía `titles_delete_authenticated` `using (true)`, que permitía a cualquier autenticado borrar cualquier fila de `titles` y, por los `ON DELETE CASCADE` de `user_title_state` y `reviews`, destruía también los estados y reseñas de la pareja y de otros hogares. Ahora la eliminación se hace solo vía el RPC `security definer` `remove_title_from_catalog(p_title_id)`:
>
> 1. Valida que el llamante tenga una fila propia en `user_title_state` para ese título (si no, `check_violation` "The title is not in your catalog.") — así nadie toca títulos que no pertenecen a su hogar.
> 2. Borra **solo** las filas propias del llamante (`user_title_state`, `reviews` y `episode_ratings`); la pareja queda intacta.
> 3. Borra la fila de `titles` solo si queda huérfana (`not exists` en las tres tablas). Devuelve `true` si el título se eliminó por completo, `false` si el hogar aún lo conserva.
>
> Ver tests RLS en `supabase/tests/rls/07_catalog_management.sql`.

### `user_title_state`

| Operación | Política                                                         |
| --------- | ---------------------------------------------------------------- |
| SELECT    | `user_id = auth.uid() OR user_id in (miembros de mi hogar)`      |
| INSERT    | `with check user_id = auth.uid()`                                |
| UPDATE    | `using user_id = auth.uid()` + `with check user_id = auth.uid()` |
| DELETE    | `using user_id = auth.uid()`                                     |

### `reviews`

Igual que `user_title_state` (por usuario, lectura compartida en el hogar).

### `episode_ratings` (Fase 11)

Lectura compartida en el hogar y escritura solo propia, como las reseñas:

| Operación | Política                                                         |
| --------- | ---------------------------------------------------------------- |
| SELECT    | `user_id = auth.uid() OR user_id in (miembros de mi hogar)`      |
| INSERT    | `with check user_id = auth.uid()`                                |
| UPDATE    | `using user_id = auth.uid()` + `with check user_id = auth.uid()` |
| DELETE    | `using user_id = auth.uid()`                                     |

El cliente puede leer las notas de la pareja (la UI las muestra junto a cada episodio) sin poder insertar, actualizar ni borrar filas ajenas. Cobertura en `supabase/tests/rls/11_episode_ratings.sql`.

### `household_watchlist_order` (Fase 9)

Cola compartida, ámbito `shared`. RLS por hogar:

| Operación | Política                                                              |
| --------- | --------------------------------------------------------------------- |
| SELECT    | `household_id = private.my_household_id()`                            |
| INSERT    | `with check household_id = private.my_household_id()`                 |
| UPDATE    | `using household_id = private.my_household_id()` (mismo `with check`) |
| DELETE    | `using household_id = private.my_household_id()`                      |

Los `SELECT`/`INSERT/UPDATE/DELETE` directos existen para que tests (y clientes) lean la cola y para que el trigger de entrada/salida de pendientes la mantenga, pero el **reordenamiento** siempre pasa por la RPC `reorder_household_watchlist`. `auth.uid()` ejecuta `private.my_household_id()`; el `set search_path = ''` en las funciones evita colisiones con `public`. La tabla contiene solo pendientes `shared` (ver D-23).

### `personal_watchlist_order` (Fase 9)

Cola privada, ámbito `personal`. RLS estricta por usuario:

| Operación | Política                                          |
| --------- | ------------------------------------------------- |
| SELECT    | `user_id = auth.uid()`                            |
| INSERT    | `with check user_id = auth.uid()`                 |
| UPDATE    | `using user_id = auth.uid()` (mismo `with check`) |
| DELETE    | `using user_id = auth.uid()`                      |

La pareja del hogar queda fuera: `user_id = auth.uid()` nunca puede ser cierto con el id de otro miembro, así que la cola es opaca para ella. El reordenamiento pasa por `reorder_personal_watchlist(uuid[])`.

### `watch_progress` (Fase 13)

Participación de una persona en una lista (`scope`: `shared` = Hogar, `personal` = Para mí). PK `(user_id, title_id, scope)`.

| Operación            | Política                                                                |
| -------------------- | ----------------------------------------------------------------------- |
| SELECT               | `user_id = auth.uid() OR (scope = 'shared' AND user_id in (mi pareja))` |
| INSERT/UPDATE/DELETE | Ninguna: sin permisos para `authenticated`. Solo vía RPC.               |

RPCs (`security definer`, `auth.uid()`, permisos solo para `authenticated`):

- `add_title_to_list(p_title_id, p_scope)`: al final de la lista; en Hogar crea la participación de cada miembro sin reiniciar lo que la pareja ya terminó. Volver a añadir algo terminado es un nuevo visionado: conserva `completed_at`, notas y reseñas.
- `set_title_status(p_title_id, p_scope, p_status, p_completed_on?, p_clear_completion?)`: solo la participación propia. Fecha de visto entre 1900 y mañana (hoy = hora real; otro día = mediodía UTC).
- `remove_title_from_list(p_title_id, p_scope)`: Para mí borra la participación propia; Hogar la de todos salvo que la pareja ya haya empezado (error).

Un trigger mantiene las colas (sección D-23) y el **resumen** de `user_title_state` (`watch_status`, `watch_scope`, `watched_at`). Cobertura: `13_watch_progress_lists.sql`.

### `episode_progress` (Fase 13)

Un episodio visto por persona y lista. PK `(user_id, title_id, scope, tmdb_episode_id)`, único `(user_id, title_id, scope, season_number, episode_number)`, FK `(user_id, title_id, scope)` → `watch_progress` con `on delete cascade`.

| Operación            | Política                                                          |
| -------------------- | ----------------------------------------------------------------- |
| SELECT               | Igual que `watch_progress`: lo propio y lo `shared` de la pareja. |
| INSERT/UPDATE/DELETE | Ninguna. Solo vía `set_episodes_watched`.                         |

- `set_episodes_watched(p_title_id, p_scope, p_episodes jsonb, p_watched, p_finish?)`: `p_episodes` = `[{"id","season","episode"}]`, de 1 a 2000. Solo series y solo si el llamante participa en esa lista. Pendiente → Viendo al marcar; Viendo → Pendiente al desmarcar el último; `p_finish` lo deja Visto.
- Vista `episode_progress_seasons` (`security_invoker`): `episodes int[]` y `last_watched_at` por persona, lista y temporada; aplica la RLS de quien consulta.

Cobertura: `14_episode_progress.sql`.

### `watch_sites`

Páginas de «Dónde ver». La lista es global: `id`, `created_by` (lo rellena la base con `auth.uid()`; null si se borra la cuenta), `name` (1 a 60 caracteres) y `url` (solo `http(s)`, única).

| Operación     | Política                                                                    |
| ------------- | --------------------------------------------------------------------------- |
| SELECT        | Todas las filas, para cualquier persona con sesión.                         |
| INSERT        | Como autor propio; el cliente solo tiene permiso sobre `name` y `url`.      |
| UPDATE/DELETE | Filas propias o de la pareja; en UPDATE, permiso solo sobre `name` y `url`. |

No se publica en Realtime: los cambios de otras personas aparecen al volver a cargar la sección. Cobertura: `15_watch_sites.sql`.

### Realtime

Las tres tablas (`user_title_state`, `household_watchlist_order`, `personal_watchlist_order`) están en la publicación `supabase_realtime` para que el cliente invalide la consulta del catálogo cuando el otro miembro cambia algo. El filtrado lo hace RLS: Realtime solo entrega filas que el llamante puede ver, así que la cola personal de la pareja nunca llega al navegador. `watch_progress` y `episode_progress` (Fase 13) **no** se publican: sus cambios en Hogar tocan `household_watchlist_order.updated_at`, que sí está publicada y filtrada por hogar, y eso avisa a la pareja; la cola personal sigue sin suscripción de borrados. `episode_ratings` no se suscribe: sus notas se piden al abrir el detalle de la serie y se refrescan tras cada cambio propio; las de la pareja aparecen en la siguiente carga.

### Trigger de creación de perfil

En `auth.users`, `after insert`:

```sql
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, household_id, display_name)
  values (new.id, null, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;
```

`household_id` se asigna en el onboarding (unirse a un hogar existente o crear el primero).

## 11. Enums, constraints e índices

### Enums

- `media_type`: `movie`, `tv`
- `watch_status`: `watchlist`, `watching`, `watched`
- `watch_scope`: `shared`, `personal`

### Tabla por tabla

#### `households`

| Columna      | Tipo          | Notas                                                                                                 |
| ------------ | ------------- | ----------------------------------------------------------------------------------------------------- |
| `id`         | uuid PK       | `default gen_random_uuid()`                                                                           |
| `name`       | text          | nombre del hogar                                                                                      |
| `join_code`  | text not null | código de invitación, 8 hex mayúsculas (ej. `A1B2C3D4`); `unique`; visible solo para miembros vía RLS |
| `created_at` | timestamptz   | `default now()`                                                                                       |

#### `profiles`

| Columna                     | Tipo          | Notas                                      |
| --------------------------- | ------------- | ------------------------------------------ |
| `id`                        | uuid PK       | FK → `auth.users(id)` `on delete cascade`  |
| `household_id`              | uuid null     | FK → `households(id)` `on delete set null` |
| `display_name`              | text not null | visible para el otro usuario               |
| `avatar_url`                | text null     |                                            |
| `created_at` / `updated_at` | timestamptz   | `updated_at` vía trigger                   |

Check: `display_name` no vacío (`length(btrim(display_name)) > 0`).

#### `titles`

| Columna          | Tipo                         | Notas                       |
| ---------------- | ---------------------------- | --------------------------- |
| `id`             | uuid PK                      | `default gen_random_uuid()` |
| `tmdb_id`        | integer not null             |                             |
| `media_type`     | media_type not null          |                             |
| `title`          | text not null                |                             |
| `year`           | integer null                 |                             |
| `overview`       | text not null default ''     |                             |
| `poster_path`    | text null                    |                             |
| `backdrop_path`  | text null                    |                             |
| `genres`         | text[] not null default '{}' |                             |
| `original_title` | text null                    | Fase 12, solo para búsqueda |
| `created_at`     | timestamptz                  | `default now()`             |

Constraints:

- `UNIQUE (tmdb_id, media_type)` — llave natural "un título una vez".
- `CHECK (year between 1850 and 2100)` si `year` no es null (sanity).
- `CHECK (original_title between 1 and 500 chars)` si no es null.

`created_at` es la fecha en que el título entró en el catálogo **global** (el primer hogar que lo añadió). La fecha de incorporación de un hogar es `user_title_state.created_at` (ver D-26).

Índices:

- `titles_tmdb_media_type_key` (unique, cubre get-or-create)
- `titles_media_type_idx` — filtro película/serie
- `titles_genres_idx` (`gin`) — filtro por género

#### `user_title_state`

| Columna                     | Tipo                                  | Notas                                   |
| --------------------------- | ------------------------------------- | --------------------------------------- |
| `user_id`                   | uuid                                  | FK → `profiles(id)` `on delete cascade` |
| `title_id`                  | uuid                                  | FK → `titles(id)` `on delete cascade`   |
| `watch_status`              | watch_status null                     |                                         |
| `watch_scope`               | watch_scope not null default 'shared' | en qué cola vive si es pendiente        |
| `watched_at`                | date null                             |                                         |
| `is_favorite`               | boolean not null default false        |                                         |
| `rating`                    | numeric(2,1) null                     |                                         |
| `created_at` / `updated_at` | timestamptz                           |                                         |

Constraints:

- `PRIMARY KEY (user_id, title_id)`
- `CHECK (rating between 0.5 and 5.0)` y `CHECK ((rating * 10) % 5 = 0)`
- `CHECK (watched_at is null or watch_status = 'watched')` — no puede haber fecha de visto sin estar marcado como visto

Índices:

- PK cubre `(user_id, title_id)` → políticas que filtran por `user_id` (leading column).
- `user_title_state_title_id_idx` — cargar todos los estados de un título, duplicación del otro usuario.
- `user_title_state_favorite_idx` parcial: `(user_id) where is_favorite`.
- `user_title_state_watchlist_idx` parcial: `(user_id) where watch_status = 'watchlist'` (para ¿qué vemos hoy?)

#### `reviews`

| Columna                     | Tipo          | Notas                                   |
| --------------------------- | ------------- | --------------------------------------- |
| `user_id`                   | uuid          | FK → `profiles(id)` `on delete cascade` |
| `title_id`                  | uuid          | FK → `titles(id)` `on delete cascade`   |
| `content`                   | text not null |                                         |
| `created_at` / `updated_at` | timestamptz   |                                         |

Constraints:

- `PRIMARY KEY (user_id, title_id)`
- `CHECK (length(btrim(content)) > 0)`

Índices:

- `reviews_title_id_idx` — listar reseñas de un título (y quién las escribió).

#### `episode_ratings` (Fase 11)

| Columna                     | Tipo         | Notas                                         |
| --------------------------- | ------------ | --------------------------------------------- |
| `user_id`                   | uuid         | FK → `profiles(id)` `on delete cascade`       |
| `title_id`                  | uuid         | FK → `titles(id)` `on delete cascade`         |
| `tmdb_episode_id`           | integer      | id TMDB del episodio (estable entre llamadas) |
| `season_number`             | integer      |                                               |
| `episode_number`            | integer      |                                               |
| `rating`                    | numeric(2,1) | obligatoria; quitar la nota borra la fila     |
| `created_at` / `updated_at` | timestamptz  | `updated_at` vía `public.set_updated_at()`    |

Constraints:

- `PRIMARY KEY (user_id, title_id, tmdb_episode_id)`
- `CHECK (rating between 0.5 and 5.0)` y `CHECK ((rating * 10) % 5 = 0)`
- `CHECK (season_number >= 0)` y `CHECK (episode_number >= 0)`

Índices:

- `episode_ratings_title_idx (title_id, tmdb_episode_id)` — cargar las notas de una serie y cruzarlas con los episodios de TMDB.
- `episode_ratings_user_idx (user_id)` — RLS y escritura por usuario.

#### `household_watchlist_order` (Fase 9)

| Columna        | Tipo        | Notas                                     |
| -------------- | ----------- | ----------------------------------------- |
| `household_id` | uuid        | FK → `households(id)` `on delete cascade` |
| `title_id`     | uuid        | FK → `titles(id)` `on delete cascade`     |
| `position`     | integer     | 1..N, compartida por los dos miembros     |
| `created_at`   | timestamptz | `default now()`                           |
| `updated_at`   | timestamptz | `default now()`                           |

Constraints:

- `PRIMARY KEY (household_id, title_id)`
- `UNIQUE (household_id, position)` — ninguna posición repetida dentro del hogar
- `CHECK (position > 0)`

Triggers:

- `public.sync_watchlist_order_entry()` — `security definer` (`set search_path = ''`), disparado desde `user_title_state` (AFTER INSERT OR DELETE, y AFTER UPDATE OF `watch_status, watch_scope`). Mantiene la fila de orden sincronizada con el conjunto de pendientes `shared` del hogar. Ver "Colas solo-pendientes" más abajo.
- `reorder_household_watchlist(uuid[])` — RPC `security definer` que reescribe posiciones en una transacción. Ver D-20 y D-23.

Índices:

- PK cubre `(household_id, title_id)` → RLS filtra por `household_id` (leading column).
- `household_watchlist_order_title_id_idx` — localizar la fila de orden de un título.
- La unicidad de posición la da la constraint `household_watchlist_order_position_unique` `(household_id, position)`.

#### `personal_watchlist_order`

La cola privada del usuario, gemela de la anterior pero con un solo lector posible.

| Columna      | Tipo        | Notas                                   |
| ------------ | ----------- | --------------------------------------- |
| `user_id`    | uuid        | FK → `profiles(id)` `on delete cascade` |
| `title_id`   | uuid        | FK → `titles(id)` `on delete cascade`   |
| `position`   | integer     | 1..N, solo de este usuario              |
| `created_at` | timestamptz | `default now()`                         |
| `updated_at` | timestamptz | `default now()`                         |

Constraints: `PRIMARY KEY (user_id, title_id)`, `UNIQUE (user_id, position)`, `CHECK (position > 0)`.

RLS: las cuatro operaciones exigen `user_id = auth.uid()`. Una pareja del mismo hogar **no** puede leer, escribir ni ordenar esta cola, ni aunque conozca los ids.

Triggers:

- El mismo `public.sync_watchlist_order_entry()` la mantiene sincronizada con los pendientes `personal` del usuario.
- `reorder_personal_watchlist(uuid[])` — RPC `security definer` que valida contra el conjunto de pendientes `personal` del propio `auth.uid()` y usa `private.renumber_personal_watchlist()` con un `pg_advisory_xact_lock` por usuario, de forma análoga a la cola compartida.

### Colas solo-pendientes (D-23)

Las dos tablas de orden contienen **exactamente** los títulos pendientes de su ámbito, ni uno más:

- Al entrar en `pending` (`watch_status = 'watchlist'`) se inserta la fila al final (`max(position)+1`).
- Al salir de `pending` **se borra** la fila y se compactan las posiciones siguientes.
- Al volver a `pending` se reinserta al final. No se recuerda dónde estaba.
- Cambiar `watch_scope` mueve la fila entre las dos colas: se borra de la de origen (compactando) y se añade al final de la de destino.

El efecto secundario que lo justifica: `max(position)+1` es correcto aunque dos miembros añadan títulos a la vez, y `UNIQUE (position)` nunca choca porque el renumerado se hace con un "parking" de posiciones positivas en una transacción con lock.

El trigger también se dispara cuando cambia la composición del hogar, de modo que la cola compartida se recalcula para los dos miembros a la vez.

## Consultas de referencia

Se implementarán en la API de datos de la Fase 2.

**Q1 — Visto por ambos** (dos miembros concretos de un hogar):

```sql
select t.*
from titles t
  join user_title_state s on s.title_id = t.id
  join profiles p on p.id = s.user_id
where p.household_id = :household_id
  and s.watch_status = 'watched'
group by t.id
having count(*) = (select count(*) from profiles where household_id = :household_id);
```

**Q2 — Promedio de calificación de un título:**

```sql
select t.title, avg(s.rating)::numeric(3,1) as avg_rating, count(s.rating) as votes, count(*) as members
from titles t
  left join user_title_state s on s.title_id = t.id and s.rating is not null
where t.id = :title_id
group by t.id;
```

**Q3 — "¿Qué vemos hoy?"** (aleatorio entre pendientes del hogar):

```sql
select t.*
from titles t
  join user_title_state s on s.title_id = t.id
  join profiles p on p.id = s.user_id
where p.household_id = :household_id
  and s.watch_status = 'watchlist'
order by random()
limit 1;
```

## Lista de verificación frente a los requisitos

- [x] Un título existe una sola vez (unique `tmdb_id`+`media_type`, RPC get-or-create)
- [x] Calificación individual por usuario y promedio del hogar (UI: pasos de 0.5)
- [x] Calificación por episodio en series, privada de escritura y visible al hogar (Fase 11)
- [x] Favoritos por usuario (flag)
- [x] Pendiente / viendo / visto + "visto por Jhon/Ella/ambos" (derivado en memoria)
- [x] Dos colas de pendientes: hogar (`shared`) y personal, independientes y con orden propio (D-24)
- [x] `watched_at` consistente por trigger en BD
- [x] Reseña única por usuario-título, editable (tabla lista; UI diferida)
- [x] Géneros sin normalización innecesaria (`text[]`, nombres resueltos)
- [x] TMDB solo con datos mínimos almacenados; detalle on-demand
- [x] RLS: escritura propia, lectura compartida del hogar
- [x] Sin nombres hardcodeados (household + profiles)
