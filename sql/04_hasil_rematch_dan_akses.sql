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
