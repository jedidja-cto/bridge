-- App sets these transaction-local settings from its verified identity claims:
-- bridge.user_id, bridge.school_id, bridge.role, bridge.region, bridge.sponsor_id.
CREATE OR REPLACE FUNCTION bridge_setting(name text) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting(name, true),'')
$$;
CREATE OR REPLACE FUNCTION bridge_is_school_member(row_school uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT bridge_setting('bridge.school_id') = row_school::text
   AND bridge_setting('bridge.role') IN ('teacher','principal','regional_officer')
$$;
CREATE OR REPLACE FUNCTION bridge_can_read_school(row_school uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT bridge_is_school_member(row_school)
   OR (bridge_setting('bridge.role')='regional_officer' AND EXISTS
       (SELECT 1 FROM schools s WHERE s.id=row_school AND s.region=bridge_setting('bridge.region')))
$$;

DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='sync_version' LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
   IF t='schools' THEN
     EXECUTE 'CREATE POLICY school_read ON schools FOR SELECT USING (id::text=bridge_setting(''bridge.school_id'') OR (bridge_setting(''bridge.role'')=''regional_officer'' AND region=bridge_setting(''bridge.region'')))';
     EXECUTE 'CREATE POLICY school_write ON schools FOR ALL USING (id::text=bridge_setting(''bridge.school_id'') AND bridge_setting(''bridge.role'')=''principal'') WITH CHECK (id::text=bridge_setting(''bridge.school_id'') AND bridge_setting(''bridge.role'')=''principal'')';
   ELSIF t='sponsors' THEN
     EXECUTE 'CREATE POLICY sponsor_admin_read ON sponsors FOR SELECT USING (id::text=bridge_setting(''bridge.sponsor_id'') AND bridge_setting(''bridge.role'')=''sponsor_admin'')';
     EXECUTE 'CREATE POLICY sponsor_admin_write ON sponsors FOR ALL USING (id::text=bridge_setting(''bridge.sponsor_id'') AND bridge_setting(''bridge.role'')=''sponsor_admin'') WITH CHECK (id::text=bridge_setting(''bridge.sponsor_id'') AND bridge_setting(''bridge.role'')=''sponsor_admin'')';
   ELSIF t='school_sponsorships' THEN
     EXECUTE 'CREATE POLICY sponsorship_read ON school_sponsorships FOR SELECT USING (bridge_can_read_school(school_id) OR (sponsor_id::text=bridge_setting(''bridge.sponsor_id'') AND bridge_setting(''bridge.role'')=''sponsor_admin''))';
     EXECUTE 'CREATE POLICY sponsorship_write ON school_sponsorships FOR ALL USING (bridge_is_school_member(school_id) AND bridge_setting(''bridge.role'')=''principal'') WITH CHECK (bridge_is_school_member(school_id) AND bridge_setting(''bridge.role'')=''principal'')';
   ELSIF t='users' THEN
     EXECUTE 'CREATE POLICY users_read ON users FOR SELECT USING ((school_id IS NOT NULL AND bridge_can_read_school(school_id)) OR (role=''sponsor_admin'' AND sponsor_id::text=bridge_setting(''bridge.sponsor_id'') AND bridge_setting(''bridge.role'')=''sponsor_admin''))';
     EXECUTE 'CREATE POLICY users_write ON users FOR ALL USING (school_id IS NOT NULL AND bridge_is_school_member(school_id) AND bridge_setting(''bridge.role'')=''principal'') WITH CHECK (school_id IS NOT NULL AND bridge_is_school_member(school_id) AND bridge_setting(''bridge.role'')=''principal'')';
   ELSIF t='subjects' THEN
     EXECUTE 'CREATE POLICY reference_subjects_read ON subjects FOR SELECT USING (bridge_setting(''bridge.role'') IN (''teacher'',''principal'',''regional_officer''))';
   ELSE
     EXECUTE format('CREATE POLICY scoped_read ON %I FOR SELECT USING (bridge_can_read_school(school_id))',t);
     EXECUTE format('CREATE POLICY scoped_write ON %I FOR ALL USING (bridge_is_school_member(school_id) AND bridge_setting(''bridge.role'') IN (''teacher'',''principal'')) WITH CHECK (bridge_is_school_member(school_id) AND bridge_setting(''bridge.role'') IN (''teacher'',''principal''))',t);
   END IF;
 END LOOP;
END $$;

-- Views are security-invoker so underlying RLS remains enforced. Sponsors see cohort aggregates only.
CREATE VIEW sponsor_cohort_metrics_view AS
WITH cohort AS (
 SELECT l.school_id, s.name AS school_name, c.academic_year, c.grade_level,
        count(DISTINCT l.id) AS learner_count,
        round(avg(tr.term_average),2) AS average_term_score,
        round(avg(tr.attendance_rate),2) AS average_attendance_rate,
        count(DISTINCT rf.id) FILTER (WHERE rf.deleted_at IS NULL) AS active_risk_flag_count
 FROM learners l JOIN schools s ON s.id=l.school_id
 JOIN school_sponsorships sp ON sp.school_id=l.school_id AND sp.deleted_at IS NULL
 JOIN class_enrollments ce ON ce.learner_id=l.id AND ce.school_id=l.school_id
 JOIN classes c ON c.id=ce.class_id AND c.school_id=l.school_id
 LEFT JOIN term_reports tr ON tr.learner_id=l.id AND tr.school_id=l.school_id AND tr.deleted_at IS NULL
 LEFT JOIN risk_flags rf ON rf.learner_id=l.id AND rf.school_id=l.school_id
 WHERE l.deleted_at IS NULL AND ce.deleted_at IS NULL
   AND sp.sponsor_id::text=bridge_setting('bridge.sponsor_id')
   AND bridge_setting('bridge.role')='sponsor_admin'
 GROUP BY l.school_id,s.name,c.academic_year,c.grade_level
)
SELECT school_id,school_name,academic_year,grade_level,learner_count,
       average_term_score,average_attendance_rate,active_risk_flag_count
FROM cohort WHERE learner_count >= 5;
REVOKE ALL ON learners FROM PUBLIC;
REVOKE ALL ON sponsor_cohort_metrics_view FROM PUBLIC;
GRANT SELECT ON sponsor_cohort_metrics_view TO authenticated;
