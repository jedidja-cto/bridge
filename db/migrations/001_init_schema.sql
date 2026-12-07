-- Bridge DATA-102 core schema. PostgreSQL 16; install into a dedicated database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE TABLE schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, region text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid
);
CREATE TABLE sponsors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid
);
CREATE TABLE school_sponsorships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), sponsor_id uuid NOT NULL REFERENCES sponsors(id),
  rate_per_learner numeric(10,2) NOT NULL DEFAULT 100.00 CHECK(rate_per_learner >= 0), starts_on date NOT NULL DEFAULT CURRENT_DATE, ends_on date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(school_id,sponsor_id,starts_on), CHECK(ends_on IS NULL OR ends_on >= starts_on)
);
CREATE TABLE academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), academic_year int NOT NULL,
  term_number int NOT NULL CHECK(term_number BETWEEN 1 AND 4), starts_on date NOT NULL, ends_on date NOT NULL, CHECK(ends_on >= starts_on),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(school_id,academic_year,term_number)
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid REFERENCES schools(id), sponsor_id uuid REFERENCES sponsors(id),
  role text NOT NULL CHECK(role IN ('teacher','principal','regional_officer','sponsor_admin')),
  region text, display_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid,
  CHECK ((role='sponsor_admin' AND sponsor_id IS NOT NULL) OR (role<>'sponsor_admin' AND school_id IS NOT NULL OR role='regional_officer'))
);
CREATE TABLE classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), grade_level int NOT NULL CHECK (grade_level BETWEEN 1 AND 12),
  section_name varchar(16) NOT NULL, academic_year int NOT NULL,
  is_transition_grade boolean GENERATED ALWAYS AS (grade_level IN (1,4,8,10)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(school_id,grade_level,section_name,academic_year)
);
CREATE TABLE subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
  phase text NOT NULL CHECK(phase IN ('junior_primary','senior_primary','junior_secondary','senior_secondary')),
  grade_level int NOT NULL CHECK(grade_level BETWEEN 1 AND 12),
  CHECK ((phase='junior_primary' AND grade_level BETWEEN 1 AND 3) OR (phase='senior_primary' AND grade_level BETWEEN 4 AND 7) OR (phase='junior_secondary' AND grade_level BETWEEN 8 AND 9) OR (phase='senior_secondary' AND grade_level BETWEEN 10 AND 12)),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid
);
CREATE TABLE learners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_number text NOT NULL,
  first_name text NOT NULL, last_name text NOT NULL, date_of_birth date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(school_id,learner_number)
);
CREATE TABLE class_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_id uuid NOT NULL REFERENCES learners(id), class_id uuid NOT NULL REFERENCES classes(id),
  enrolled_on date NOT NULL DEFAULT CURRENT_DATE, withdrawn_on date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(learner_id,class_id), CHECK(withdrawn_on IS NULL OR withdrawn_on>=enrolled_on)
);
CREATE TABLE subject_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_id uuid NOT NULL REFERENCES learners(id), subject_id uuid NOT NULL REFERENCES subjects(id), academic_year int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(learner_id,subject_id,academic_year)
);
CREATE TABLE attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_id uuid NOT NULL REFERENCES learners(id), class_id uuid NOT NULL REFERENCES classes(id), attendance_date date NOT NULL, status text NOT NULL CHECK(status IN ('Present','Absent (Excused)','Absent (Unexcused)','Late')), recorded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(learner_id,attendance_date)
);
CREATE TABLE assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), class_id uuid NOT NULL REFERENCES classes(id), subject_id uuid NOT NULL REFERENCES subjects(id), term_id uuid NOT NULL REFERENCES academic_terms(id), title text NOT NULL,
  assessment_type text NOT NULL CHECK(assessment_type IN ('Informal Competency Check','Class Activity','Homework Assignment','Topic Test','End-of-Term Exam')),
  max_score numeric(8,2) NOT NULL CHECK(max_score>0), due_on date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid
);
CREATE TABLE assessment_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), assessment_id uuid NOT NULL REFERENCES assessments(id), learner_id uuid NOT NULL REFERENCES learners(id), raw_score numeric(8,2) NOT NULL CHECK(raw_score>=0), is_competent boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(assessment_id,learner_id)
);
CREATE TABLE term_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_id uuid NOT NULL REFERENCES learners(id), term_id uuid NOT NULL REFERENCES academic_terms(id),
  term_average numeric(6,2), cass_average numeric(6,2), exam_average numeric(6,2), attendance_rate numeric(5,2) CHECK(attendance_rate BETWEEN 0 AND 100),
  promotion_readiness text CHECK(promotion_readiness IN ('On Track','Borderline Review','At Risk')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid, UNIQUE(learner_id,term_id)
);
CREATE TABLE risk_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_id uuid NOT NULL REFERENCES learners(id), term_id uuid REFERENCES academic_terms(id),
  severity text NOT NULL CHECK(severity IN ('Moderate','High','Critical')),
  category text NOT NULL CHECK(category IN ('Attendance Truancy','Chronic Absenteeism','Academic Failure','Transition Zone Failure')),
  details text, flagged_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid
);
CREATE TABLE support_interventions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id), learner_id uuid NOT NULL REFERENCES learners(id), risk_flag_id uuid REFERENCES risk_flags(id),
  intervention_type text NOT NULL CHECK(intervention_type IN ('Remedial Tutoring','Parent Outreach','Peer Study','Exam Prep')),
  target_review_date date NOT NULL, pre_intervention_score numeric(6,2), post_intervention_score numeric(6,2), status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed','cancelled')), notes text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  sync_version bigint NOT NULL DEFAULT 1, client_mutation_id uuid
);

