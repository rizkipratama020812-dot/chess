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

-- ---------------------------------------------------------------------
--  Room privat (kode undangan)
-- ---------------------------------------------------------------------
create or replace function public.chess_create_room(p_id text, p_color text, p_tc_min int, p_tc_inc int, p_variant text default 'amazon')
returns json language plpgsql security definer set search_path = public as $$
declare v_code text; alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int; r chess_rooms;
begin
  if not exists (select 1 from chess_players where id = p_id) then raise exception 'NO_PLAYER'; end if;
  perform chess__cleanup();
  -- tutup room 'waiting' lama milik pemain yang sama
  delete from chess_rooms where host_id = p_id and status = 'waiting';
  loop
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(alpha, 1 + floor(random() * length(alpha))::int, 1); end loop;
    exit when not exists (select 1 from chess_rooms where chess_rooms.code = v_code);
  end loop;
  insert into chess_rooms (code, secret, mode, tc_min, tc_inc, variant, host_id, host_color, w_ms, b_ms)
  values (v_code, md5(random()::text || clock_timestamp()::text || v_code), 'private',
          greatest(1, least(coalesce(p_tc_min, 10), 60)), greatest(0, least(coalesce(p_tc_inc, 0), 30)),
 case when p_variant = 'standard' then 'standard' else 'amazon' end,
          p_id, case when p_color in ('white','black') then p_color else 'random' end,
          greatest(1, least(coalesce(p_tc_min, 10), 60)) * 60000, greatest(1, least(coalesce(p_tc_min, 10), 60)) * 60000)
  returning * into r;
  return chess__view(r, p_id);
end $$;

