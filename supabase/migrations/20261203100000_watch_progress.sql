-- Fase 13: Hogar y Para mí con estado por lista (watch_progress).
--
-- Hasta ahora cada usuario tenía UN estado y UN ámbito por título en
-- user_title_state, y las colas eran solo de pendientes. Eso impedía:
--   * tener el mismo título en Hogar y en Para mí con estados independientes;
--   * que «Viendo» siguiera en la cola;
--   * que un título del hogar siguiera activo mientras la pareja no lo terminara.
--
-- Modelo nuevo (docs/lists-and-progress.md):
--   * watch_progress: una fila por usuario, título y lista (scope). PK
--     (user_id, title_id, scope): nunca se duplica nada y titles no se toca.
--   * Para mí: el título está en la cola mientras mi fila 'personal' no es
--     'watched'.
--   * Hogar: al añadir se crea una fila 'shared' por miembro; el título está en
--     la cola mientras ALGÚN miembro tenga su fila 'shared' sin terminar.
--   * Las colas (household_watchlist_order / personal_watchlist_order) siguen
--     siendo una proyección exacta, ahora de watch_progress.
--   * user_title_state.watch_status pasa a ser un resumen mantenido por la BD
--     (estadísticas, «visto por ambos», historial).
--
-- Migración aditiva: no borra filas. Cada estado existente se convierte en su
-- participación; las posiciones actuales de las colas se conservan y lo que
-- ahora pasa a estar activo («Viendo») se añade al final.

-- ============================================================
-- 1. Tabla
-- ============================================================
create table public.watch_progress (
  user_id      uuid not null references public.profiles (id) on delete cascade,
  title_id     uuid not null references public.titles (id) on delete cascade,
  scope        public.watch_scope not null,
  status       public.watch_status not null default 'watchlist',
  started_at   timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, title_id, scope),
  constraint watch_progress_watched_has_date
    check (status <> 'watched' or completed_at is not null)
);

comment on table public.watch_progress is
  'One member''s participation in one list (shared = Hogar, personal = Para mí) for a title: status and dates. The queues are a projection of the active rows.';
comment on column public.watch_progress.completed_at is
  'Last time this member finished the title in this list. Kept when the title is queued again (history); cleared only by undoing the completion.';

create index watch_progress_title_idx
  on public.watch_progress (title_id, scope);
create index watch_progress_active_idx
  on public.watch_progress (user_id, scope) where status <> 'watched';

create trigger watch_progress_set_updated_at
  before update on public.watch_progress
  for each row execute procedure public.set_updated_at();

alter table public.watch_progress enable row level security;

-- Lectura: lo propio siempre; de la pareja, solo su participación en Hogar.
-- Para mí es invisible para la pareja. Sin políticas de escritura: todo pasa
-- por las RPCs de abajo, que validan auth.uid().
create policy "watch_progress_select_own_or_shared"
  on public.watch_progress
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (scope = 'shared' and user_id in (select private.my_watch_partners()))
  );

revoke all on table public.watch_progress from anon, authenticated;
grant select on table public.watch_progress to authenticated;

-- ============================================================
-- 2. Backfill (antes de crear los triggers)
-- ============================================================
-- 2a. Cada estado existente es la participación en su lista.
insert into public.watch_progress
  (user_id, title_id, scope, status, started_at, completed_at, created_at, updated_at)
select
  s.user_id,
  s.title_id,
  s.watch_scope,
  s.watch_status,
  case when s.watch_status = 'watching' then s.updated_at end,
  case when s.watch_status = 'watched' then
    coalesce(
      case when s.watched_at = s.updated_at::date then s.updated_at end,
      (s.watched_at + time '12:00') at time zone 'UTC',
      s.updated_at
    )
  end,
  s.created_at,
  s.updated_at
from public.user_title_state s
where s.watch_status is not null
on conflict (user_id, title_id, scope) do nothing;

-- 2b. «Viendo» ahora sigue en la cola: se añade al final de la del hogar, en el
-- orden en que se empezó. Las posiciones existentes no cambian.
insert into public.household_watchlist_order (household_id, title_id, position)
select active.household_id, active.title_id, active.next_position
from (
  select
    p.household_id,
    wp.title_id,
    coalesce(
      (select max(w.position) from public.household_watchlist_order w
       where w.household_id = p.household_id),
      0
    ) + row_number() over (
      partition by p.household_id order by min(wp.started_at), wp.title_id
    ) as next_position
  from public.watch_progress wp
  join public.profiles p on p.id = wp.user_id
  where wp.scope = 'shared'
    and wp.status <> 'watched'
    and p.household_id is not null
    and not exists (
      select 1 from public.household_watchlist_order w
      where w.household_id = p.household_id and w.title_id = wp.title_id
    )
  group by p.household_id, wp.title_id
) active;

