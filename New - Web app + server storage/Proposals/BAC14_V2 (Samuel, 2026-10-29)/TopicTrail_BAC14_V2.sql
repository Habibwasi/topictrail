-- BAC-14 V2 schema design, 29 October 2026. New Supabase project only.
-- Not a migration for existing V1 data. Not deployed.
-- Auth schema/roles are supplied by Supabase. No secrets belong in the extension.
BEGIN;
CREATE TABLE public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tracking_paused boolean NOT NULL DEFAULT true,
  excluded_sites text[] NOT NULL DEFAULT '{}',
  video_threshold numeric NOT NULL DEFAULT 0.1 CHECK(video_threshold >= 0 AND video_threshold <= 1),
  archive_generation bigint NOT NULL DEFAULT 0 CHECK(archive_generation >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.consent_records (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_version text NOT NULL CHECK(length(trim(consent_version)) > 0),
  allowed_types text[] NOT NULL CHECK(cardinality(allowed_types) > 0 AND allowed_types <@ ARRAY['VIDEO','ARTICLE','OTHER']::text[]),
  given_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK(revoked_at IS NULL OR revoked_at >= given_at)
);
CREATE UNIQUE INDEX one_active_consent ON public.consent_records(user_id) WHERE revoked_at IS NULL;
CREATE TABLE public.content_items (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_url text NOT NULL CHECK(source_url ~ '^https?://[^/?#]+[^?#]*$'),
  platform text NOT NULL CHECK(platform IN ('youtube','web')),
  platform_item_id text,
  title text NOT NULL CHECK(length(trim(title)) > 0),
  content_type text NOT NULL CHECK(content_type IN ('VIDEO','ARTICLE','OTHER')),
  captured_at timestamptz NOT NULL,
  last_captured_at timestamptz NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,id),
  UNIQUE(user_id,platform,source_url),
  CHECK(captured_at <= last_captured_at),
  CHECK(platform <> 'youtube' OR (content_type = 'VIDEO' AND platform_item_id IS NOT NULL AND length(trim(platform_item_id)) > 0))
);
CREATE UNIQUE INDEX youtube_item_identity ON public.content_items(user_id,platform_item_id) WHERE platform = 'youtube';
CREATE INDEX content_context ON public.content_items(user_id,captured_at,content_type);
CREATE TABLE public.engagement_events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content_item_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL,
  metric text NOT NULL CHECK(metric IN ('watch_ratio','watch_seconds','active_dwell_seconds','scroll_depth_ratio')),
  observed_value numeric NOT NULL CHECK(observed_value >= 0 AND observed_value < 'Infinity'::numeric),
  threshold_value numeric NOT NULL CHECK(threshold_value >= 0 AND threshold_value < 'Infinity'::numeric),
  rule_version text NOT NULL CHECK(length(trim(rule_version)) > 0),
  watched_seconds numeric CHECK(watched_seconds >= 0 AND watched_seconds < 'Infinity'::numeric),
  video_duration_seconds numeric CHECK(video_duration_seconds > 0 AND video_duration_seconds < 'Infinity'::numeric),
  active_dwell_seconds numeric CHECK(active_dwell_seconds >= 0 AND active_dwell_seconds < 'Infinity'::numeric),
  scroll_depth_ratio numeric CHECK(scroll_depth_ratio BETWEEN 0 AND 1),
  FOREIGN KEY(user_id,content_item_id) REFERENCES public.content_items(user_id,id) ON DELETE CASCADE,
  CHECK(observed_value >= threshold_value),
  CHECK(metric <> 'watch_ratio' OR (watched_seconds IS NOT NULL AND video_duration_seconds IS NOT NULL
    AND abs(observed_value - watched_seconds / video_duration_seconds) <= 0.000001)),
  CHECK(metric <> 'watch_seconds' OR (watched_seconds IS NOT NULL AND observed_value = watched_seconds)),
  CHECK(metric <> 'active_dwell_seconds' OR (active_dwell_seconds IS NOT NULL AND observed_value = active_dwell_seconds)),
  CHECK(metric <> 'scroll_depth_ratio' OR (scroll_depth_ratio IS NOT NULL AND observed_value = scroll_depth_ratio))
);
CREATE INDEX event_item ON public.engagement_events(user_id,content_item_id);
CREATE INDEX event_date ON public.engagement_events(user_id,occurred_at);
CREATE TABLE public.content_chunks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content_item_id uuid NOT NULL,
  position integer NOT NULL CHECK(position >= 0),
  text text NOT NULL CHECK(length(trim(text)) > 0),
  text_origin text NOT NULL DEFAULT 'title' CHECK(text_origin = 'title'),
  content_fingerprint text NOT NULL CHECK(length(trim(content_fingerprint)) > 0),
  embedding_model text,
  embedding_version text,
  embedding_dimension integer,
  embedding real[],
  embedded_at timestamptz,
  UNIQUE(user_id,content_item_id,position),
  FOREIGN KEY(user_id,content_item_id) REFERENCES public.content_items(user_id,id) ON DELETE CASCADE,
  CHECK((embedding IS NULL AND embedding_model IS NULL AND embedding_version IS NULL AND embedding_dimension IS NULL AND embedded_at IS NULL)
    OR (embedding IS NOT NULL AND embedding_model IS NOT NULL AND embedding_version IS NOT NULL AND embedding_dimension IS NOT NULL
      AND embedded_at IS NOT NULL AND length(trim(embedding_model)) > 0 AND length(trim(embedding_version)) > 0
      AND embedding_dimension > 0 AND array_ndims(embedding) = 1 AND cardinality(embedding) = embedding_dimension
      AND array_position(embedding,NULL) IS NULL AND NOT (embedding && ARRAY['NaN'::real,'Infinity'::real,'-Infinity'::real])))
);
CREATE TABLE public.topics (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL CHECK(length(trim(label)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,id),
  CHECK(created_at <= updated_at)
);
CREATE TABLE public.topic_memberships (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL,
  content_item_id uuid NOT NULL,
  PRIMARY KEY(user_id,topic_id,content_item_id),
  FOREIGN KEY(user_id,topic_id) REFERENCES public.topics(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,content_item_id) REFERENCES public.content_items(user_id,id) ON DELETE CASCADE
);
CREATE INDEX membership_item ON public.topic_memberships(user_id,content_item_id);

-- Read access only in this schema deliverable. Writes must use the transactional
-- API/RPC contract in README. No write endpoint is implemented by this file.
-- Do not grant client DML merely to make the prototype work.
DO $rls$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_settings','consent_records','content_items','engagement_events','content_chunks','topics','topic_memberships'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
    EXECUTE format('CREATE POLICY own_rows ON public.%I FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id)',t);
  END LOOP;
END $rls$;
COMMIT;