create or replace function public.chess_join_room(p_id text, p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare r chess_rooms; hostwhite boolean;
begin
  if not exists (select 1 from chess_players where id = p_id) then raise exception 'NO_PLAYER'; end if;
  select * into r from chess_rooms where chess_rooms.code = upper(btrim(p_code)) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.host_id = p_id or r.guest_id = p_id then return chess__view(r, p_id); end if;
  if r.status <> 'waiting' or r.guest_id is not null then raise exception 'ROOM_FULL'; end if;
  hostwhite := case r.host_color when 'white' then true when 'black' then false else random() < 0.5 end;
  update chess_rooms set guest_id = p_id, status = 'playing', updated_at = now(),
         white_id = case when hostwhite then host_id else p_id end,
         black_id = case when hostwhite then p_id else host_id end
   where chess_rooms.code = r.code returning * into r;
  return chess__view(r, p_id);
end $$;

create or replace function public.chess_get_room(p_id text, p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare r chess_rooms;
begin
  select * into r from chess_rooms where chess_rooms.code = upper(btrim(p_code));
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.host_id <> p_id and coalesce(r.guest_id, '') <> p_id then raise exception 'NOT_PARTICIPANT'; end if;
  return chess__view(r, p_id);
end $$;

create or replace function public.chess_cancel_room(p_id text, p_code text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from chess_rooms where chess_rooms.code = upper(btrim(p_code)) and host_id = p_id and status = 'waiting';
end $$;

-- ---------------------------------------------------------------------
--  Sinkronisasi langkah (dasar reconnect)
-- ---------------------------------------------------------------------
create or replace function public.chess_save_state(p_id text, p_code text, p_moves text, p_w_ms bigint, p_b_ms bigint)
returns json language plpgsql security definer set search_path = public as $$
declare r chess_rooms; n_new int; n_old int; mover text;
begin
  select * into r from chess_rooms where chess_rooms.code = upper(btrim(p_code)) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.status <> 'playing' then return chess__view(r, p_id); end if;
  if r.white_id is distinct from p_id and r.black_id is distinct from p_id then raise exception 'NOT_PARTICIPANT'; end if;
  p_moves := btrim(coalesce(p_moves, ''));
  if p_moves !~ '^([a-h][1-8][a-h][1-8][qrbn]?)( [a-h][1-8][a-h][1-8][qrbn]?)*$' then raise exception 'BAD_MOVES'; end if;
  n_new := chess__moves_count(p_moves); n_old := chess__moves_count(r.moves);
  if n_new <= n_old then return chess__view(r, p_id); end if;
  if r.moves <> '' and left(p_moves, length(r.moves) + 1) <> r.moves || ' ' then raise exception 'BAD_MOVES'; end if;
  -- pengirim harus pemain yang baru melangkah (ganjil = putih, genap = hitam)
  mover := case when n_new % 2 = 1 then r.white_id else r.black_id end;
  if mover <> p_id then raise exception 'NOT_YOUR_MOVE'; end if;
  update chess_rooms set moves = p_moves, w_ms = greatest(0, p_w_ms), b_ms = greatest(0, p_b_ms), updated_at = now()
   where chess_rooms.code = r.code returning * into r;
  return chess__view(r, p_id);
end $$;

-- ---------------------------------------------------------------------
--  Matchmaking (Ranked & Casual)
-- ---------------------------------------------------------------------
create or replace function public.chess_find_match(p_id text, p_mode text, p_tc_min int, p_tc_inc int)
returns json language plpgsql security definer set search_path = public as $$
declare me chess_players; q chess_queue; other chess_queue; r chess_rooms;
        v_tc text; v_code text; alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int; wfirst boolean;
begin
  if p_mode not in ('ranked','casual') then raise exception 'BAD_MODE'; end if;
  select * into me from chess_players where id = p_id;
  if not found then raise exception 'NO_PLAYER'; end if;
  perform chess__cleanup();
  v_tc := p_tc_min || '+' || p_tc_inc;

  select * into q from chess_queue where player_id = p_id for update;
  if found and q.room_code is not null then
    delete from chess_queue where player_id = p_id;
    select * into r from chess_rooms where chess_rooms.code = q.room_code;
    if found then return json_build_object('status', 'matched', 'room', chess__view(r, p_id)); end if;
  end if;

  select * into other from chess_queue o
   where o.player_id <> p_id and o.mode = p_mode and o.tc = v_tc and o.room_code is null
     and o.seen_at > now() - interval '8 seconds'
     and (p_mode = 'casual' or abs(o.elo - me.elo) <= 150 + 40 * extract(epoch from (now() - least(o.created_at, coalesce(q.created_at, now()))))::int)
   order by o.created_at limit 1 for update skip locked;

  if found then
    loop
      v_code := '';
      for i in 1..6 loop v_code := v_code || substr(alpha, 1 + floor(random() * length(alpha))::int, 1); end loop;
      exit when not exists (select 1 from chess_rooms where chess_rooms.code = v_code);
    end loop;
    wfirst := random() < 0.5;
    insert into chess_rooms (code, secret, mode, tc_min, tc_inc, host_id, host_color, guest_id, white_id, black_id, status, w_ms, b_ms)
    values (v_code, md5(random()::text || clock_timestamp()::text || v_code), p_mode, p_tc_min, p_tc_inc,
            other.player_id, 'random', p_id,
            case when wfirst then other.player_id else p_id end, case when wfirst then p_id else other.player_id end,
            'playing', p_tc_min * 60000, p_tc_min * 60000)
    returning * into r;
    update chess_queue set room_code = v_code where player_id = other.player_id;
    delete from chess_queue where player_id = p_id;
    return json_build_object('status', 'matched', 'room', chess__view(r, p_id));
  end if;

  insert into chess_queue (player_id, mode, tc, elo) values (p_id, p_mode, v_tc, me.elo)
  on conflict (player_id) do update set seen_at = now(), mode = excluded.mode, tc = excluded.tc, elo = excluded.elo,
     created_at = case when chess_queue.mode = excluded.mode and chess_queue.tc = excluded.tc and chess_queue.room_code is null then chess_queue.created_at else now() end,
     room_code = null;
  return json_build_object('status', 'waiting');
end $$;

create or replace function public.chess_cancel_match(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from chess_queue where player_id = p_id;
end $$;

-- ---------------------------------------------------------------------
--  Hasil pertandingan + ELO (dihitung di server)
-- ---------------------------------------------------------------------
create or replace function public.chess__finalize(r chess_rooms, p_result text, p_reason text)
returns chess_rooms language plpgsql security definer set search_path = public as $$
declare wp chess_players; bp chess_players; ew numeric; sw numeric; kw int; kb int; dw int := 0; db int := 0;
begin
  if r.mode = 'ranked' then
    select * into wp from chess_players where id = r.white_id for update;
    select * into bp from chess_players where id = r.black_id for update;
    ew := 1 / (1 + power(10, (bp.elo - wp.elo) / 400.0));
    sw := case p_result when 'white' then 1 when 'black' then 0 else 0.5 end;
    kw := case when wp.ranked_games < 20 then 40 else 32 end;
    kb := case when bp.ranked_games < 20 then 40 else 32 end;
    dw := round(kw * (sw - ew));
    db := round(kb * ((1 - sw) - (1 - ew)));
    update chess_players set elo = greatest(100, elo + dw), ranked_games = ranked_games + 1,
           wins = wins + (case when p_result = 'white' then 1 else 0 end),
           losses = losses + (case when p_result = 'black' then 1 else 0 end),
           draws = draws + (case when p_result = 'draw' then 1 else 0 end), updated_at = now()
     where id = wp.id;
    update chess_players set elo = greatest(100, elo + db), ranked_games = ranked_games + 1,
           wins = wins + (case when p_result = 'black' then 1 else 0 end),
           losses = losses + (case when p_result = 'white' then 1 else 0 end),
           draws = draws + (case when p_result = 'draw' then 1 else 0 end), updated_at = now()
     where id = bp.id;
  else
    update chess_players set casual_games = casual_games + 1 where id in (r.white_id, r.black_id);
  end if;
  update chess_rooms set status = 'finished', result = p_result, reason = p_reason, w_delta = dw, b_delta = db,
         claim_by = null, claim_result = null, claim_at = null, updated_at = now()
   where code = r.code returning * into r;
  return r;
end $$;

create or replace function public.chess_report_result(p_id text, p_code text, p_result text, p_reason text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r chess_rooms; col text; conceding boolean;
begin
  if p_result not in ('white','black','draw') then raise exception 'BAD_RESULT'; end if;
  select * into r from chess_rooms where chess_rooms.code = upper(btrim(p_code)) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.white_id is distinct from p_id and r.black_id is distinct from p_id then raise exception 'NOT_PARTICIPANT'; end if;
  if r.status <> 'playing' then return chess__view(r, p_id); end if;
  col := case when r.white_id = p_id then 'white' else 'black' end;
  conceding := p_result <> 'draw' and p_result <> col;   -- pemain menyatakan dirinya kalah
  p_reason := left(coalesce(p_reason, ''), 24);

  if conceding then
    r := chess__finalize(r, p_result, p_reason);
  elsif r.claim_result is not null and r.claim_by <> p_id then
    if r.claim_result = p_result then r := chess__finalize(r, p_result, p_reason);
    else -- klaim bertentangan: batalkan tanpa perubahan rating
      update chess_rooms set status = 'finished', result = 'void', reason = 'dispute', w_delta = 0, b_delta = 0,
             claim_by = null, claim_result = null, claim_at = null, updated_at = now()
       where chess_rooms.code = r.code returning * into r;
    end if;
  elsif r.claim_result is not null and r.claim_by = p_id and r.claim_result = p_result and r.claim_at < now() - interval '20 seconds' then
    r := chess__finalize(r, p_result, p_reason);       -- klaim tidak dibantah
  elsif r.claim_result is null or r.claim_by = p_id then
    update chess_rooms set claim_by = p_id, claim_result = p_result,
           claim_at = case when claim_result is not distinct from p_result and claim_by = p_id then claim_at else now() end
     where chess_rooms.code = r.code returning * into r;
  end if;
  return chess__view(r, p_id);
end $$;

-- ---------------------------------------------------------------------
--  Rematch (Casual & Privat) — "restart" pertandingan
-- ---------------------------------------------------------------------
create or replace function public.chess_request_rematch(p_id text, p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare r chess_rooms;
begin
  select * into r from chess_rooms where chess_rooms.code = upper(btrim(p_code)) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.white_id is distinct from p_id and r.black_id is distinct from p_id then raise exception 'NOT_PARTICIPANT'; end if;
  if r.mode = 'ranked' then raise exception 'NO_REMATCH_RANKED'; end if;
  if r.status <> 'finished' then return chess__view(r, p_id); end if;
  if r.rematch_by is null then
    update chess_rooms set rematch_by = p_id where chess_rooms.code = r.code returning * into r;
  elsif r.rematch_by <> p_id then
    update chess_rooms set white_id = black_id, black_id = white_id, moves = '', status = 'playing',
           game_no = game_no + 1, w_ms = tc_min * 60000, b_ms = tc_min * 60000, result = null, reason = null,
           w_delta = null, b_delta = null, claim_by = null, claim_result = null, claim_at = null,
           rematch_by = null, updated_at = now()
     where chess_rooms.code = r.code returning * into r;
  end if;
  return chess__view(r, p_id);
end $$;

-- ---------------------------------------------------------------------
--  Hak akses: hanya fungsi publik yang bisa dipanggil klien
-- ---------------------------------------------------------------------
revoke all on function public.chess__pub(chess_players), public.chess__view(chess_rooms, text),
  public.chess__moves_count(text), public.chess__cleanup(), public.chess__finalize(chess_rooms, text, text) from public, anon, authenticated;
grant execute on function
  public.chess_upsert_player(text, text, int), public.chess_leaderboard(text, int),
  public.chess_create_room(text, text, int, int, text), public.chess_join_room(text, text),
  public.chess_get_room(text, text), public.chess_cancel_room(text, text),
  public.chess_save_state(text, text, text, bigint, bigint), public.chess_find_match(text, text, int, int),
  public.chess_cancel_match(text), public.chess_report_result(text, text, text, text),
  public.chess_request_rematch(text, text)
  to anon, authenticated;
