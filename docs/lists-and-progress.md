# Hogar, Para mí y progreso de episodios

Arquitectura de la Fase 13 (implementada; decisiones D-28 a D-30 en [architecture.md](./architecture.md)). Sustituye las vistas «Por ver / Recientes / Biblioteca» por dos listas protagonistas —**Hogar** y **Para mí**— con estados por lista, progreso de episodios por persona y recomendaciones basadas en el catálogo.

## 1. Auditoría del modelo actual

| Pieza                       | Qué hace hoy                                                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `titles`                    | Un título por `(tmdb_id, media_type)`, get-or-create por RPC. Bien: no se toca.                                                                                                                               |
| `user_title_state`          | **Una** fila por usuario y título: `watch_status` + `watch_scope` + nota + favorito + `watched_at`. El ámbito decide en qué cola está el título **mientras está pendiente**.                                  |
| `household_watchlist_order` | Proyección de «algún miembro lo tiene pendiente con ámbito `shared`». La mantiene un trigger sobre `user_title_state`.                                                                                        |
| `personal_watchlist_order`  | Proyección de «lo tengo pendiente con ámbito `personal`». RLS estricta del dueño; el cliente no se suscribe por Realtime (DELETE sin RLS).                                                                    |
| `episode_ratings`           | Nota por episodio, por usuario. Los episodios se piden a TMDB bajo demanda (`/tv/{id}/season/{n}`), nunca se guardan.                                                                                         |
| RPCs                        | `get_or_create_title`, `remove_title_from_catalog`, `reorder_household_watchlist`, `reorder_personal_watchlist`, RPCs de hogar. Todas `security definer` con `search_path = ''` y validación de `auth.uid()`. |
| RLS                         | Escritura propia; lectura del hogar salvo los pendientes `personal` de la pareja (`20260913120000`).                                                                                                          |
| Realtime                    | Publicadas `user_title_state`, `household_watchlist_order` y `personal_watchlist_order`; el cliente solo escucha las dos primeras.                                                                            |
| Reseñas y notas             | `reviews` y `user_title_state.rating` por usuario-título, independientes del estado. Bien: no se tocan.                                                                                                       |

**Límites del modelo actual frente a lo que se pide:**

1. Un usuario solo tiene **un** estado y **un** ámbito por título, así que no puede tener un título en Hogar y en Para mí a la vez, y marcarlo visto en una lista lo marca en la otra.
2. «Viendo» saca el título de la cola (las colas son solo pendientes, D-23). Ahora «Viendo» debe seguir en la cola.
3. En Hogar, el título sale en cuanto **ningún** miembro lo tiene pendiente; si yo lo marco visto y mi pareja nunca lo tocó, desaparece aunque ella no lo haya visto.
4. No hay progreso de episodios: solo notas.

## 2. Modelo propuesto

### 2.1 Participación por lista: `watch_progress`

Una fila por **usuario, título y lista** (`scope`: `shared` = Hogar, `personal` = Para mí; se reutiliza el enum `watch_scope`).

| Columna        | Notas                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `user_id`      | FK `profiles`                                                                                                                     |
| `title_id`     | FK `titles`                                                                                                                       |
| `scope`        | `watch_scope`                                                                                                                     |
| `status`       | `watch_status` (`watchlist` = Pendiente, `watching` = Viendo, `watched` = Visto)                                                  |
| `started_at`   | cuándo empezó a verlo en esta lista                                                                                               |
| `completed_at` | última vez que lo terminó en esta lista. **Se conserva** al volver a añadirlo (historial); solo «Deshacer» la borra.              |
| PK             | `(user_id, title_id, scope)` → nunca hay dos participaciones de la misma persona en la misma lista; el título no se duplica jamás |

- **Para mí**: el título está en la cola mientras mi fila `personal` no es `watched`.
- **Hogar**: al añadir un título se crea una fila `shared` **para cada miembro**. El título está en la cola mientras **algún** miembro actual tenga su fila `shared` sin terminar. Así se ve quién lo terminó y quién no, y marcarlo visto solo toca mi fila.
- Las dos listas son independientes: mi fila `personal` y mi fila `shared` del mismo título no se influyen.

`user_title_state` sigue siendo «mi relación con el título» (nota, favorito, reseñas, estadísticas). Su `watch_status` pasa a ser un **resumen** que mantiene la base de datos (`watched` si alguna vez lo terminé, si no `watching`/`watchlist` según la lista relevante) y `watched_at` la fecha de la última vez que lo terminé. Así las estadísticas, «visto por ambos» y el historial siguen funcionando sin cambios.