-- 2c. Cada título de la cola del hogar tiene una participación por miembro. Quien
-- no tenía fila compartida queda pendiente, salvo que ya lo hubiera visto.
insert into public.watch_progress (user_id, title_id, scope, status, completed_at, created_at)
select
  p.id,
  w.title_id,
  'shared',
  case when s.watch_status = 'watched' then 'watched'::public.watch_status
       else 'watchlist'::public.watch_status end,
  case when s.watch_status = 'watched' then
    coalesce((s.watched_at + time '12:00') at time zone 'UTC', s.updated_at)
  end,
  w.created_at
from public.household_watchlist_order w
join public.profiles p on p.household_id = w.household_id
left join public.user_title_state s on s.user_id = p.id and s.title_id = w.title_id
on conflict (user_id, title_id, scope) do nothing;

-- 2d. Lo mismo para Para mí.
insert into public.personal_watchlist_order (user_id, title_id, position)
select active.user_id, active.title_id, active.next_position
from (
  select
    wp.user_id,
    wp.title_id,
    coalesce(
      (select max(w.position) from public.personal_watchlist_order w
       where w.user_id = wp.user_id),
      0
    ) + row_number() over (
      partition by wp.user_id order by wp.started_at, wp.title_id
    ) as next_position
  from public.watch_progress wp
  where wp.scope = 'personal'
    and wp.status <> 'watched'
    and not exists (
      select 1 from public.personal_watchlist_order w
      where w.user_id = wp.user_id and w.title_id = wp.title_id
    )
) active;

-- ============================================================
-- 3. Mantenimiento de las colas
-- ============================================================
-- Las escrituras que la BD hace por su cuenta sobre user_title_state (el
-- resumen) no deben volver a interpretarse como acciones del usuario. Se marcan
-- con un ajuste local a la transacción.
create or replace function private.internal_write(p_on boolean)
returns text
language sql
as $$
  select set_config('watchus.internal', case when p_on then 'on' else '' end, true);
$$;

create or replace function private.is_internal_write()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('watchus.internal', true), '') = 'on';
$$;

