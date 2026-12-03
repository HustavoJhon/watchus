-- Búsqueda local por título original.
--
-- `titles.title` guarda el título traducido (TMDB se consulta en es-ES), así que
-- buscar «La casa de papel» encontraba la serie pero «Money Heist» o el título
-- original de una película asiática no. TMDB ya devuelve `original_title` /
-- `original_name` en la búsqueda y en el detalle, sin llamadas adicionales.
--
-- Migración ADITIVA y no destructiva:
--   * `original_title` es nullable: las filas existentes quedan intactas y se
--     completan solas la próxima vez que alguien añade ese título.
--   * `get_or_create_title` gana un parámetro opcional al final, con default
--     null. Las llamadas antiguas con 8 argumentos siguen resolviendo a la
--     misma función (no queda una sobrecarga ambigua: se reemplaza la anterior).
--   * El único dato de una fila existente que la RPC puede escribir es un
--     `original_title` que todavía estaba vacío. El resto de metadatos sigue sin
--     sobrescribirse (CT2b en 05_catalog_phase4.sql).
--
-- RLS: sin cambios. `titles` sigue siendo legible por `authenticated` y la RPC
-- sigue siendo `security definer` con `search_path = ''` y comprobación de
-- `auth.uid()`.

alter table public.titles
  add column original_title text;

alter table public.titles
  add constraint titles_original_title_length
  check (original_title is null or char_length(original_title) between 1 and 500);

comment on column public.titles.original_title is
  'Title in its original language as reported by TMDB (original_title / original_name). Used only for local search; null when unknown.';

drop function public.get_or_create_title(
  integer, public.media_type, text, integer, text, text, text, text[]
);

create function public.get_or_create_title(
  p_tmdb_id integer,
  p_media_type public.media_type,
  p_title text,
  p_year integer,
  p_overview text,
  p_poster_path text,
  p_backdrop_path text,
  p_genres text[],
  p_original_title text default null
)
returns public.titles
language plpgsql
security definer set search_path = ''
as $$
declare
  existing public.titles%rowtype;
  original text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  -- Blank or absurdly long values are treated as unknown instead of failing
  -- the whole add: the original title is a search aid, not required data.
  original := nullif(btrim(p_original_title), '');
  if original is not null and char_length(original) > 500 then
    original := null;
  end if;

  insert into public.titles (
    tmdb_id, media_type, title, year, overview, poster_path, backdrop_path,
    genres, original_title
  )
  values (
    p_tmdb_id, p_media_type, p_title, p_year, p_overview,
    p_poster_path, p_backdrop_path, p_genres, original
  )
  on conflict (tmdb_id, media_type) do update
    set original_title = excluded.original_title
    where public.titles.original_title is null
      and excluded.original_title is not null;

  select * into existing
  from public.titles
  where tmdb_id = p_tmdb_id and media_type = p_media_type;

  if existing.id is null then
    raise exception 'Could not create title.';
  end if;

  return existing;
end;
$$;

comment on function public.get_or_create_title(integer, public.media_type, text, integer, text, text, text, text[], text) is
  'Returns the single local row for a TMDB title, creating it with minimal metadata if it does not exist. Race-safe via the titles unique constraint. Only fills original_title on an existing row when it was still null.';

revoke execute on function public.get_or_create_title(integer, public.media_type, text, integer, text, text, text, text[], text) from public, anon;
grant execute on function public.get_or_create_title(integer, public.media_type, text, integer, text, text, text, text[], text) to authenticated;