### 2.2 Progreso de episodios: `episode_progress`

Una fila por **episodio visto**, ligada a la participación:

```
episode_progress (user_id, title_id, scope, tmdb_episode_id, season_number, episode_number, watched_at)
  PK (user_id, title_id, scope, tmdb_episode_id)
  UNIQUE (user_id, title_id, scope, season_number, episode_number)
  FK (user_id, title_id, scope) → watch_progress ON DELETE CASCADE
```

**Cómo se relaciona:**

- **Usuario**: cada persona tiene sus filas; nadie puede escribir las de otro (solo RPCs que usan `auth.uid()`).
- **Título**: se cuelga del `title_id` existente; el episodio se identifica por `tmdb_episode_id` (estable) con temporada y número para pintar sin otra llamada.
- **Lista**: se cuelga de la participación (`scope`). Si veo _Dark_ en Para mí y también la tenemos en Hogar para verla juntos, son dos visionados distintos: terminarla en Para mí no altera Hogar. En el caso habitual (un título en una sola lista) hay un único progreso.

No se guarda ningún dato de TMDB más allá de esos tres enteros: nombres, fechas, duración, número de episodios emitidos y estado de la serie se piden bajo demanda y se cachean en TanStack Query.

Una vista `episode_progress_seasons` (`security_invoker`, respeta RLS) agrega por temporada (`episodes int[]`, último visto), para pintar el progreso de muchas series sin chocar con el límite de 1000 filas de PostgREST.

### 2.3 Reglas de estado

| Acción                       | Efecto                                                                                                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Añadir a una lista           | Fila `watchlist` (Hogar: una por miembro). Entra al **final** de la cola. Si ya estaba activo, no cambia nada.                            |
| Volver a añadir algo visto   | Mi fila vuelve a `watchlist` y su progreso de episodios se reinicia (nuevo visionado); `completed_at`, notas y reseñas se conservan.      |
| Marcar un episodio           | Si estaba Pendiente pasa a Viendo. No mueve la posición.                                                                                  |
| Desmarcar el último episodio | Si no queda ninguno, vuelve a Pendiente.                                                                                                  |
| Marcar visto                 | `completed_at` = fecha elegida (por defecto hoy). Para mí: sale de la cola. Hogar: sale solo cuando **todos** los miembros lo terminaron. |
| Deshacer visto               | Vuelve a Viendo/Pendiente, borra la fecha. Reentra al final de la cola (D-23: no se recuerda la posición).                                |
| Quitar de una lista          | Para mí: borra mi participación. Hogar: solo si nadie ha empezado a verlo; si no, hay que marcarlo como visto.                            |

Las colas siguen siendo una proyección exacta (`household_watchlist_order` / `personal_watchlist_order`, columnas de posición separadas, sin huecos, `max+1` al añadir, renumerado con lock), mantenida ahora por un trigger sobre `watch_progress`.

### 2.4 Seguridad

- `watch_progress` y `episode_progress`: **solo `select`** para `authenticated`. Toda escritura pasa por RPCs `security definer` que validan `auth.uid()`, el hogar y el estado.
- Lectura: lo propio siempre; de la pareja solo las filas `shared`. El progreso de Para mí es invisible para la pareja.
- `user_title_state`: la pareja deja de ver también los títulos **Viendo** en Para mí (ahora siguen en la cola privada). Endurece, no relaja.
- Realtime: las tablas nuevas **no** se publican (DELETE sin RLS filtraría ids). Cada cambio de una fila `shared` toca `household_watchlist_order.updated_at`, que ya está publicada y filtrada por hogar, y eso avisa a la pareja. `personal_watchlist_order` sigue sin suscripción.
- Compatibilidad: un trigger traduce las escrituras directas antiguas sobre `user_title_state.watch_status/watch_scope` (cliente desplegado antes que la migración) a `watch_progress`, para que un frontend viejo siga funcionando durante el despliegue. Los datos existentes se migran sin borrar nada: cada estado se convierte en su participación, y los títulos pendientes del hogar crean la participación pendiente de la pareja.

## 3. Recomendaciones

Sin IA ni costes: TMDB `/{movie|tv}/{id}/recommendations` sobre una muestra rotatoria de títulos de la lista (semillas), puntuando por número de semillas que lo recomiendan y su valoración, y `/discover` por los géneros dominantes como complemento. Se excluye todo lo que ya está en el catálogo. Dos contextos: **Para ustedes** (semillas de Hogar) y **Para mí** (semillas personales). Cada resultado explica el porqué («Porque tenéis _Dark_»).
