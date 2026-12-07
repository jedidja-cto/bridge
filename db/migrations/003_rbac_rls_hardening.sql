-- Priority 2: derive authorization only from the verified Supabase JWT.
-- The custom access token hook below sources these claims from public.users.
CREATE OR REPLACE FUNCTION bridge_setting(setting_name text)
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT CASE setting_name
    WHEN 'bridge.user_id' THEN auth.jwt() ->> 'user_id'
    WHEN 'bridge.school_id' THEN auth.jwt() ->> 'school_id'
    WHEN 'bridge.role' THEN auth.jwt() ->> 'role'
    WHEN 'bridge.region' THEN auth.jwt() ->> 'region'
    WHEN 'bridge.sponsor_id' THEN auth.jwt() ->> 'sponsor_id'
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION bridge_is_school_member(row_school uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT auth.uid() IS NOT NULL
    AND bridge_setting('bridge.user_id') = auth.uid()::text
    AND bridge_setting('bridge.school_id') = row_school::text
    AND bridge_setting('bridge.role') IN ('teacher','principal')
$$;

CREATE OR REPLACE FUNCTION bridge_can_read_school(row_school uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT bridge_is_school_member(row_school)
    OR (
      auth.uid() IS NOT NULL
      AND bridge_setting('bridge.user_id') = auth.uid()::text
      AND bridge_setting('bridge.role') = 'regional_officer'
      AND EXISTS (
        SELECT 1 FROM public.schools s
        WHERE s.id = row_school
          AND s.region = bridge_setting('bridge.region')
      )
    )
$$;

-- Replace every policy with claim-backed policies. CREATE POLICY expressions
-- call the functions above; clients cannot override them with request headers.
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT table_name
    FROM information_schema.columns
    WHERE table_schema='public' AND column_name='sync_version'
  LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    IF t='schools' THEN
      DROP POLICY IF EXISTS school_read ON public.schools;
      DROP POLICY IF EXISTS school_write ON public.schools;
      CREATE POLICY school_read ON public.schools FOR SELECT
        USING (bridge_is_school_member(id) OR (
          auth.uid() IS NOT NULL AND bridge_setting('bridge.user_id')=auth.uid()::text
          AND bridge_setting('bridge.role')='regional_officer'
          AND region=bridge_setting('bridge.region')));
      CREATE POLICY school_write ON public.schools FOR ALL
        USING (bridge_setting('bridge.role')='principal' AND bridge_is_school_member(id))
        WITH CHECK (bridge_setting('bridge.role')='principal' AND bridge_is_school_member(id));
    ELSIF t='sponsors' THEN
      DROP POLICY IF EXISTS sponsor_admin_read ON public.sponsors;
      DROP POLICY IF EXISTS sponsor_admin_write ON public.sponsors;
      CREATE POLICY sponsor_admin_read ON public.sponsors FOR SELECT
        USING (auth.uid() IS NOT NULL AND bridge_setting('bridge.user_id')=auth.uid()::text
          AND id::text=bridge_setting('bridge.sponsor_id') AND bridge_setting('bridge.role')='sponsor_admin');
      CREATE POLICY sponsor_admin_write ON public.sponsors FOR ALL
        USING (false) WITH CHECK (false);
    ELSIF t='school_sponsorships' THEN
      DROP POLICY IF EXISTS sponsorship_read ON public.school_sponsorships;
      DROP POLICY IF EXISTS sponsorship_write ON public.school_sponsorships;
      CREATE POLICY sponsorship_read ON public.school_sponsorships FOR SELECT
        USING (bridge_can_read_school(school_id) OR (
          auth.uid() IS NOT NULL AND bridge_setting('bridge.user_id')=auth.uid()::text
          AND sponsor_id::text=bridge_setting('bridge.sponsor_id')
          AND bridge_setting('bridge.role')='sponsor_admin'));
      CREATE POLICY sponsorship_write ON public.school_sponsorships FOR ALL
        USING (bridge_setting('bridge.role')='principal' AND bridge_is_school_member(school_id))
        WITH CHECK (bridge_setting('bridge.role')='principal' AND bridge_is_school_member(school_id));
    ELSIF t='users' THEN
      DROP POLICY IF EXISTS users_read ON public.users;
      DROP POLICY IF EXISTS users_write ON public.users;
      CREATE POLICY users_read ON public.users FOR SELECT
        USING ((school_id IS NOT NULL AND bridge_can_read_school(school_id)) OR
          (role='sponsor_admin' AND auth.uid() IS NOT NULL
           AND bridge_setting('bridge.user_id')=auth.uid()::text
           AND sponsor_id::text=bridge_setting('bridge.sponsor_id')
           AND bridge_setting('bridge.role')='sponsor_admin'));
      CREATE POLICY users_write ON public.users FOR ALL
        USING (school_id IS NOT NULL AND bridge_setting('bridge.role')='principal' AND bridge_is_school_member(school_id))
        WITH CHECK (school_id IS NOT NULL AND bridge_setting('bridge.role')='principal' AND bridge_is_school_member(school_id));
    ELSIF t='subjects' THEN
      DROP POLICY IF EXISTS reference_subjects_read ON public.subjects;
      CREATE POLICY reference_subjects_read ON public.subjects FOR SELECT
        USING (auth.uid() IS NOT NULL AND bridge_setting('bridge.user_id')=auth.uid()::text
          AND bridge_setting('bridge.role') IN ('teacher','principal','regional_officer'));
    ELSE
      EXECUTE format('DROP POLICY IF EXISTS scoped_read ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS scoped_write ON public.%I', t);
      EXECUTE format('CREATE POLICY scoped_read ON public.%I FOR SELECT USING (bridge_can_read_school(school_id))', t);
      EXECUTE format('CREATE POLICY scoped_write ON public.%I FOR ALL USING (bridge_is_school_member(school_id)) WITH CHECK (bridge_is_school_member(school_id))', t);
    END IF;
  END LOOP;
END $$;

-- Ensure no sponsor policy grants direct access to learner PII or attendance.
DROP POLICY IF EXISTS scoped_read ON public.learners;
DROP POLICY IF EXISTS scoped_write ON public.learners;
CREATE POLICY scoped_read ON public.learners FOR SELECT USING (bridge_can_read_school(school_id));
CREATE POLICY scoped_write ON public.learners FOR ALL USING (bridge_is_school_member(school_id)) WITH CHECK (bridge_is_school_member(school_id));
DROP POLICY IF EXISTS scoped_read ON public.attendance_records;
DROP POLICY IF EXISTS scoped_write ON public.attendance_records;
CREATE POLICY scoped_read ON public.attendance_records FOR SELECT USING (bridge_can_read_school(school_id));
CREATE POLICY scoped_write ON public.attendance_records FOR ALL USING (bridge_is_school_member(school_id)) WITH CHECK (bridge_is_school_member(school_id));

-- View owner executes the aggregation; the predicate uses verified JWT claims,
-- groups data, and suppresses cohorts smaller than five learners.
ALTER VIEW public.sponsor_cohort_metrics_view SET (security_barrier = true);
REVOKE ALL ON public.learners, public.attendance_records FROM anon;
REVOKE ALL ON public.learners, public.attendance_records FROM authenticated;
GRANT SELECT ON public.learners, public.attendance_records TO authenticated;
REVOKE ALL ON public.sponsor_cohort_metrics_view FROM anon;
GRANT SELECT ON public.sponsor_cohort_metrics_view TO authenticated;

-- Passwordless users are provisioned administratively in public.users. No
-- signup endpoint can create an unassigned or self-privileged account.
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  user_row public.users%ROWTYPE;
  claims jsonb;
BEGIN
  SELECT * INTO user_row
  FROM public.users
  WHERE id = (event->>'user_id')::uuid AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active Bridge user is provisioned for this auth identity';
  END IF;

  claims := event->'claims';
  claims := jsonb_set(claims, '{user_id}', to_jsonb(user_row.id::text), true);
  claims := jsonb_set(claims, '{role}', to_jsonb(user_row.role), true);
  claims := jsonb_set(claims, '{school_id}', COALESCE(to_jsonb(user_row.school_id::text), 'null'::jsonb), true);
  claims := jsonb_set(claims, '{region}', COALESCE(to_jsonb(user_row.region), 'null'::jsonb), true);
  claims := jsonb_set(claims, '{sponsor_id}', COALESCE(to_jsonb(user_row.sponsor_id::text), 'null'::jsonb), true);
  RETURN jsonb_set(event, '{claims}', claims, true);
END;
$$;

REVOKE ALL ON FUNCTION public.custom_access_token_hook(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT SELECT ON public.users TO supabase_auth_admin;

-- Reject forged cross-tenant foreign-key combinations on writes, even when a
-- caller supplies their own school_id and is otherwise allowed by RLS.
CREATE OR REPLACE FUNCTION public.bridge_validate_school_references()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'class_enrollments' AND (
    NOT EXISTS (SELECT 1 FROM public.learners x WHERE x.id=NEW.learner_id AND x.school_id=NEW.school_id)
    OR NOT EXISTS (SELECT 1 FROM public.classes x WHERE x.id=NEW.class_id AND x.school_id=NEW.school_id)) THEN
    RAISE EXCEPTION 'class enrollment references a different school' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME = 'subject_enrollments' AND
    NOT EXISTS (SELECT 1 FROM public.learners x WHERE x.id=NEW.learner_id AND x.school_id=NEW.school_id) THEN
    RAISE EXCEPTION 'subject enrollment references a different school' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME = 'attendance_records' AND (
    NOT EXISTS (SELECT 1 FROM public.learners x WHERE x.id=NEW.learner_id AND x.school_id=NEW.school_id)
    OR NOT EXISTS (SELECT 1 FROM public.classes x WHERE x.id=NEW.class_id AND x.school_id=NEW.school_id)) THEN
    RAISE EXCEPTION 'attendance record references a different school' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME = 'assessments' AND NOT EXISTS (
    SELECT 1 FROM public.classes x WHERE x.id=NEW.class_id AND x.school_id=NEW.school_id) THEN
    RAISE EXCEPTION 'assessment references a different school' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME = 'assessment_scores' AND (
    NOT EXISTS (SELECT 1 FROM public.learners x WHERE x.id=NEW.learner_id AND x.school_id=NEW.school_id)
    OR NOT EXISTS (SELECT 1 FROM public.assessments x WHERE x.id=NEW.assessment_id AND x.school_id=NEW.school_id)) THEN
    RAISE EXCEPTION 'assessment score references a different school' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME IN ('term_reports','risk_flags','support_interventions') AND
    NOT EXISTS (SELECT 1 FROM public.learners x WHERE x.id=NEW.learner_id AND x.school_id=NEW.school_id) THEN
    RAISE EXCEPTION 'learner record references a different school' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER class_enrollments_school_guard BEFORE INSERT OR UPDATE ON public.class_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER subject_enrollments_school_guard BEFORE INSERT OR UPDATE ON public.subject_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER attendance_records_school_guard BEFORE INSERT OR UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER assessments_school_guard BEFORE INSERT OR UPDATE ON public.assessments
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER assessment_scores_school_guard BEFORE INSERT OR UPDATE ON public.assessment_scores
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER term_reports_school_guard BEFORE INSERT OR UPDATE ON public.term_reports
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER risk_flags_school_guard BEFORE INSERT OR UPDATE ON public.risk_flags
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
CREATE TRIGGER support_interventions_school_guard BEFORE INSERT OR UPDATE ON public.support_interventions
  FOR EACH ROW EXECUTE FUNCTION public.bridge_validate_school_references();
