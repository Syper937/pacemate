-- Pacemate: Freunde
-- Freundschaften zwischen Konten. Freunde sehen voneinander nur die angemeldeten,
-- anstehenden Läufe (Name, Datum, Strecke, Ort, Website) – keine anderen Daten.

create table public.friendships (
  id bigint generated always as identity primary key,
  requester uuid not null references auth.users(id) on delete cascade,
  addressee uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee on public.friendships (addressee);

alter table public.friendships enable row level security;
-- Lesen und Beenden nur für die beiden Beteiligten. Anlegen und Annehmen nur über die Funktionen unten.
create policy "eigene Freundschaften lesen" on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
create policy "eigene Freundschaften beenden" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (requester, addressee));

-- Anfrage per E-Mail senden. Hat die andere Person mich schon angefragt, gilt das als Annehmen.
create function public.friend_request(p_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  other uuid;
  row public.friendships;
begin
  if me is null then raise exception 'nicht angemeldet'; end if;
  select id into other from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if other is null then return 'unknown'; end if;
  if other = me then return 'self'; end if;
  select * into row from public.friendships
    where least(requester, addressee) = least(me, other) and greatest(requester, addressee) = greatest(me, other);
  if found then
    if row.status = 'pending' and row.addressee = me then
      update public.friendships set status = 'accepted' where id = row.id;
      return 'accepted';
    end if;
    return case when row.status = 'accepted' then 'friends' else 'pending' end;
  end if;
  insert into public.friendships (requester, addressee) values (me, other);
  return 'sent';
end $$;

-- Anfrage annehmen (nur die angefragte Person)
create function public.friend_accept(p_id bigint) returns boolean
language sql security definer set search_path = '' as $$
  with u as (
    update public.friendships set status = 'accepted'
    where id = p_id and addressee = auth.uid() and status = 'pending' returning 1)
  select exists (select 1 from u);
$$;

-- Meine Freunde und offenen Anfragen, mit E-Mail und Anzeigename der anderen Person
create function public.friend_list()
returns table (id bigint, friend_id uuid, email text, display_name text, status text, incoming boolean)
language sql stable security definer set search_path = '' as $$
  select f.id, u.id, u.email::text, nullif(trim(u.raw_user_meta_data->>'display_name'), ''), f.status, f.addressee = auth.uid()
  from public.friendships f
  join auth.users u on u.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee)
  order by f.status, f.created_at;
$$;

-- Angemeldete, anstehende Läufe meiner Freunde (nur diese Felder)
create function public.friend_races()
returns table (friend_id uuid, race_id text, name text, date text, distance text, city text, url text)
language sql stable security definer set search_path = '' as $$
  select d.user_id, substr(d.path, 7), d.data->>'name', d.data->>'date', d.data->>'distance', d.data->>'city', d.data->>'url'
  from public.friendships f
  join public.docs d on d.user_id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where f.status = 'accepted' and auth.uid() in (f.requester, f.addressee)
    and d.path like 'races/%'
    and d.data->>'registered' = 'true'
    and coalesce((d.data->>'sample')::boolean, false) = false
    and d.data->>'date' ~ '^\d{4}-\d{2}-\d{2}'
    and left(d.data->>'date', 10)::date >= current_date - 1
  order by d.data->>'date';
$$;

revoke all on function public.friend_request(text), public.friend_accept(bigint), public.friend_list(), public.friend_races() from public, anon;
grant execute on function public.friend_request(text), public.friend_accept(bigint), public.friend_list(), public.friend_races() to authenticated;
revoke insert, update on public.friendships from anon, authenticated;
