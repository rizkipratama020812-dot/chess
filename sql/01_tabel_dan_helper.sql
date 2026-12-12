-- =====================================================================
--  CHESS (Amazon Chess) — skema Supabase
--  Jalankan SELURUH file ini sekali di: Supabase Dashboard → SQL Editor → New query → Run.
--  Aman dijalankan ulang (idempotent).
--
--  Keamanan: tabel TIDAK bisa dibaca/ditulis langsung dari browser (RLS aktif tanpa policy).
--  Semua akses lewat fungsi RPC "security definer" di bawah. Hanya anon/publishable key
--  yang dipakai di frontend — tidak ada service_role key di sisi klien.
-- =====================================================================

create table if not exists public.chess_players (
id            text primary key check (char_length(id) between 8 and 64),
name          text not null default 'Pemain',
avatar        int  not null default 1,
elo           int  not null default 1200,
ranked_games  int  not null default 0,
wins          int  not null default 0,
losses        int  not null default 0,
draws         int  not null default 0,
casual_games  int  not null default 0,
created_at    timestamptz not null default now(),
updated_at    timestamptz not null default now()
);

create table if not exists public.chess_rooms (
code          text primary key,
secret        text not null,
mode          text not null check (mode in ('private','ranked','casual')),
tc_min        int  not null default 10,
tc_inc        int  not null default 0,
variant       text not null default 'amazon',
host_id       text not null,
host_color    text not null default 'random',
guest_id      text,
white_id      text,
black_id      text,
status        text not null default 'waiting' check (status in ('waiting','playing','finished')),
game_no       int  not null default 1,
moves         text not null default '',
w_ms          bigint not null default 600000,
b_ms          bigint not null default 600000,
result        text,
reason        text,
w_delta       int,
b_delta       int,
claim_by      text,
claim_result  text,
claim_at      timestamptz,
rematch_by    text,
created_at    timestamptz not null default now(),
updated_at    timestamptz not null default now()
);

create table if not exists public.chess_queue (
player_id   text primary key,
mode        text not null,
tc          text not null,
elo         int  not null,
room_code   text,
created_at  timestamptz not null default now(),
seen_at     timestamptz not null default now()
);

create index if not exists chess_players_elo_idx on public.chess_players (elo desc, wins desc);
alter table public.chess_rooms add column if not exists variant text not null default 'amazon';

create index if not exists chess_rooms_updated_idx on public.chess_rooms (updated_at);

alter table public.chess_players enable row level security;
alter table public.chess_rooms   enable row level security;
alter table public.chess_queue   enable row level security;
revoke all on public.chess_players, public.chess_rooms, public.chess_queue from anon, authenticated;

-- ---------------------------------------------------------------------
--  Helper internal
-- ---------------------------------------------------------------------
create or replace function public.chess__pub(p chess_players) returns json
language sql immutable as $$
select json_build_object('name', p.name, 'avatar', p.avatar, 'elo', p.elo)
$$;

create or replace function public.chess__view(r chess_rooms, p_id text) returns json
language plpgsql stable set search_path = public as $$
declare
wp chess_players; bp chess_players; me text; opp_id text;
begin
if r.white_id is not null then select * into wp from chess_players where id = r.white_id; end if;
if r.black_id is not null then select * into bp from chess_players where id = r.black_id; end if;
if r.white_id is null then
me := case when r.host_id = p_id and r.host_color in ('white','black') then substr(r.host_color,1,1) else null end;
select * into wp from chess_players where id = r.host_id; bp := null;
if r.host_color = 'black' then bp := wp; wp := null; end if;
else
me := case when r.white_id = p_id then 'w' when r.black_id = p_id then 'b' else null end;
end if;
opp_id := case when r.host_id = p_id then r.guest_id else r.host_id end;
return json_build_object(
'code', r.code, 'secret', r.secret, 'mode', r.mode, 'tc_min', r.tc_min, 'tc_inc', r.tc_inc, 'variant', r.variant,
'status', r.status, 'game_no', r.game_no, 'my_color', me,
'is_host', r.host_id = p_id,
'host_color', r.host_color,
'moves', r.moves, 'w_ms', r.w_ms, 'b_ms', r.b_ms,
'server_now', (extract(epoch from clock_timestamp()) * 1000)::bigint,
'updated_ms', (extract(epoch from r.updated_at) * 1000)::bigint,
'white', case when wp.id is null then null else chess__pub(wp) end,
'black', case when bp.id is null then null else chess__pub(bp) end,
'result', r.result, 'reason', r.reason, 'w_delta', r.w_delta, 'b_delta', r.b_delta,
'rematch_me', r.rematch_by is not null and r.rematch_by = p_id,
'rematch_opp', r.rematch_by is not null and r.rematch_by <> p_id,
'pending_claim', r.claim_result is not null and r.status = 'playing'
);
end $$;

create or replace function public.chess__moves_count(m text) returns int
language sql immutable as $$
select case when btrim(m) = '' then 0 else array_length(regexp_split_to_array(btrim(m), '\s+'), 1) end
$$;

create or replace function public.chess__cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
delete from chess_queue where seen_at < now() - interval '15 seconds';
delete from chess_rooms where updated_at < now() - interval '3 days';
delete from chess_rooms where status = 'waiting' and created_at < now() - interval '6 hours';
end $$;

-- ---------------------------------------------------------------------
--  Profil & leaderboard
-- ---------------------------------------------------------------------
create or replace function public.chess_upsert_player(p_id text, p_name text, p_avatar int)
returns json language plpgsql security definer set search_path = public as $$
declare nm text; r chess_players; rk int;
begin
if p_id is null or char_length(p_id) < 8 or char_length(p_id) > 64 then raise exception 'BAD_ID'; end if;
nm := left(btrim(regexp_replace(coalesce(p_name, ''), '[<>]', '', 'g')), 16);
if nm = '' then nm := 'Pemain'; end if;
insert into chess_players (id, name, avatar) values (p_id, nm, greatest(1, least(coalesce(p_avatar, 1), 12)))
on conflict (id) do update set name = excluded.name, avatar = excluded.avatar, updated_at = now()
returning * into r;
select count(*) + 1 into rk from chess_players x
where x.ranked_games > 0 and (x.elo > r.elo or (x.elo = r.elo and x.wins > r.wins));
return json_build_object('name', r.name, 'avatar', r.avatar, 'elo', r.elo, 'ranked_games', r.ranked_games,
'wins', r.wins, 'losses', r.losses, 'draws', r.draws, 'casual_games', r.casual_games,
'rank', case when r.ranked_games > 0 then rk else null end);
end $$;

create or replace function public.chess_leaderboard(p_id text, p_limit int default 50)
returns json language plpgsql security definer set search_path = public as $$
declare rows json; me json;
begin
select coalesce(json_agg(t order by t.rank), '[]'::json) into rows from (
select row_number() over (order by elo desc, wins desc, created_at) as rank,
name, avatar, elo, ranked_games as games, wins, losses, draws, (id = p_id) as me
from chess_players where ranked_games > 0
order by elo desc, wins desc, created_at limit greatest(1, least(coalesce(p_limit, 50), 100))
) t;
select row_to_json(t) into me from (
select (select count(*) + 1 from chess_players x where x.ranked_games > 0 and (x.elo > p.elo or (x.elo = p.elo and x.wins > p.wins))) as rank,
name, avatar, elo, ranked_games as games, wins, losses, draws
from chess_players p where id = p_id and ranked_games > 0
) t;
return json_build_object('rows', rows, 'me', me);
end $$;
