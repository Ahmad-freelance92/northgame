ALTER TABLE public.games ADD COLUMN multiplayer boolean NOT NULL DEFAULT false;

CREATE TABLE public.game_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL DEFAULT upper(left(replace(gen_random_uuid()::text, '-', ''), 10)),
  game_id uuid NOT NULL REFERENCES public.games(id),
  host_id uuid NOT NULL REFERENCES auth.users(id),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','playing','closed')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '4 hours',
  last_event integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX game_rooms_open_host ON public.game_rooms(host_id) WHERE status <> 'closed';

CREATE TABLE public.game_room_members (
  room_id uuid NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  player_id uuid NOT NULL DEFAULT gen_random_uuid(),
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 1 AND 24 AND nickname !~ '[[:cntrl:]]'),
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE public.game_room_events (
  room_id uuid NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  player_id uuid NOT NULL,
  payload jsonb NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (room_id, seq)
);
CREATE INDEX game_room_events_sender ON public.game_room_events (room_id, player_id, sent_at DESC);

ALTER TABLE public.game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_room_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.game_rooms, public.game_room_members, public.game_room_events FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.can_play_multiplayer(p_game uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.games WHERE id = p_game AND published AND multiplayer
    AND (price_idr = 0 OR public.has_game_subscription(id)));
$$;

CREATE FUNCTION public.create_game_room(p_game uuid, p_nickname text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  room public.game_rooms;
BEGIN
  IF actor IS NULL OR NOT public.can_play_multiplayer(p_game) THEN RAISE EXCEPTION 'ROOM_ACCESS'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 51));
  UPDATE public.game_rooms SET status = 'closed' WHERE host_id = actor AND expires_at <= now() AND status <> 'closed';
  SELECT * INTO room FROM public.game_rooms WHERE host_id = actor AND status <> 'closed';
  IF FOUND THEN
    IF room.game_id <> p_game THEN RAISE EXCEPTION 'ROOM_ALREADY_OPEN'; END IF;
    RETURN room.code;
  END IF;
  INSERT INTO public.game_rooms (game_id, host_id) VALUES (p_game, actor) RETURNING * INTO room;
  INSERT INTO public.game_room_members (room_id,user_id,nickname) VALUES (room.id,actor,btrim(p_nickname));
  RETURN room.code;
END;
$$;

CREATE FUNCTION public.join_game_room(p_code text, p_nickname text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  room public.game_rooms;
BEGIN
  SELECT * INTO room FROM public.game_rooms WHERE code = upper(btrim(p_code)) FOR UPDATE;
  IF actor IS NULL OR NOT FOUND OR room.status = 'closed' OR room.expires_at <= now() THEN RAISE EXCEPTION 'ROOM_MISSING'; END IF;
  IF NOT public.can_play_multiplayer(room.game_id) THEN RAISE EXCEPTION 'ROOM_ACCESS'; END IF;
  IF EXISTS (SELECT 1 FROM public.game_room_members WHERE room_id=room.id AND user_id=actor) THEN RETURN room.code; END IF;
  IF room.status <> 'waiting' THEN RAISE EXCEPTION 'ROOM_STARTED'; END IF;
  IF (SELECT count(*) FROM public.game_room_members WHERE room_id=room.id) >= 32 THEN RAISE EXCEPTION 'ROOM_FULL'; END IF;
  INSERT INTO public.game_room_members (room_id,user_id,nickname) VALUES(room.id,actor,btrim(p_nickname));
  RETURN room.code;
END;
$$;

CREATE FUNCTION public.read_game_room(p_code text, p_after integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'gameId', r.game_id, 'status', CASE WHEN r.expires_at <= now() THEN 'closed' ELSE r.status END,
    'me', m.player_id, 'isHost', r.host_id = m.user_id,
    'members', (SELECT jsonb_agg(jsonb_build_object('id', p.player_id, 'nickname', p.nickname, 'isHost', p.user_id=r.host_id)
                 ORDER BY (p.user_id=r.host_id) DESC, p.nickname, p.player_id)
                FROM public.game_room_members p WHERE p.room_id=r.id),
    'events', coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.seq) FROM (
      SELECT seq, player_id AS "playerId", payload FROM public.game_room_events
      WHERE room_id=r.id AND seq > greatest(p_after,0) AND r.status='playing' AND r.expires_at > now()
      ORDER BY seq LIMIT 100
    ) e), '[]'::jsonb))
  FROM public.game_rooms r JOIN public.game_room_members m ON m.room_id=r.id
  WHERE r.code=upper(btrim(p_code)) AND m.user_id=auth.uid()
    AND (r.status='closed' OR r.expires_at<=now() OR public.can_play_multiplayer(r.game_id));
