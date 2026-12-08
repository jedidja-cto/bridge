-- Read the signed claims when an application transaction has not set an override.
-- Existing explicit bridge.* settings remain authoritative for RPC transactions.
CREATE OR REPLACE FUNCTION public.bridge_setting(name text) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting(name,true),''),CASE name
    WHEN 'bridge.user_id' THEN auth.jwt()->>'user_id'
    WHEN 'bridge.school_id' THEN auth.jwt()->>'school_id'
    WHEN 'bridge.role' THEN auth.jwt()->>'role'
    WHEN 'bridge.region' THEN auth.jwt()->>'region'
    WHEN 'bridge.sponsor_id' THEN auth.jwt()->>'sponsor_id'
    ELSE NULL END)
$$;

-- Priority 7: privacy-safe sponsored cohort aggregates, with no learner identifiers.
CREATE OR REPLACE VIEW public.sponsor_cohort_metrics_view AS
WITH sponsored AS (
  SELECT sp.school_id, s.name AS school_name, sp.sponsor_id
  FROM public.school_sponsorships sp
  JOIN public.schools s ON s.id=sp.school_id
  WHERE sp.deleted_at IS NULL AND (sp.ends_on IS NULL OR sp.ends_on>=CURRENT_DATE)
), cohort AS (
  SELECT DISTINCT l.id AS learner_id, l.school_id, c.academic_year, c.grade_level, s.school_name, s.sponsor_id
  FROM public.learners l
  JOIN public.class_enrollments ce ON ce.learner_id=l.id AND ce.deleted_at IS NULL AND ce.withdrawn_on IS NULL
  JOIN public.classes c ON c.id=ce.class_id AND c.deleted_at IS NULL
  JOIN sponsored s ON s.school_id=l.school_id
  WHERE l.deleted_at IS NULL AND s.sponsor_id::text=public.bridge_setting('bridge.sponsor_id')
    AND public.bridge_setting('bridge.role')='sponsor_admin'
), latest_reports AS (
  SELECT DISTINCT ON (tr.learner_id) tr.learner_id,tr.term_average,tr.attendance_rate,tr.promotion_readiness
  FROM public.term_reports tr JOIN public.academic_terms at ON at.id=tr.term_id JOIN cohort c ON c.learner_id=tr.learner_id
  WHERE tr.deleted_at IS NULL ORDER BY tr.learner_id,at.academic_year DESC,at.term_number DESC
), intervention_totals AS (
  SELECT si.learner_id,count(DISTINCT si.id) AS total,count(DISTINCT si.id) FILTER (WHERE si.status='completed') AS completed
  FROM public.support_interventions si JOIN cohort c ON c.learner_id=si.learner_id
  WHERE si.deleted_at IS NULL GROUP BY si.learner_id
), joined AS (
  SELECT c.school_id,c.school_name,c.academic_year,c.grade_level,c.learner_id,
    lr.term_average,lr.attendance_rate,lr.promotion_readiness,
    COALESCE(it.total,0) AS intervention_total,COALESCE(it.completed,0) AS intervention_completed
  FROM cohort c LEFT JOIN latest_reports lr ON lr.learner_id=c.learner_id
  LEFT JOIN intervention_totals it ON it.learner_id=c.learner_id
)
SELECT school_id,school_name,academic_year,grade_level,count(DISTINCT learner_id) AS learner_count,
  round(avg(term_average),2) AS average_term_score,round(avg(attendance_rate),2) AS average_attendance_rate,
  (SELECT count(*) FROM public.risk_flags rf WHERE rf.school_id=j.school_id AND rf.deleted_at IS NULL AND rf.resolved_at IS NULL) AS active_risk_flag_count,
  count(*) FILTER (WHERE promotion_readiness='On Track') AS on_track_count,
  count(*) FILTER (WHERE promotion_readiness='Borderline Review') AS borderline_review_count,
  count(*) FILTER (WHERE promotion_readiness='At Risk') AS at_risk_count,
  round(100.0*sum(intervention_completed)/nullif(sum(intervention_total),0),2) AS intervention_completion_rate
FROM joined j GROUP BY school_id,school_name,academic_year,grade_level
HAVING count(DISTINCT learner_id)>=5;
ALTER VIEW public.sponsor_cohort_metrics_view SET (security_barrier=true);
REVOKE ALL ON public.sponsor_cohort_metrics_view FROM anon;
GRANT SELECT ON public.sponsor_cohort_metrics_view TO authenticated;
