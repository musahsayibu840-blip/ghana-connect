-- LOVERS GH Stories: allow a viewer to read only their own view records.
-- The existing owner-only SELECT policy remains unchanged.
-- This is required to calculate each member's unread/viewed story rings.

DROP POLICY IF EXISTS "Viewers can read their own story views"
ON public.user_story_views;

CREATE POLICY "Viewers can read their own story views"
ON public.user_story_views
FOR SELECT
TO authenticated
USING (viewer_id = auth.uid());
