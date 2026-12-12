-- Migrasi: tambah pilihan "Catur Biasa" di Privat Server.
-- Jalankan SEKALI jika kamu sudah pernah menjalankan file 01-04 versi lama. Aman dijalankan ulang.
alter table public.chess_rooms add column if not exists variant text not null default 'amazon';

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

drop function if exists public.chess_create_room(text, text, int, int);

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

revoke all on function public.chess__view(chess_rooms, text) from public, anon, authenticated;
grant execute on function public.chess_create_room(text, text, int, int, text) to anon, authenticated;