-- Foreign-key lookup and offline replication indexes.
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='sync_version' LOOP
   EXECUTE format('CREATE INDEX %I ON %I (sync_version)', t.table_name||'_sync_version_idx', t.table_name);
   EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t.table_name||'_updated_at_trg', t.table_name);
 END LOOP;
END $$;
CREATE INDEX classes_transition_grade_idx ON classes(is_transition_grade);
CREATE INDEX school_sponsorships_sponsor_idx ON school_sponsorships(sponsor_id);
CREATE INDEX school_sponsorships_school_idx ON school_sponsorships(school_id);
CREATE INDEX academic_terms_school_idx ON academic_terms(school_id);
CREATE INDEX users_school_idx ON users(school_id);
CREATE INDEX users_sponsor_idx ON users(sponsor_id);
CREATE INDEX classes_school_idx ON classes(school_id);
CREATE INDEX learners_school_idx ON learners(school_id);
CREATE INDEX class_enrollments_school_idx ON class_enrollments(school_id);
CREATE INDEX class_enrollments_learner_idx ON class_enrollments(learner_id);
CREATE INDEX class_enrollments_class_idx ON class_enrollments(class_id);
CREATE INDEX subject_enrollments_school_idx ON subject_enrollments(school_id);
CREATE INDEX subject_enrollments_learner_idx ON subject_enrollments(learner_id);
CREATE INDEX subject_enrollments_subject_idx ON subject_enrollments(subject_id);
CREATE INDEX attendance_school_idx ON attendance_records(school_id);
CREATE INDEX attendance_learner_idx ON attendance_records(learner_id);
CREATE INDEX attendance_class_idx ON attendance_records(class_id);
CREATE INDEX attendance_recorded_by_idx ON attendance_records(recorded_by);
CREATE INDEX assessments_school_idx ON assessments(school_id);
CREATE INDEX assessments_class_idx ON assessments(class_id);
CREATE INDEX assessments_subject_idx ON assessments(subject_id);
CREATE INDEX assessments_term_idx ON assessments(term_id);
CREATE INDEX scores_school_idx ON assessment_scores(school_id);
CREATE INDEX scores_assessment_idx ON assessment_scores(assessment_id);
CREATE INDEX scores_learner_idx ON assessment_scores(learner_id);
CREATE INDEX reports_school_idx ON term_reports(school_id);
CREATE INDEX reports_learner_idx ON term_reports(learner_id);
CREATE INDEX reports_term_idx ON term_reports(term_id);
CREATE INDEX flags_school_idx ON risk_flags(school_id);
CREATE INDEX flags_learner_idx ON risk_flags(learner_id);
CREATE INDEX flags_term_idx ON risk_flags(term_id);
CREATE INDEX interventions_school_idx ON support_interventions(school_id);
CREATE INDEX interventions_learner_idx ON support_interventions(learner_id);
CREATE INDEX interventions_flag_idx ON support_interventions(risk_flag_id);
