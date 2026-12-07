CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END $$;

CREATE TABLE IF NOT EXISTS public.sync_operations (
  school_id uuid NOT NULL REFERENCES public.schools(id),
  op_id uuid NOT NULL,
  client_mutation_id uuid NOT NULL,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, op_id),
  UNIQUE (school_id, client_mutation_id)
);
CREATE TABLE IF NOT EXISTS public.sync_conflict_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES public.schools(id),
  op_id uuid NOT NULL,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  client_sync_version bigint NOT NULL,
  server_sync_version bigint NOT NULL,
  client_updated_at timestamptz,
  resolution text NOT NULL DEFAULT 'server_received_time_wins',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, op_id)
);
ALTER TABLE public.sync_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_operations FORCE ROW LEVEL SECURITY;
CREATE POLICY sync_operations_school ON public.sync_operations
  USING (public.bridge_is_school_member(school_id)) WITH CHECK (public.bridge_is_school_member(school_id));
ALTER TABLE public.sync_conflict_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_conflict_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY sync_conflict_logs_school ON public.sync_conflict_logs
  USING (public.bridge_is_school_member(school_id)) WITH CHECK (public.bridge_is_school_member(school_id));
REVOKE ALL ON public.sync_operations, public.sync_conflict_logs FROM PUBLIC, anon, authenticated;

