-- Fase 14: progreso de episodios por usuario y por lista.
--
-- Una fila por episodio visto, colgada de la participación (watch_progress) de
-- esa persona en esa lista. Si veo una serie en Para mí y también la tenemos en
-- Hogar, son dos visionados distintos. De TMDB solo se guardan tres enteros
-- (id del episodio, temporada y número): nombres, fechas y duraciones se piden
-- bajo demanda.
--
-- Seguridad: solo lectura para authenticated (lo propio, y de la pareja solo lo
-- de Hogar). Toda escritura pasa por set_episodes_watched, que usa auth.uid() y
-- por tanto nunca toca el progreso de otra persona.
--
-- Incremental: no modifica datos existentes. Solo añade la tabla, una vista, la
-- RPC y cambia enqueue_participation para que «volver a ver» empiece de cero.

-- ============================================================
-- 1. Tabla
-- ============================================================
create table if not exists public.episode_progress (
  user_id uuid not null,
  title_id uuid not null,
  scope public.watch_scope not null,
  tmdb_episode_id integer not null check (tmdb_episode_id > 0),
  season_number integer not null check (season_number between 0 and 1000),
  episode_number integer not null check (episode_number between 0 and 10000),
  watched_at timestamptz not null default now(),
  primary key (user_id, title_id, scope, tmdb_episode_id),
  unique (user_id, title_id, scope, season_number, episode_number),
  foreign key (user_id, title_id, scope)
    references public.watch_progress (user_id, title_id, scope)
    on delete cascade
);

comment on table public.episode_progress is
  'Episodes a member watched, per list participation. Written only through set_episodes_watched.';

alter table public.episode_progress enable row level security;

create policy "episode_progress_select_own_or_shared"
  on public.episode_progress
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (scope = 'shared' and user_id in (select private.my_watch_partners()))
  );

revoke all on table public.episode_progress from anon, authenticated;
grant select on table public.episode_progress to authenticated;

-- ============================================================
-- 2. Vista por temporada
-- ============================================================
-- Una fila por persona, lista y temporada: así el progreso de muchas series cabe
-- en una sola respuesta (PostgREST corta en 1000 filas). security_invoker hace
-- que se apliquen las políticas de episode_progress de quien consulta.
create or replace view public.episode_progress_seasons
with (security_invoker = true) as
select
  ep.user_id,
  ep.title_id,
  ep.scope,
  ep.season_number,
  array_agg(ep.episode_number order by ep.episode_number) as episodes,
  max(ep.watched_at) as last_watched_at
from public.episode_progress ep
group by ep.user_id, ep.title_id, ep.scope, ep.season_number;

comment on view public.episode_progress_seasons is
  'Watched episode numbers per member, list and season (RLS of episode_progress applies).';

revoke all on table public.episode_progress_seasons from anon, authenticated;
grant select on table public.episode_progress_seasons to authenticated;

-- ============================================================
-- 3. Volver a ver empieza de cero
-- ============================================================
-- Igual que antes, pero un nuevo visionado de algo terminado borra los episodios
-- del visionado anterior. completed_at, notas y reseñas se conservan.
create or replace function private.enqueue_participation(
  p_user uuid, p_title uuid, p_scope public.watch_scope
)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  update public.watch_progress
  set status = 'watchlist', started_at = null
  where user_id = p_user and title_id = p_title and scope = p_scope
    and status = 'watched';

  if found then
    delete from public.episode_progress
    where user_id = p_user and title_id = p_title and scope = p_scope;
    return;
  end if;

  insert into public.watch_progress (user_id, title_id, scope, status)
  values (p_user, p_title, p_scope, 'watchlist')
  on conflict (user_id, title_id, scope) do nothing;
end;
$$;

revoke execute on function private.enqueue_participation(uuid, uuid, public.watch_scope) from public;

