-- Run after migrations and seed as a database owner. Assertions abort on failure.
DO $$ DECLARE n int; BEGIN
 SELECT count(*) INTO n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name IN
 ('schools','sponsors','school_sponsorships','academic_terms','users','classes','subjects','learners','class_enrollments','subject_enrollments','attendance_records','assessments','assessment_scores','term_reports','risk_flags','support_interventions');
 IF n<>16 THEN RAISE EXCEPTION 'Expected 16 required tables, found %',n; END IF;
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND c.relkind='r' AND c.relname IN
 ('schools','sponsors','school_sponsorships','academic_terms','users','classes','subjects','learners','class_enrollments','subject_enrollments','attendance_records','assessments','assessment_scores','term_reports','risk_flags','support_interventions') AND c.relrowsecurity;
 IF n<>16 THEN RAISE EXCEPTION 'RLS missing on % of 16 tables',16-n; END IF;
 IF EXISTS(SELECT 1 FROM classes WHERE is_transition_grade IS DISTINCT FROM (grade_level IN (1,4,8,10))) THEN RAISE EXCEPTION 'Transition grade generated value mismatch'; END IF;
 IF (SELECT count(*) FROM classes WHERE is_transition_grade) <> (SELECT count(*) FROM classes WHERE grade_level IN (1,4,8,10)) THEN RAISE EXCEPTION 'Transition grade count mismatch'; END IF;
 IF (SELECT count(*) FROM subjects) < 12 THEN RAISE EXCEPTION 'Expected reference subjects for grades 1-12'; END IF;
END $$;
-- Explicit boundary checks: each must fail with check_violation.
DO $$ BEGIN
 BEGIN INSERT INTO classes(school_id,grade_level,section_name,academic_year) VALUES ('10000000-0000-4000-8000-000000000001',0,'BAD',2026); RAISE EXCEPTION 'grade 0 unexpectedly accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO classes(school_id,grade_level,section_name,academic_year) VALUES ('10000000-0000-4000-8000-000000000001',13,'BAD',2026); RAISE EXCEPTION 'grade 13 unexpectedly accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
-- Displayed for operator inspection.
SELECT tablename AS table_name, rowsecurity AS rls_enabled FROM pg_tables WHERE schemaname='public' ORDER BY tablename;
SELECT grade_level,is_transition_grade FROM classes ORDER BY grade_level;
