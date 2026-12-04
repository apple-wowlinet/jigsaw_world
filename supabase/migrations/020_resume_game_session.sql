-- Atomic server-side game session resume: validates ownership/metadata,
-- rejects unpaused wall-clock drift beyond tolerance, unpauses if paused,
-- and returns the authoritative elapsed seconds measured by the server.
BEGIN;

CREATE OR REPLACE FUNCTION public.resume_game_session(
  p_session_id uuid,
  p_puzzle_id uuid,
  p_piece_count integer,
  p_rotation_enabled boolean DEFAULT false,
  p_daily_challenge_id uuid DEFAULT NULL,
  p_max_unpaused_drift_seconds integer DEFAULT 30,
  p_expected_elapsed_seconds integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_session public.game_sessions%ROWTYPE;
  v_now timestamptz;
  v_elapsed integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NULL OR p_puzzle_id IS NULL OR p_piece_count IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_session
  FROM public.game_sessions
  WHERE id = p_session_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_session.status <> 'started'
    OR v_session.puzzle_id <> p_puzzle_id
    OR v_session.piece_count <> p_piece_count
    OR v_session.rotation_enabled <> COALESCE(p_rotation_enabled, false)
    OR v_session.daily_challenge_id IS DISTINCT FROM p_daily_challenge_id
  THEN
    RETURN NULL;
  END IF;

  v_now := clock_timestamp();
  IF v_session.paused_at IS NOT NULL THEN
    v_elapsed := GREATEST(
      0,
      round(extract(epoch FROM (
        v_session.paused_at - v_session.started_at - v_session.paused_duration
      )))::integer
    );
    UPDATE public.game_sessions
    SET paused_duration = paused_duration + (v_now - paused_at),
        paused_at = NULL
    WHERE id = v_session.id;
  ELSE
    v_elapsed := GREATEST(
      0,
      round(extract(epoch FROM (
        v_now - v_session.started_at - v_session.paused_duration
      )))::integer
    );
    IF p_expected_elapsed_seconds IS NOT NULL
      AND v_elapsed > GREATEST(0, p_expected_elapsed_seconds)
        + GREATEST(0, COALESCE(p_max_unpaused_drift_seconds, 30))
    THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'session_id', v_session.id,
    'elapsed_seconds', v_elapsed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resume_game_session(
  uuid,
  uuid,
  integer,
  boolean,
  uuid,
  integer,
  integer
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.resume_game_session(
  uuid,
  uuid,
  integer,
  boolean,
  uuid,
  integer,
  integer
) TO authenticated;

COMMIT;