-- ============================================================
-- 4. RPC
-- ============================================================
-- Marca o desmarca episodios del llamante en una lista, en bloque (un episodio,
-- una temporada o la serie entera). p_episodes: [{"id":…, "season":…,
-- "episode":…}, …].
--   * Marcar en un título Pendiente lo pasa a Viendo (no cambia su posición).
--   * Desmarcar el último episodio de algo en Viendo lo devuelve a Pendiente.
--   * p_finish (solo al marcar) lo deja además como Visto, en la misma
--     transacción («marcar toda la serie»).
--   * Un título ya Visto conserva su estado: corregir episodios sueltos no lo
--     vuelve a meter en la cola.
create or replace function public.set_episodes_watched(
  p_title_id uuid,
  p_scope public.watch_scope,
  p_episodes jsonb,
  p_watched boolean,
  p_finish boolean default false
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
  v_media text;
  v_status public.watch_status;
  v_household uuid;
  v_count integer;
  v_ids integer[];
  v_seasons integer[];
  v_numbers integer[];
begin
  if p_scope is null or p_watched is null then
    raise exception 'A list and an action are required.'
      using errcode = 'check_violation';
  end if;

  select media_type::text into v_media from public.titles where id = p_title_id;
  if v_media is null then
    raise exception 'Title not found.' using errcode = 'no_data_found';
  end if;
  if v_media <> 'tv' then
    raise exception 'Only series have episodes.'
      using errcode = 'check_violation';
  end if;

  if p_episodes is null or jsonb_typeof(p_episodes) <> 'array' then
    raise exception 'Episodes must be a list.' using errcode = 'check_violation';
  end if;
  v_count := jsonb_array_length(p_episodes);
  if v_count = 0 or v_count > 2000 then
    raise exception 'Between 1 and 2000 episodes per call.'
      using errcode = 'check_violation';
  end if;

  if p_finish and not p_watched then
    raise exception 'Only marking episodes can finish a title.'
      using errcode = 'check_violation';
  end if;

  -- La participación del llamante, bloqueada para que dos marcados seguidos
  -- no se pisen el cambio de estado.
  select status into v_status
  from public.watch_progress
  where user_id = caller and title_id = p_title_id and scope = p_scope
  for update;
  if not found then
    raise exception 'The title is not in this list.'
      using errcode = 'check_violation';
  end if;

  -- Entrada normalizada: un elemento por id de episodio.
  select array_agg(id), array_agg(season), array_agg(number)
  into v_ids, v_seasons, v_numbers
  from (
    select distinct on ((e ->> 'id')::integer)
      (e ->> 'id')::integer as id,
      (e ->> 'season')::integer as season,
      (e ->> 'episode')::integer as number
    from jsonb_array_elements(p_episodes) e
  ) input;

  if exists (
    select 1 from unnest(v_ids, v_seasons, v_numbers) as i(id, season, number)
    where id is null or id <= 0
       or season is null or season not between 0 and 1000
       or number is null or number not between 0 and 10000
  ) then
    raise exception 'Invalid episode.' using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from unnest(v_seasons, v_numbers) as i(season, number)
    group by season, number having count(*) > 1
  ) then
    raise exception 'Duplicated episode numbers.'
      using errcode = 'check_violation';
  end if;

  if p_watched then
    -- TMDB a veces renumera: un número ya marcado con otro id se sustituye.
    delete from public.episode_progress ep
    using unnest(v_ids, v_seasons, v_numbers) as i(id, season, number)
    where ep.user_id = caller and ep.title_id = p_title_id and ep.scope = p_scope
      and ep.season_number = i.season
      and ep.episode_number = i.number
      and ep.tmdb_episode_id <> i.id;

    insert into public.episode_progress
      (user_id, title_id, scope, tmdb_episode_id, season_number, episode_number)
    select caller, p_title_id, p_scope, i.id, i.season, i.number
    from unnest(v_ids, v_seasons, v_numbers) as i(id, season, number)
    on conflict (user_id, title_id, scope, tmdb_episode_id) do update
      set season_number = excluded.season_number,
          episode_number = excluded.episode_number;

    if p_finish then
      perform private.set_participation_status(
        caller, p_title_id, p_scope, 'watched', null, false
      );
    elsif v_status = 'watchlist' then
      perform private.set_participation_status(
        caller, p_title_id, p_scope, 'watching', null, false
      );
    end if;
  else
    delete from public.episode_progress
    where user_id = caller and title_id = p_title_id and scope = p_scope
      and tmdb_episode_id = any (v_ids);

    if v_status = 'watching' and not exists (
      select 1 from public.episode_progress
      where user_id = caller and title_id = p_title_id and scope = p_scope
    ) then
      perform private.set_participation_status(
        caller, p_title_id, p_scope, 'watchlist', null, false
      );
    end if;
  end if;

  perform private.ensure_title_state(caller, p_title_id);
  perform private.sync_title_state_summary(caller, p_title_id);

  -- Un episodio de Hogar avisa a la pareja por la suscripción que ya existe
  -- (household_watchlist_order está publicada y filtrada por hogar).
  if p_scope = 'shared' then
    select household_id into v_household from public.profiles where id = caller;
    update public.household_watchlist_order
    set updated_at = now()
    where household_id = v_household and title_id = p_title_id;
  end if;
end;
$$;

comment on function public.set_episodes_watched(uuid, public.watch_scope, jsonb, boolean, boolean) is
  'Marks or unmarks the caller''s own watched episodes of a series in one list. Pending becomes watching; unmarking the last episode goes back to pending; p_finish also marks the title watched.';

revoke execute on function public.set_episodes_watched(uuid, public.watch_scope, jsonb, boolean, boolean) from public, anon;
grant execute on function public.set_episodes_watched(uuid, public.watch_scope, jsonb, boolean, boolean) to authenticated;