$$;

CREATE FUNCTION public.control_game_room(p_code text, p_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  room public.game_rooms;
BEGIN
  SELECT * INTO room FROM public.game_rooms WHERE code=upper(btrim(p_code)) FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS DISTINCT FROM room.host_id THEN RAISE EXCEPTION 'ROOM_HOST'; END IF;
  IF p_action = 'close' THEN
    UPDATE public.game_rooms SET status='closed' WHERE id=room.id;
  ELSIF p_action = 'start' AND room.status='playing' AND room.expires_at>now() THEN
    RETURN;
  ELSIF p_action = 'start' AND room.status='waiting' AND room.expires_at>now() AND public.can_play_multiplayer(room.game_id) THEN
    IF (SELECT count(*) FROM public.game_room_members WHERE room_id=room.id) < 2 THEN RAISE EXCEPTION 'ROOM_NEEDS_PLAYERS'; END IF;
    UPDATE public.game_rooms SET status='playing' WHERE id=room.id;
  ELSE
    RAISE EXCEPTION 'ROOM_MISSING';
  END IF;
END;
$$;

CREATE FUNCTION public.send_game_room_event(p_code text, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  room public.game_rooms;
  sender uuid;
BEGIN
  IF p_payload IS NULL OR octet_length(p_payload::text)>1024 THEN RAISE EXCEPTION 'ROOM_EVENT_SIZE'; END IF;
  SELECT r.* INTO room FROM public.game_rooms r
  JOIN public.game_room_members m ON m.room_id=r.id
  WHERE r.code=upper(btrim(p_code)) AND m.user_id=auth.uid() FOR UPDATE OF r;
  IF NOT FOUND OR room.status<>'playing' OR room.expires_at<=now()
    OR NOT public.can_play_multiplayer(room.game_id) THEN RAISE EXCEPTION 'ROOM_ACCESS'; END IF;
  SELECT player_id INTO sender FROM public.game_room_members WHERE room_id=room.id AND user_id=auth.uid();
  IF room.last_event>=5000 OR (
    SELECT count(*) FROM public.game_room_events WHERE room_id=room.id AND player_id=sender
      AND sent_at > clock_timestamp()-interval '1 second'
  )>=5 THEN RAISE EXCEPTION 'ROOM_RATE'; END IF;
  UPDATE public.game_rooms SET last_event=room.last_event+1 WHERE id=room.id;
  INSERT INTO public.game_room_events(room_id,seq,player_id,payload) VALUES(room.id,room.last_event+1,sender,p_payload);
END;
$$;

REVOKE ALL ON FUNCTION public.can_play_multiplayer(uuid), public.create_game_room(uuid,text),
  public.join_game_room(text,text), public.read_game_room(text,integer), public.control_game_room(text,text),
  public.send_game_room_event(text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_game_room(uuid,text), public.join_game_room(text,text),
  public.read_game_room(text,integer), public.control_game_room(text,text),
  public.send_game_room_event(text,jsonb) TO authenticated;

CREATE FUNCTION public.set_game_multiplayer(p_game uuid, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.games SET multiplayer=p_enabled WHERE id=p_game AND creator_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Game not found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_game_multiplayer(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_game_multiplayer(uuid,boolean) TO authenticated;
