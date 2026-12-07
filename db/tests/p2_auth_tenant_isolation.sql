-- Run as database owner after migrations 001-003 and seed 001.
-- The authenticated role and JWT claims simulate PostgREST after JWT validation.
BEGIN;

INSERT INTO public.schools(id,name,region) VALUES
  ('11000000-0000-4000-8000-000000000001','Bridge P2 Other School','South')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.users(id,school_id,sponsor_id,role,region,display_name) VALUES
  ('61000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',NULL,'teacher','North','P2 test teacher'),
  ('61000000-0000-4000-8000-000000000002',NULL,NULL,'regional_officer','North','P2 test officer'),
  ('61000000-0000-4000-8000-000000000003',NULL,'20000000-0000-4000-8000-000000000001','sponsor_admin',NULL,'P2 test sponsor')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.learners(id,school_id,learner_number,first_name,last_name) VALUES
  ('51000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001','P2-FOREIGN','Private','Learner')
ON CONFLICT (id) DO NOTHING;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"61000000-0000-4000-8000-000000000001","user_id":"61000000-0000-4000-8000-000000000001","role":"teacher","school_id":"10000000-0000-4000-8000-000000000001"}', true);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.learners WHERE school_id='11000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'teacher read crossed school boundary';
  END IF;
  BEGIN
    INSERT INTO public.learners(school_id,learner_number,first_name,last_name)
    VALUES ('11000000-0000-4000-8000-000000000001','P2-FORGED','Forged','Learner');
    RAISE EXCEPTION 'teacher write crossed school boundary';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.attendance_records(school_id,learner_id,class_id,attendance_date,status)
    VALUES ('10000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001',
      '40000000-0000-4000-8000-000000000001',CURRENT_DATE,'Present');
    RAISE EXCEPTION 'cross-school attendance reference unexpectedly accepted';
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claims',
  '{"sub":"61000000-0000-4000-8000-000000000002","user_id":"61000000-0000-4000-8000-000000000002","role":"regional_officer","region":"North"}', true);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.schools WHERE id='10000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'regional officer cannot read authorized region';
  END IF;
  IF EXISTS (SELECT 1 FROM public.schools WHERE id='11000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'regional officer read outside authorized region';
  END IF;
END $$;

SELECT set_config('request.jwt.claims',
  '{"sub":"61000000-0000-4000-8000-000000000003","user_id":"61000000-0000-4000-8000-000000000003","role":"sponsor_admin","sponsor_id":"20000000-0000-4000-8000-000000000001"}', true);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.learners) THEN
    RAISE EXCEPTION 'sponsor can query raw learners';
  END IF;
  IF EXISTS (SELECT 1 FROM public.attendance_records) THEN
    RAISE EXCEPTION 'sponsor can query raw attendance';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sponsor_cohort_metrics_view) THEN
    RAISE EXCEPTION 'sponsor cannot read approved cohort aggregates';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