-- The function owner can write the private dedupe/audit tables. Every target
-- write is explicitly constrained to the verified JWT school claim below.
CREATE OR REPLACE FUNCTION public.bridge_sync_batch(p_mutations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_school uuid := nullif(public.bridge_setting('bridge.school_id'), '')::uuid;
  v_role text := public.bridge_setting('bridge.role');
  m jsonb; p jsonb; t text; op uuid; cm uuid; rid uuid; ver bigint;
  current_ver bigint; v_conflict boolean; cols text; vals text; sets text; entity jsonb;
  processed jsonb := '[]'::jsonb; conflicts jsonb := '[]'::jsonb; deltas jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.bridge_setting('bridge.user_id') IS DISTINCT FROM auth.uid()::text
     OR v_school IS NULL OR v_role IS NULL OR v_role NOT IN ('teacher','principal') THEN
    RAISE EXCEPTION 'authenticated school membership required' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_mutations) <> 'array' OR jsonb_array_length(p_mutations) > 50 THEN
    RAISE EXCEPTION 'batch must be an array of at most 50 operations' USING ERRCODE='22023';
  END IF;
  FOR m IN SELECT value FROM jsonb_array_elements(p_mutations) LOOP
    op := (m->>'op_id')::uuid; cm := (m->>'client_mutation_id')::uuid;
    t := m->>'table_name'; rid := (m->>'record_id')::uuid;
    p := m->'payload'; ver := (m->>'client_sync_version')::bigint;
    IF t NOT IN ('academic_terms','classes','learners','class_enrollments','subject_enrollments','attendance_records','assessments','assessment_scores','term_reports','risk_flags','support_interventions') THEN
      RAISE EXCEPTION 'table is not sync writable' USING ERRCODE='22023';
    END IF;
    IF p->>'id' <> rid::text OR ver < 1 THEN RAISE EXCEPTION 'invalid record identity or version' USING ERRCODE='22023'; END IF;
    IF t='classes' AND (p ? 'grade_level') AND ((p->>'grade_level')::int NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'invalid grade level' USING ERRCODE='22023'; END IF;
    IF t='subjects' AND (p ? 'grade_level') AND ((p->>'grade_level')::int NOT BETWEEN 1 AND 12) THEN RAISE EXCEPTION 'invalid grade level' USING ERRCODE='22023'; END IF;
    IF t='assessment_scores' AND (p ? 'raw_score') AND ((p->>'raw_score')::numeric < 0) THEN RAISE EXCEPTION 'score cannot be negative' USING ERRCODE='22023'; END IF;
    IF t='attendance_records' AND p ? 'recorded_by' AND p->>'recorded_by' IS DISTINCT FROM public.bridge_setting('bridge.user_id') THEN
      p := jsonb_set(p, '{recorded_by}', to_jsonb(public.bridge_setting('bridge.user_id')), true);
    END IF;
    IF p ? 'school_id' AND p->>'school_id' IS DISTINCT FROM v_school::text THEN
      p := jsonb_set(p, '{school_id}', to_jsonb(v_school::text), true);
    ELSE p := jsonb_set(p, '{school_id}', to_jsonb(v_school::text), true); END IF;
    IF EXISTS (SELECT 1 FROM public.sync_operations WHERE school_id=v_school AND (op_id=op OR client_mutation_id=cm)) THEN
      processed := processed || jsonb_build_array(op); CONTINUE;
    END IF;
    EXECUTE format('SELECT sync_version FROM public.%I WHERE id=$1 AND school_id=$2 FOR UPDATE',t) INTO current_ver USING rid,v_school;
    v_conflict := current_ver IS NOT NULL AND ver <> current_ver + 1;
    IF v_conflict THEN
      INSERT INTO public.sync_conflict_logs(school_id,op_id,table_name,record_id,client_sync_version,server_sync_version,client_updated_at)
      VALUES(v_school,op,t,rid,ver,current_ver,nullif(p->>'updated_at','')::timestamptz) ON CONFLICT DO NOTHING;
      conflicts := conflicts || jsonb_build_array(jsonb_build_object('op_id',op,'record_id',rid,'table_name',t,'reason','stale_sync_version'));
      -- Score conflicts use the server's serialized receipt/update time as the
      -- trusted ordering key. Other records keep the current server version.
      IF t <> 'assessment_scores' THEN
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND school_id=$2',t) INTO entity USING rid,v_school;
        IF entity IS NOT NULL THEN deltas := deltas || jsonb_build_array(entity); END IF;
        INSERT INTO public.sync_operations(school_id,op_id,client_mutation_id,table_name,record_id) VALUES(v_school,op,cm,t,rid);
        processed := processed || jsonb_build_array(op);
        CONTINUE;
      END IF;
    END IF;
    p := jsonb_set(p,'{sync_version}',to_jsonb(COALESCE(current_ver,0)+1),true);
    p := jsonb_set(p,'{client_mutation_id}',to_jsonb(cm::text),true);
    p := jsonb_set(p,'{updated_at}',to_jsonb(clock_timestamp()),true);
    IF current_ver IS NULL THEN p := jsonb_set(p,'{created_at}',to_jsonb(clock_timestamp()),true); END IF;
    -- Column names are taken from the target table catalog, never from SQL text supplied by the client.
    SELECT string_agg(format('%I',key),','), string_agg(format('(jsonb_populate_record(NULL::public.%I,$1)).%I',t,key),',') INTO cols,vals
      FROM jsonb_object_keys(p) key JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=t AND c.column_name=key
      WHERE key NOT IN ('is_transition_grade');
    IF m->>'mutation_type'='update' OR (v_conflict AND m->>'mutation_type'<>'soft_delete') THEN
      SELECT string_agg(format('%I=(jsonb_populate_record(NULL::public.%I,$1)).%I',key,t,key),',') INTO sets FROM jsonb_object_keys(p) key
        JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=t AND c.column_name=key WHERE key NOT IN ('id','created_at','updated_at','is_transition_grade');
      EXECUTE format('UPDATE public.%I SET %s WHERE id=$2 AND school_id=$3',t,sets) USING p,rid,v_school;
    ELSIF m->>'mutation_type'='soft_delete' THEN
      EXECUTE format('UPDATE public.%I SET deleted_at=now(), sync_version=$1 WHERE id=$2 AND school_id=$3',t,COALESCE(current_ver,0)+1) USING COALESCE(current_ver,0)+1,rid,v_school;
    ELSE
      EXECUTE format('INSERT INTO public.%I (%s) SELECT %s ON CONFLICT (id) DO NOTHING',t,cols,vals) USING p;
    END IF;
    EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND school_id=$2',t) INTO entity USING rid,v_school;
    INSERT INTO public.sync_operations(school_id,op_id,client_mutation_id,table_name,record_id) VALUES(v_school,op,cm,t,rid);
    processed := processed || jsonb_build_array(op);
    IF entity IS NOT NULL THEN deltas := deltas || jsonb_build_array(entity); END IF;
  END LOOP;
  RETURN jsonb_build_object('processed_ops',processed,'conflict_items',conflicts,'delta_entities',deltas);
END $$;
GRANT EXECUTE ON FUNCTION public.bridge_sync_batch(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.bridge_sync_batch(jsonb) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.bridge_sync_delta(p_since timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE t text; rows jsonb; result jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.bridge_setting('bridge.user_id') IS DISTINCT FROM auth.uid()::text
     OR public.bridge_setting('bridge.school_id') IS NULL
     OR public.bridge_setting('bridge.role') IS NULL
     OR public.bridge_setting('bridge.role') NOT IN ('teacher','principal') THEN
    RAISE EXCEPTION 'authenticated school membership required' USING ERRCODE='42501';
  END IF;
  FOREACH t IN ARRAY ARRAY['academic_terms','classes','learners','class_enrollments','subject_enrollments','attendance_records','assessments','assessment_scores','term_reports','risk_flags','support_interventions'] LOOP
    -- The overlap makes the timestamp cursor resilient to a transaction that
    -- commits just after this pull snapshot; client merge is version-aware.
    EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) FROM public.%I x WHERE x.updated_at > $1 - interval ''1 minute''', t)
      INTO rows USING COALESCE(p_since, 'epoch'::timestamptz);
    result := result || rows;
  END LOOP;
  RETURN result;
END $$;
GRANT EXECUTE ON FUNCTION public.bridge_sync_delta(timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.bridge_sync_delta(timestamptz) FROM PUBLIC, anon;
