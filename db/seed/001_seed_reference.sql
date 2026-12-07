-- Idempotent Bridge pilot reference and roster data (local/dev use only).
INSERT INTO schools(id,name,region) VALUES ('10000000-0000-4000-8000-000000000001','Bridge Pilot School','North') ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,region=EXCLUDED.region;
INSERT INTO sponsors(id,name) VALUES ('20000000-0000-4000-8000-000000000001','Bridge Pilot Sponsor') ON CONFLICT(id) DO NOTHING;
INSERT INTO school_sponsorships(school_id,sponsor_id,starts_on) VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','2026-01-01') ON CONFLICT(school_id,sponsor_id,starts_on) DO NOTHING;
INSERT INTO academic_terms(id,school_id,academic_year,term_number,starts_on,ends_on)
SELECT ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'10000000-0000-4000-8000-000000000001',2026,n,
       make_date(2026,1+(n-1)*3,1), (make_date(2026,1+(n-1)*3,1)+interval '2 months 27 days')::date FROM generate_series(1,4) n
ON CONFLICT(school_id,academic_year,term_number) DO NOTHING;
INSERT INTO subjects(code,name,phase,grade_level)
SELECT 'G'||g||'-CORE','Grade '||g||' Core',CASE WHEN g BETWEEN 1 AND 3 THEN 'junior_primary' WHEN g BETWEEN 4 AND 7 THEN 'senior_primary' WHEN g BETWEEN 8 AND 9 THEN 'junior_secondary' ELSE 'senior_secondary' END,g FROM generate_series(1,12) g
ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,phase=EXCLUDED.phase,grade_level=EXCLUDED.grade_level;
UPDATE subjects SET phase=CASE WHEN grade_level BETWEEN 1 AND 3 THEN 'junior_primary' WHEN grade_level BETWEEN 4 AND 7 THEN 'senior_primary' WHEN grade_level BETWEEN 8 AND 9 THEN 'junior_secondary' ELSE 'senior_secondary' END
WHERE code LIKE 'G%-CORE';
INSERT INTO classes(id,school_id,grade_level,section_name,academic_year)
SELECT ('40000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,'10000000-0000-4000-8000-000000000001',g,'A',2026 FROM unnest(ARRAY[1,4,8,10]) g
ON CONFLICT(school_id,grade_level,section_name,academic_year) DO NOTHING;
INSERT INTO learners(id,school_id,learner_number,first_name,last_name,date_of_birth)
SELECT ('50000000-0000-4000-8000-'||lpad(g::text,8,'0')||lpad(n::text,4,'0'))::uuid,
'10000000-0000-4000-8000-000000000001','P'||g||'-'||n,'Learner','Pilot '||g||'-'||n,make_date(2026-g-6,6,1)
FROM unnest(ARRAY[1,4,8,10]) g CROSS JOIN generate_series(1,5) n
ON CONFLICT(school_id,learner_number) DO NOTHING;
INSERT INTO class_enrollments(school_id,learner_id,class_id)
SELECT l.school_id,l.id,c.id FROM learners l JOIN classes c ON c.school_id=l.school_id AND c.grade_level=substring(split_part(l.learner_number,'-',1) from 2)::int
WHERE l.school_id='10000000-0000-4000-8000-000000000001'
ON CONFLICT(learner_id,class_id) DO NOTHING;
