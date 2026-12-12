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