create or replace function private.sync_personal_queue(p_user uuid, p_title uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_active boolean;
  v_in boolean;
begin
  perform pg_advisory_xact_lock(
    hashtext('watchus_personal_watchlist:' || p_user::text)
  );

  v_active := exists (
    select 1 from public.watch_progress
    where user_id = p_user and title_id = p_title
      and scope = 'personal' and status <> 'watched'
  );
  v_in := exists (
    select 1 from public.personal_watchlist_order
    where user_id = p_user and title_id = p_title
  );

  if v_active and not v_in then
    insert into public.personal_watchlist_order (user_id, title_id, position)
    values (
      p_user,
      p_title,
      (select coalesce(max(position), 0) + 1
       from public.personal_watchlist_order where user_id = p_user)
    );
  elsif not v_active and v_in then
    delete from public.personal_watchlist_order
    where user_id = p_user and title_id = p_title;

    perform private.renumber_personal_watchlist(
      p_user,
      (select coalesce(array_agg(title_id order by position), '{}'::uuid[])
       from public.personal_watchlist_order where user_id = p_user)
    );
  end if;
end;
$$;

create or replace function private.sync_household_queue(p_household uuid, p_title uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_active boolean;
  v_in boolean;
begin
  perform pg_advisory_xact_lock(
    hashtext('watchus_watchlist:' || p_household::text)
  );

  v_active := exists (
    select 1
    from public.watch_progress wp
    join public.profiles p on p.id = wp.user_id
    where p.household_id = p_household
      and wp.title_id = p_title
      and wp.scope = 'shared'
      and wp.status <> 'watched'
  );
  v_in := exists (
    select 1 from public.household_watchlist_order
    where household_id = p_household and title_id = p_title
  );

  if v_active and not v_in then
    insert into public.household_watchlist_order (household_id, title_id, position)
    values (
      p_household,
      p_title,
      (select coalesce(max(position), 0) + 1
       from public.household_watchlist_order where household_id = p_household)
    );
  elsif not v_active and v_in then
    delete from public.household_watchlist_order
    where household_id = p_household and title_id = p_title;

    perform private.renumber_watchlist_order(
      p_household,
      (select coalesce(array_agg(title_id order by position), '{}'::uuid[])
       from public.household_watchlist_order where household_id = p_household)
    );
  elsif v_in then
    -- Sigue en la cola pero cambió el estado de un miembro: tocar la fila hace
    -- que Realtime (publicado y filtrado por hogar) avise a la pareja, sin
    -- publicar watch_progress.
    update public.household_watchlist_order
    set updated_at = now()
    where household_id = p_household and title_id = p_title;
  end if;
end;
$$;

-- Resumen en user_title_state para estadísticas, «visto por ambos» e historial:
--   * 'watched' si alguna vez lo terminó (en cualquier lista);
--   * si no, el estado de su lista relevante (Hogar si participa en ella, si no
--     Para mí), para no exponer en la fila visible el estado de la privada;
--   * sin participaciones: sin estado.
-- Solo actualiza filas existentes: participar en Hogar porque la pareja lo
-- añadió no mete el título en «mi catálogo».
create or replace function private.sync_title_state_summary(p_user uuid, p_title uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_any boolean;
  v_has_shared boolean;
  v_last_completed timestamptz;
  v_scope public.watch_scope;
  v_status public.watch_status;
begin
  select count(*) > 0, coalesce(bool_or(scope = 'shared'), false), max(completed_at)
  into v_any, v_has_shared, v_last_completed
  from public.watch_progress
  where user_id = p_user and title_id = p_title;

  if v_any then
    v_scope := case when v_has_shared then 'shared' else 'personal' end;
    if v_last_completed is not null then
      v_status := 'watched';
    else
      select case when bool_or(status = 'watching') then 'watching'
                  else 'watchlist' end::public.watch_status
      into v_status
      from public.watch_progress
      where user_id = p_user and title_id = p_title and scope = v_scope;
    end if;
  end if;

  perform private.internal_write(true);
  update public.user_title_state s
  set watch_status = v_status,
      watch_scope = coalesce(v_scope, s.watch_scope),
      watched_at = case when v_status = 'watched'
                        then (v_last_completed at time zone 'UTC')::date end
  where s.user_id = p_user
    and s.title_id = p_title
    and (s.watch_status, s.watch_scope, s.watched_at) is distinct from (
      v_status,
      coalesce(v_scope, s.watch_scope),
      case when v_status = 'watched'
           then (v_last_completed at time zone 'UTC')::date end
    );
  perform private.internal_write(false);
end;
$$;

create or replace function private.on_watch_progress_change()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  r record;
  v_household uuid;
begin
  if tg_op = 'DELETE' then
    r := old;
  else
    r := new;
  end if;

  if r.scope = 'personal' then
    perform private.sync_personal_queue(r.user_id, r.title_id);
  else
    select household_id into v_household
    from public.profiles where id = r.user_id;
    if v_household is not null then
      perform private.sync_household_queue(v_household, r.title_id);
    end if;
  end if;

  perform private.sync_title_state_summary(r.user_id, r.title_id);
  return null;
end;
$$;

create trigger watch_progress_sync
  after insert or delete or update of status, completed_at
  on public.watch_progress
  for each row execute procedure private.on_watch_progress_change();

-- ============================================================
-- 4. Operaciones internas reutilizadas por RPCs y compatibilidad
-- ============================================================
-- Pone a un miembro pendiente en una lista. Si ya lo había terminado en ella,
-- es un nuevo visionado: vuelve a pendiente y conserva completed_at.
create or replace function private.enqueue_participation(
  p_user uuid, p_title uuid, p_scope public.watch_scope
)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.watch_progress (user_id, title_id, scope, status)
  values (p_user, p_title, p_scope, 'watchlist')
  on conflict (user_id, title_id, scope) do update
    set status = 'watchlist', started_at = null
    where public.watch_progress.status = 'watched';
end;
$$;

-- Añade un título a una lista en nombre de p_user (siempre el llamante).
-- Hogar: si el título no estaba en la cola, todos los miembros pasan a
-- participar; a la pareja solo se le crea la fila si no tenía ninguna, nunca se
-- le reinicia algo que ya terminó.
create or replace function private.add_to_list(
  p_user uuid, p_title uuid, p_scope public.watch_scope
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_household uuid;
begin
  if p_scope = 'personal' then
    perform private.enqueue_participation(p_user, p_title, 'personal');
    return;
  end if;

  select household_id into v_household from public.profiles where id = p_user;
  if v_household is null then
    raise exception 'You do not belong to a household.'
      using errcode = 'no_data_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('watchus_watchlist:' || v_household::text)
  );

  perform private.enqueue_participation(p_user, p_title, 'shared');

  insert into public.watch_progress (user_id, title_id, scope, status)
  select p.id, p_title, 'shared', 'watchlist'
  from public.profiles p
  where p.household_id = v_household and p.id <> p_user
  on conflict (user_id, title_id, scope) do nothing;
end;
$$;

-- Una participación «automática» es la pendiente que alguien recibió porque su
-- pareja añadió el título a Hogar y que nunca tocó (no tiene fila propia en
-- user_title_state). Si ya nadie del hogar sostiene el título de verdad (con su
-- propia fila y sin terminarlo), esas participaciones sobran y se quitan, para
-- que el título no se quede en Hogar solo por inercia.
create or replace function private.drop_unsupported_participations(
  p_household uuid, p_title uuid
)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  if p_household is null then
    return;
  end if;

  if exists (
    select 1
    from public.watch_progress wp
    join public.profiles p on p.id = wp.user_id
    join public.user_title_state s
      on s.user_id = wp.user_id and s.title_id = wp.title_id
    where p.household_id = p_household
      and wp.title_id = p_title
      and wp.scope = 'shared'
      and wp.status <> 'watched'
  ) then
    return;
  end if;

  delete from public.watch_progress wp
  using public.profiles p
  where p.id = wp.user_id
    and p.household_id = p_household
    and wp.title_id = p_title
    and wp.scope = 'shared'
    and wp.status = 'watchlist'
    and not exists (
      select 1 from public.user_title_state s
      where s.user_id = wp.user_id and s.title_id = wp.title_id
    );
end;
$$;

-- Cambia el estado de la participación de p_user (el llamante) en una lista.
create or replace function private.set_participation_status(
  p_user uuid,
  p_title uuid,
  p_scope public.watch_scope,
  p_status public.watch_status,
  p_completed_at timestamptz,
  p_clear_completion boolean
)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.watch_progress
    (user_id, title_id, scope, status, started_at, completed_at)
  values (
    p_user, p_title, p_scope, p_status,
    case when p_status <> 'watchlist' then now() end,
    case when p_status = 'watched' then coalesce(p_completed_at, now()) end
  )
  on conflict (user_id, title_id, scope) do update
    set status = excluded.status,
        started_at = case
          when excluded.status = 'watchlist' then null
          else coalesce(public.watch_progress.started_at, now())
        end,
        completed_at = case
          when excluded.status = 'watched' then excluded.completed_at
          when p_clear_completion then null
          else public.watch_progress.completed_at
        end;
end;
$$;

revoke execute on function private.internal_write(boolean) from public;
revoke execute on function private.is_internal_write() from public;
revoke execute on function private.sync_personal_queue(uuid, uuid) from public;
revoke execute on function private.sync_household_queue(uuid, uuid) from public;
revoke execute on function private.sync_title_state_summary(uuid, uuid) from public;
revoke execute on function private.enqueue_participation(uuid, uuid, public.watch_scope) from public;
revoke execute on function private.add_to_list(uuid, uuid, public.watch_scope) from public;
revoke execute on function private.drop_unsupported_participations(uuid, uuid) from public;
revoke execute on function private.set_participation_status(uuid, uuid, public.watch_scope, public.watch_status, timestamptz, boolean) from public;

-- ============================================================
-- 5. RPCs
-- ============================================================
create or replace function private.require_caller()
returns uuid
language plpgsql
stable
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'Not authenticated';
  end if;
  return caller;
end;
$$;

revoke execute on function private.require_caller() from public;
grant execute on function private.require_caller() to authenticated;

-- Garantiza la fila «mi relación con el título» (nota, favorito, catálogo).
create or replace function private.ensure_title_state(p_user uuid, p_title uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.titles where id = p_title) then
    raise exception 'Title not found.' using errcode = 'no_data_found';
  end if;
  perform private.internal_write(true);
  insert into public.user_title_state (user_id, title_id)
  values (p_user, p_title)
  on conflict (user_id, title_id) do nothing;
  perform private.internal_write(false);
end;
$$;

revoke execute on function private.ensure_title_state(uuid, uuid) from public;

create or replace function public.add_title_to_list(
  p_title_id uuid,
  p_scope public.watch_scope
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
begin
  perform private.ensure_title_state(caller, p_title_id);
  perform private.add_to_list(caller, p_title_id, p_scope);
  -- El resumen se calculó antes de existir la fila si era nueva.
  perform private.sync_title_state_summary(caller, p_title_id);
end;
$$;

comment on function public.add_title_to_list(uuid, public.watch_scope) is
  'Adds a title to the end of Hogar (shared, every member takes part) or Para mí (personal). Re-adding a finished title starts a new viewing; history is kept.';

create or replace function public.set_title_status(
  p_title_id uuid,
  p_scope public.watch_scope,
  p_status public.watch_status,
  p_completed_on date default null,
  p_clear_completion boolean default false
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
  v_household uuid;
  v_completed_at timestamptz;
begin
  if p_status is null then
    raise exception 'A status is required.' using errcode = 'check_violation';
  end if;

  if p_scope = 'shared' then
    select household_id into v_household from public.profiles where id = caller;
    if v_household is null then
      raise exception 'You do not belong to a household.'
        using errcode = 'no_data_found';
    end if;
  end if;

  if p_completed_on is not null then
    if p_status <> 'watched' then
      raise exception 'A completion date only applies to watched titles.'
        using errcode = 'check_violation';
    end if;
    if p_completed_on > current_date + 1 or p_completed_on < date '1900-01-01' then
      raise exception 'The completion date is out of range.'
        using errcode = 'check_violation';
    end if;
    -- Hoy: la hora real. Otro día: mediodía UTC, que cae en esa fecha en
    -- cualquier zona horaria de América y Europa.
    v_completed_at := case when p_completed_on = current_date then now()
                           else (p_completed_on + time '12:00') at time zone 'UTC' end;
  end if;

  perform private.ensure_title_state(caller, p_title_id);
  perform private.set_participation_status(
    caller, p_title_id, p_scope, p_status, v_completed_at, p_clear_completion
  );
  perform private.sync_title_state_summary(caller, p_title_id);
end;
$$;

comment on function public.set_title_status(uuid, public.watch_scope, public.watch_status, date, boolean) is
  'Sets the caller''s own status for a title in one list. Never touches the partner''s participation. Watched leaves Para mí; Hogar keeps the title while another member has not finished it.';

create or replace function public.remove_title_from_list(
  p_title_id uuid,
  p_scope public.watch_scope
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
  v_household uuid;
begin
  if p_scope = 'personal' then
    delete from public.watch_progress
    where user_id = caller and title_id = p_title_id
      and scope = 'personal' and status <> 'watched';
    if not found then
      raise exception 'The title is not in this list.'
        using errcode = 'check_violation';
    end if;
    return;
  end if;

  select household_id into v_household from public.profiles where id = caller;
  if v_household is null then
    raise exception 'You do not belong to a household.'
      using errcode = 'no_data_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('watchus_watchlist:' || v_household::text)
  );

  if not exists (
    select 1 from public.household_watchlist_order
    where household_id = v_household and title_id = p_title_id
  ) then
    raise exception 'The title is not in this list.'
      using errcode = 'check_violation';
  end if;

  -- La cola es de los dos, pero el progreso de cada uno es suyo: si la pareja
  -- ya empezó a verlo, quitarlo borraría su avance.
  if exists (
    select 1
    from public.watch_progress wp
    join public.profiles p on p.id = wp.user_id
    where p.household_id = v_household
      and wp.title_id = p_title_id
      and wp.scope = 'shared'
      and wp.status = 'watching'
      and wp.user_id <> caller
  ) then
    raise exception 'Your partner already started watching this title.'
      using errcode = 'check_violation';
  end if;

  delete from public.watch_progress wp
  using public.profiles p
  where p.id = wp.user_id
    and p.household_id = v_household
    and wp.title_id = p_title_id
    and wp.scope = 'shared'
    and wp.status <> 'watched';
end;
$$;

comment on function public.remove_title_from_list(uuid, public.watch_scope) is
  'Takes a title out of Para mí (the caller''s participation) or out of Hogar (every unfinished participation, refused if the partner already started it). Finished participations stay as history.';

-- Reordenar: la cola es la proyección de las participaciones activas, así que
-- se valida contra la propia tabla de orden, bajo el mismo lock que la mantiene.
create or replace function public.reorder_household_watchlist(p_ordered_title_ids uuid[])
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
  caller_household uuid;
  n integer;
begin
  select household_id into caller_household
  from public.profiles where id = caller;
  if caller_household is null then
    raise exception 'You do not belong to a household.'
      using errcode = 'no_data_found';
  end if;

  n := coalesce(array_length(p_ordered_title_ids, 1), 0);

  perform pg_advisory_xact_lock(
    hashtext('watchus_watchlist:' || caller_household::text)
  );

  if exists (
    select 1 from unnest(p_ordered_title_ids) t (id)
    group by t.id having count(*) > 1
  ) then
    raise exception 'The reordered list contains duplicate titles.'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from unnest(p_ordered_title_ids) t (id)
    where not exists (
      select 1 from public.household_watchlist_order w
      where w.household_id = caller_household and w.title_id = t.id
    )
  ) then
    raise exception 'Cannot reorder titles that are not pending in your watchlist.'
      using errcode = 'check_violation';
  end if;

  if n <> (select count(*) from public.household_watchlist_order
           where household_id = caller_household) then
    raise exception 'The reorder must include the whole pending watchlist.'
      using errcode = 'check_violation';
  end if;

  perform private.renumber_watchlist_order(caller_household, p_ordered_title_ids);
end;
$$;

create or replace function public.reorder_personal_watchlist(p_ordered_title_ids uuid[])
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
  n integer;
begin
  n := coalesce(array_length(p_ordered_title_ids, 1), 0);

  perform pg_advisory_xact_lock(
    hashtext('watchus_personal_watchlist:' || caller::text)
  );

  if exists (
    select 1 from unnest(p_ordered_title_ids) t (id)
    group by t.id having count(*) > 1
  ) then
    raise exception 'The reordered list contains duplicate titles.'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from unnest(p_ordered_title_ids) t (id)
    where not exists (
      select 1 from public.personal_watchlist_order w
      where w.user_id = caller and w.title_id = t.id
    )
  ) then
    raise exception 'Cannot reorder titles that are not pending in your personal list.'
      using errcode = 'check_violation';
  end if;

  if n <> (select count(*) from public.personal_watchlist_order
           where user_id = caller) then
    raise exception 'The reorder must include the whole pending watchlist.'
      using errcode = 'check_violation';
  end if;

  perform private.renumber_personal_watchlist(caller, p_ordered_title_ids);
end;
$$;

-- Quitar del catálogo: además de lo propio, las participaciones propias. El
-- título solo se borra si nadie lo referencia (tampoco una participación de la
-- pareja en Hogar).
create or replace function public.remove_title_from_catalog(p_title_id uuid)
returns boolean
language plpgsql
security definer set search_path = ''
as $$
declare
  caller uuid := private.require_caller();
begin
  if not exists (
    select 1 from public.user_title_state
    where title_id = p_title_id and user_id = caller
  ) then
    raise exception 'The title is not in your catalog.'
      using errcode = 'check_violation';
  end if;

  delete from public.watch_progress
  where title_id = p_title_id and user_id = caller;

  delete from public.user_title_state
  where title_id = p_title_id and user_id = caller;

  -- La participación pendiente que la pareja recibió solo porque el llamante lo
  -- añadió a Hogar se va con él, salvo que la pareja lo sostenga de verdad.
  perform private.drop_unsupported_participations(
    (select household_id from public.profiles where id = caller), p_title_id
  );

  delete from public.reviews
  where title_id = p_title_id and user_id = caller;

  delete from public.episode_ratings
  where title_id = p_title_id and user_id = caller;

  delete from public.titles t
  where t.id = p_title_id
    and not exists (select 1 from public.user_title_state s where s.title_id = t.id)
    and not exists (select 1 from public.reviews r where r.title_id = t.id)
    and not exists (select 1 from public.episode_ratings e where e.title_id = t.id)
    and not exists (select 1 from public.watch_progress wp where wp.title_id = t.id);

  return found;
end;
$$;

revoke execute on function public.add_title_to_list(uuid, public.watch_scope) from public, anon;
revoke execute on function public.set_title_status(uuid, public.watch_scope, public.watch_status, date, boolean) from public, anon;
revoke execute on function public.remove_title_from_list(uuid, public.watch_scope) from public, anon;
revoke execute on function public.reorder_household_watchlist(uuid[]) from public, anon;
revoke execute on function public.reorder_personal_watchlist(uuid[]) from public, anon;
revoke execute on function public.remove_title_from_catalog(uuid) from public, anon;
grant execute on function public.add_title_to_list(uuid, public.watch_scope) to authenticated;
grant execute on function public.set_title_status(uuid, public.watch_scope, public.watch_status, date, boolean) to authenticated;
grant execute on function public.remove_title_from_list(uuid, public.watch_scope) to authenticated;
grant execute on function public.reorder_household_watchlist(uuid[]) to authenticated;
grant execute on function public.reorder_personal_watchlist(uuid[]) to authenticated;
grant execute on function public.remove_title_from_catalog(uuid) to authenticated;

-- ============================================================
-- 6. Cambios de hogar
-- ============================================================
create or replace function public.sync_watchlist_order_on_household_change()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.household_id is not distinct from old.household_id then
    return new;
  end if;

  -- Las participaciones automáticas (ver drop_unsupported_participations)
  -- pertenecen a los planes del hogar, no a la persona.
  if old.household_id is not null then
    perform pg_advisory_xact_lock(
      hashtext('watchus_watchlist:' || old.household_id::text)
    );

    -- Quien se va no se lleva las automáticas.
    delete from public.watch_progress wp
    where wp.user_id = new.id
      and wp.scope = 'shared'
      and wp.status = 'watchlist'
      and not exists (
        select 1 from public.user_title_state s
        where s.user_id = wp.user_id and s.title_id = wp.title_id
      );

    -- Y lo que solo sostenía quien se va deja de estar en los planes de los
    -- que se quedan.
    perform private.drop_unsupported_participations(old.household_id, w.title_id)
    from public.household_watchlist_order w
    where w.household_id = old.household_id;

    delete from public.household_watchlist_order w
    where w.household_id = old.household_id
      and not exists (
        select 1
        from public.watch_progress wp
        join public.profiles p on p.id = wp.user_id
        where p.household_id = old.household_id
          and wp.title_id = w.title_id
          and wp.scope = 'shared'
          and wp.status <> 'watched'
      );

    perform private.renumber_watchlist_order(
      old.household_id,
      (select coalesce(array_agg(title_id order by position), '{}'::uuid[])
       from public.household_watchlist_order where household_id = old.household_id)
    );
  end if;

  if new.household_id is not null then
    perform pg_advisory_xact_lock(
      hashtext('watchus_watchlist:' || new.household_id::text)
    );

    -- Lo que quien llega tenía activo en Hogar entra al final.
    insert into public.household_watchlist_order (household_id, title_id, position)
    select new.household_id, mine.title_id, mine.next_position
    from (
      select
        wp.title_id,
        coalesce(
          (select max(w.position) from public.household_watchlist_order w
           where w.household_id = new.household_id),
          0
        ) + row_number() over (order by wp.created_at, wp.title_id) as next_position
      from public.watch_progress wp
      where wp.user_id = new.id
        and wp.scope = 'shared'
        and wp.status <> 'watched'
        and not exists (
          select 1 from public.household_watchlist_order w
          where w.household_id = new.household_id and w.title_id = wp.title_id
        )
    ) mine
    on conflict (household_id, title_id) do nothing;

    -- Y todos los miembros participan, pendientes, en lo que el hogar planea
    -- ver: quien llega en lo que ya había, los demás en lo que trae.
    insert into public.watch_progress (user_id, title_id, scope, status)
    select p.id, w.title_id, 'shared', 'watchlist'
    from public.household_watchlist_order w
    join public.profiles p on p.household_id = w.household_id
    where w.household_id = new.household_id
    on conflict (user_id, title_id, scope) do nothing;
  end if;

  return new;
end;
$$;

-- ============================================================
-- 7. Compatibilidad con escrituras directas sobre user_title_state
-- ============================================================
-- Un frontend anterior a esta migración escribe watch_status/watch_scope
-- directamente. Se traduce a participaciones con el contrato antiguo (salir de
-- «Visto» borra la fecha; «Sin estado» lo saca de todo) para que sus colas sigan
-- siendo coherentes mientras se despliega el nuevo cliente. RLS ya garantiza que
-- la fila es del llamante. El cliente nuevo usa las RPCs, que sí conservan el
-- historial al volver a ver algo.
create or replace function private.user_title_state_compat()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if private.is_internal_write() then
    return null;
  end if;

  if tg_op = 'DELETE' then
    delete from public.watch_progress
    where user_id = old.user_id and title_id = old.title_id;
    perform private.drop_unsupported_participations(
      (select household_id from public.profiles where id = old.user_id),
      old.title_id
    );
    return null;
  end if;

  if tg_op = 'UPDATE'
     and new.watch_status is not distinct from old.watch_status
     and new.watch_scope = old.watch_scope then
    return null;
  end if;

  if new.watch_status = 'watchlist' then
    if tg_op = 'UPDATE' and old.watch_status = 'watchlist'
       and old.watch_scope <> new.watch_scope then
      delete from public.watch_progress
      where user_id = new.user_id and title_id = new.title_id
        and scope = old.watch_scope and status = 'watchlist';
      if old.watch_scope = 'shared' then
        perform private.drop_unsupported_participations(
          (select household_id from public.profiles where id = new.user_id),
          new.title_id
        );
      end if;
    end if;
    perform private.add_to_list(new.user_id, new.title_id, new.watch_scope);
    update public.watch_progress
    set completed_at = null
    where user_id = new.user_id and title_id = new.title_id
      and status <> 'watched' and completed_at is not null;
  elsif new.watch_status = 'watching' then
    perform private.set_participation_status(
      new.user_id, new.title_id, new.watch_scope, 'watching', null, true
    );
  elsif new.watch_status = 'watched' then
    update public.watch_progress
    set status = 'watched',
        completed_at = coalesce(
          (new.watched_at + time '12:00') at time zone 'UTC', now()
        )
    where user_id = new.user_id and title_id = new.title_id
      and status <> 'watched';
    if not found and not exists (
      select 1 from public.watch_progress
      where user_id = new.user_id and title_id = new.title_id
    ) then
      perform private.set_participation_status(
        new.user_id, new.title_id, new.watch_scope, 'watched',
        (new.watched_at + time '12:00') at time zone 'UTC', false
      );
    end if;
  elsif tg_op = 'UPDATE' then
    -- «Sin estado»: fuera de las colas y sin historial, como antes.
    delete from public.watch_progress
    where user_id = new.user_id and title_id = new.title_id;
    perform private.drop_unsupported_participations(
      (select household_id from public.profiles where id = new.user_id),
      new.title_id
    );
  end if;

  return null;
end;
$$;

revoke execute on function private.user_title_state_compat() from public;

drop trigger if exists user_title_state_sync_watchlist_order
  on public.user_title_state;
drop function if exists public.sync_watchlist_order_entry();
drop function if exists public.ensure_watchlist_order_entry();

create trigger user_title_state_compat
  after insert or delete or update of watch_status, watch_scope
  on public.user_title_state
  for each row execute procedure private.user_title_state_compat();

-- ============================================================
-- 8. Privacidad
-- ============================================================
-- «Viendo» en Para mí ahora sigue en la cola privada: la pareja deja de ver
-- cualquier fila de ámbito personal que no esté terminada (antes solo se
-- ocultaban las pendientes). Lo terminado sigue siendo historial visible.
create or replace function private.is_private_title(p_user uuid, p_title uuid)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.user_title_state
    where user_id = p_user and title_id = p_title
      and watch_scope = 'personal'
      and watch_status is distinct from 'watched'
  );
$$;

revoke execute on function private.is_private_title(uuid, uuid) from public;
grant execute on function private.is_private_title(uuid, uuid) to authenticated;

drop policy if exists "user_title_state_select_self_or_household"
  on public.user_title_state;

create policy "user_title_state_select_self_or_household"
  on public.user_title_state
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      user_id in (select private.my_watch_partners())
      and (watch_scope <> 'personal' or watch_status = 'watched')
    )
  );

-- Las notas por episodio y las reseñas de un título que la pareja tiene solo
-- en su lista privada delatarían esa lista: se ocultan igual.
drop policy if exists "episode_ratings_select_self_or_household"
  on public.episode_ratings;

create policy "episode_ratings_select_self_or_household"
  on public.episode_ratings
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      user_id in (select private.my_watch_partners())
      and not private.is_private_title(user_id, title_id)
    )
  );

drop policy if exists "reviews_select_self_or_household" on public.reviews;

create policy "reviews_select_self_or_household"
  on public.reviews
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      user_id in (select private.my_watch_partners())
      and not private.is_private_title(user_id, title_id)
    )
  );
