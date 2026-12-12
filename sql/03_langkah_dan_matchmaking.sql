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
