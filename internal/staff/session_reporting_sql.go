package staff

// Stored references have the form session-report/vN/policy-id/cohort-fingerprint.
const reportMethodNameSQL = `split_part(method_ref,'/',1) || '/' || split_part(method_ref,'/',2)`

// Save the data and disclosure populations under one PostgreSQL snapshot.
// The method reference keeps the approved policy and a fingerprint of cohort membership.
const saveSessionReportSQL = `
	WITH settings AS (
		SELECT c.*, f.timezone, $3::timestamptz AS source_cutoff,
		       ($3::timestamptz AT TIME ZONE f.timezone)::date AS source_date,
		       (c.analysis_cutoff_at AT TIME ZONE f.timezone)::date + $9::integer AS maturity_date
		FROM reporting_cohort c JOIN facility f ON f.id=c.facility_id
		WHERE (c.facility_id,c.id)=($1,$2)
	), cohort_sessions AS (
		SELECT s.*, CASE
			WHEN s.eligibility='included' AND NOT c.inclusion_window @> (lower(s.staffed_slot) AT TIME ZONE c.timezone)::date
				THEN 'excluded'
			ELSE s.eligibility END AS report_eligibility
		FROM reporting_cohort_session s JOIN settings c ON (s.facility_id,s.cohort_id)=(c.facility_id,c.id)
		WHERE s.captured_at <= c.analysis_cutoff_at
	), cohort_cases AS (
		SELECT p.* FROM reporting_cohort_case p JOIN settings c ON (p.facility_id,p.cohort_id)=(c.facility_id,c.id)
		WHERE p.captured_at <= c.analysis_cutoff_at
	), identity AS (
		SELECT encode(sha256(convert_to(jsonb_build_array(
			(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.session_id) FROM cohort_sessions s),
			(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.case_id) FROM cohort_cases p)
		)::text,'UTF8')),'hex') AS fingerprint
	), run AS (
		INSERT INTO report_run (facility_id,cohort_id,revision,source_as_of,method_ref,prepared_by)
		SELECT $1,$2,$4,$3,$5::text || '/' || $6::uuid::text || '/' || fingerprint,$7 FROM identity
		WHERE $4=1 OR $10=fingerprint
		RETURNING facility_id,id
	), staffed AS (
		SELECT * FROM cohort_sessions WHERE report_eligibility='included'
	), eligible AS (
		SELECT * FROM cohort_cases WHERE eligibility='included'
	), source_observations AS (
		SELECT o.id,o.epoch_id,o.observation_kind,o.source_locator
		FROM source_observation o CROSS JOIN settings c
		WHERE o.facility_id=c.facility_id AND o.recorded_at<=c.source_cutoff AND o.observed_at<=c.source_cutoff
	), register_latest AS (
		SELECT DISTINCT ON (r.register_entry_id) r.*
		FROM operative_register_revision r JOIN source_observations o ON o.id=r.source_observation_id
		CROSS JOIN settings c
		WHERE r.facility_id=c.facility_id AND r.recorded_at<=c.source_cutoff
		ORDER BY r.register_entry_id,r.revision DESC
	), comparable_register AS (
		SELECT r.* FROM register_latest r JOIN staffed s ON s.session_id=r.session_id
		JOIN eligible p ON p.case_id=r.case_id CROSS JOIN settings c
		WHERE r.happened_at<=c.analysis_cutoff_at
		  AND (r.disposition<>'completed' OR s.staffed_slot @> r.happened_at)
	), completed AS (
		SELECT * FROM comparable_register WHERE disposition='completed'
	), patient_operations AS (
		SELECT case_id,min(happened_at) AS first_operation
		FROM completed GROUP BY case_id
	), wait_summary AS (
		SELECT count(*) FILTER (WHERE p.entry_at<=o.first_operation) AS completed_known,
		       coalesce(sum(extract(epoch FROM (o.first_operation-p.entry_at))/86400)
		           FILTER (WHERE p.entry_at<=o.first_operation),0) AS completed_days,
		       count(*) FILTER (WHERE o.first_operation IS NOT NULL AND
		           (p.entry_at IS NULL OR p.entry_at>o.first_operation)) AS completed_unknown,
		       count(*) FILTER (WHERE o.first_operation IS NULL AND p.entry_at<=c.analysis_cutoff_at) AS waiting_known,
		       coalesce(sum(extract(epoch FROM (c.analysis_cutoff_at-p.entry_at))/86400)
		           FILTER (WHERE o.first_operation IS NULL AND p.entry_at<=c.analysis_cutoff_at),0) AS waiting_days,
		       count(*) FILTER (WHERE o.first_operation IS NULL AND
		           (p.entry_at IS NULL OR p.entry_at>c.analysis_cutoff_at)) AS waiting_unknown
		FROM eligible p LEFT JOIN patient_operations o ON o.case_id=p.case_id CROSS JOIN settings c
	), slot_latest AS (
		SELECT DISTINCT ON (s.move_id,s.endpoint_kind) s.*
		FROM slot_disposition s JOIN source_observations o ON o.id=s.source_observation_id
		CROSS JOIN settings c WHERE s.facility_id=c.facility_id AND s.recorded_at<=c.source_cutoff
		ORDER BY s.move_id,s.endpoint_kind,s.revision DESC
	), move_slots AS (
		SELECT m.case_id, s.disposition IS NULL OR s.disposition='unresolved' OR
		       (s.disposition='completed' AND current_register.id IS NULL) AS unresolved
		FROM settings c JOIN booking_move m ON m.facility_id=c.facility_id
		JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
		CROSS JOIN LATERAL (VALUES ('origin',o.origin_endpoint_id),('destination',o.destination_endpoint_id)) endpoint(kind,id)
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(m.facility_id,endpoint.id)
		JOIN staffed scope ON scope.session_id=e.session_id AND scope.staffed_slot @> lower(e.slot)
		LEFT JOIN slot_latest s ON (s.move_id,s.endpoint_kind)=(m.id,endpoint.kind)
		LEFT JOIN register_latest current_register ON current_register.id=s.register_revision_id
		  AND current_register.disposition='completed' AND current_register.happened_at<=c.analysis_cutoff_at
		WHERE m.submitted_at<=c.analysis_cutoff_at
	), visible_settlements AS (
		SELECT settled.* FROM finance_settlement settled
		JOIN source_observations o ON o.id=settled.source_observation_id CROSS JOIN settings c
		WHERE settled.facility_id=c.facility_id AND settled.recorded_at<=c.source_cutoff
	), visible_postings AS (
		SELECT p.*,coalesce(s.settled_on,p.settled_on) AS effective_settlement
		FROM finance_posting p JOIN source_observations o ON o.id=p.source_observation_id
		LEFT JOIN visible_settlements s ON (s.facility_id,s.posting_id)=(p.facility_id,p.id)
		CROSS JOIN settings c
		WHERE p.facility_id=c.facility_id AND p.recorded_at<=c.source_cutoff AND p.posted_on<=c.source_date
	), outcome_source_links AS (
		SELECT r.source_observation_id FROM operative_register_revision r CROSS JOIN settings c
		WHERE r.facility_id=c.facility_id AND r.recorded_at<=c.source_cutoff
		UNION ALL SELECT source_observation_id FROM visible_postings
		UNION ALL SELECT source_observation_id FROM visible_settlements
	), witnessed_outcomes AS (
		SELECT id,epoch_id,source_locator,
		       CASE observation_kind WHEN 'outcome_register' THEN 'register' ELSE 'finance' END AS record_kind
		FROM source_observations WHERE observation_kind IN ('outcome_register','outcome_finance')
	), linked_references AS (
		SELECT DISTINCT o.record_kind,o.epoch_id,o.source_locator
		FROM witnessed_outcomes o JOIN outcome_source_links l ON l.source_observation_id=o.id
	), known_discrepancies AS (
		SELECT d.record_kind,o.epoch_id,d.source_ref AS source_locator,
		       d.resolved_at IS NOT NULL AND d.resolved_at<=c.source_cutoff AS resolved
		FROM outcome_discrepancy d JOIN source_observations o ON o.id=d.source_observation_id
		CROSS JOIN settings c
		WHERE d.facility_id=c.facility_id AND d.opened_at<=c.source_cutoff
	), potential_unresolved AS (
		SELECT record_kind,epoch_id,source_locator FROM known_discrepancies WHERE NOT resolved
		UNION
		SELECT o.record_kind,o.epoch_id,o.source_locator
		FROM witnessed_outcomes o
		WHERE NOT EXISTS (
		    SELECT FROM known_discrepancies d WHERE d.resolved
		      AND (d.record_kind,d.epoch_id,d.source_locator)=(o.record_kind,o.epoch_id,o.source_locator)
		)
	), discrepancy_summary AS (
		SELECT count(*) FILTER (WHERE record_kind='register') AS register_count,
		       count(*) FILTER (WHERE record_kind='finance') AS finance_count
		FROM potential_unresolved u WHERE NOT EXISTS (
		    SELECT FROM linked_references l
		    WHERE (l.record_kind,l.epoch_id,l.source_locator)=(u.record_kind,u.epoch_id,u.source_locator)
		)
	), ledger_links AS (
		SELECT p.*, coalesce(o.kind,p.kind) AS original_kind, c.maturity_date,
		       c.source_date, p.currency=$8 AS in_currency,
		       coalesce(p.effective_settlement<=c.source_date AND
		           (p.reverses_posting_id IS NULL OR o.effective_settlement<=c.source_date),false) AS collection_settled
		FROM visible_postings p
		JOIN eligible a ON a.case_id=p.case_id
		LEFT JOIN visible_postings o ON (o.facility_id,o.id)=(p.facility_id,p.reverses_posting_id)
		CROSS JOIN settings c
		WHERE p.reverses_posting_id IS NULL OR o.id IS NOT NULL
	), ledger_summary AS (
		SELECT count(DISTINCT case_id) FILTER (WHERE in_currency AND source_date>=maturity_date
		           AND original_kind='collection' AND collection_settled) AS collections_cases,
		       coalesce(sum(amount_minor) FILTER (WHERE in_currency AND source_date>=maturity_date
		           AND original_kind='collection' AND collection_settled),0) AS collections,
		       count(DISTINCT case_id) FILTER (WHERE in_currency AND source_date>=maturity_date
		           AND original_kind<>'collection') AS costs_cases,
		       coalesce(sum(amount_minor) FILTER (WHERE in_currency AND source_date>=maturity_date
		           AND original_kind<>'collection'),0) AS costs,
		       count(*) FILTER (WHERE NOT in_currency) AS other_currency,
		       count(DISTINCT case_id) FILTER (WHERE NOT in_currency) AS other_currency_cases,
		       count(*) FILTER (WHERE in_currency AND (source_date<maturity_date OR
		           (original_kind='collection' AND NOT collection_settled))) AS immature,
		       count(DISTINCT case_id) FILTER (WHERE in_currency AND (source_date<maturity_date OR
		           (original_kind='collection' AND NOT collection_settled))) AS immature_cases
		FROM ledger_links
	), counts AS (
		SELECT (SELECT count(*) FROM staffed) AS sessions,
		       (SELECT coalesce(sum(extract(epoch FROM (upper(staffed_slot)-lower(staffed_slot)))/3600),0) FROM staffed) AS hours,
		       (SELECT count(*) FROM cohort_sessions WHERE report_eligibility='excluded') AS omitted_sessions,
		       (SELECT count(*) FROM cohort_sessions WHERE report_eligibility='missing_evidence') AS unknown_sessions,
		       (SELECT count(*) FROM eligible) AS cases,
		       (SELECT count(*) FROM cohort_cases WHERE eligibility='excluded') AS omitted_cases,
		       (SELECT count(*) FROM cohort_cases WHERE eligibility='missing_evidence') AS unknown_cases,
		       (SELECT count(*) FROM completed) AS operations,
		       (SELECT count(*) FROM patient_operations) AS operated_cases,
		       (SELECT count(*) FROM eligible e WHERE NOT EXISTS (
		           SELECT FROM comparable_register r WHERE r.case_id=e.case_id AND r.disposition<>'voided'
		       )) AS cases_without_register,
		       (SELECT count(*) FROM move_slots) AS move_endpoints,
		       (SELECT count(DISTINCT case_id) FROM move_slots) AS move_cases,
		       (SELECT count(*) FROM move_slots WHERE unresolved) AS unresolved_move_slots,
		       (SELECT count(DISTINCT case_id) FROM move_slots WHERE unresolved) AS unresolved_move_cases,
		       (SELECT count(DISTINCT case_id) FROM move_slots WHERE NOT unresolved) AS resolved_move_cases,
		       wait_summary.*, discrepancy_summary.*, ledger_summary.*
		FROM wait_summary CROSS JOIN discrepancy_summary CROSS JOIN ledger_summary
	), measures AS (
		SELECT metric,unit,numerator,denominator,excluded_count,missing_count,privacy_count
		FROM counts c CROSS JOIN LATERAL (VALUES
			('completed_operations_per_staffed_session','operations/session',operations,sessions,omitted_sessions,unknown_sessions,
				least(sessions,cases,nullif(operated_cases,0),nullif(cases-operated_cases,0))),
			('completed_operations_per_staffed_hour','operations/hour',operations,hours,omitted_sessions,unknown_sessions,
				least(sessions,cases,nullif(operated_cases,0),nullif(cases-operated_cases,0))),
			('cases_without_register_outcome','cases',cases_without_register,cases,omitted_cases,unknown_cases,
				least(cases,nullif(cases_without_register,0),nullif(cases-cases_without_register,0))),
			('unresolved_register_links','source_records',register_count,0,0,0,register_count),
			('unresolved_finance_links','source_records',finance_count,0,0,0,finance_count),
			('unresolved_move_slot_dispositions','move_endpoints',unresolved_move_slots,move_endpoints,0,0,
				least(move_cases,nullif(unresolved_move_cases,0),nullif(resolved_move_cases,0))),
			('completed_patient_wait_days','days/case',completed_days,completed_known,omitted_cases,completed_unknown+unknown_cases,
				least(cases,completed_known,nullif(cases-completed_known,0))),
			('censored_patient_wait_days','days/case',waiting_days,waiting_known,omitted_cases,waiting_unknown+unknown_cases,
				least(cases,waiting_known,nullif(cases-waiting_known,0))),
			('settled_facility_collections',$8 || ' minor',collections,cases,other_currency,immature,
				least(cases,collections_cases,nullif(cases-collections_cases,0),nullif(other_currency_cases,0),nullif(immature_cases,0))),
			('posted_facility_costs',$8 || ' minor',costs,cases,other_currency,immature,
				least(cases,costs_cases,nullif(cases-costs_cases,0),nullif(other_currency_cases,0),nullif(immature_cases,0)))
		) AS m(metric,unit,numerator,denominator,excluded_count,missing_count,privacy_count)
	), saved_measures AS (
		INSERT INTO report_measure (facility_id,run_id,metric_key,stratum_key,unit,numerator,denominator,excluded_count,missing_count)
		SELECT r.facility_id,r.id,m.metric,'all',m.unit,m.numerator,m.denominator,m.excluded_count,m.missing_count
		FROM run r CROSS JOIN measures m
		UNION ALL
		SELECT r.facility_id,r.id,m.metric,'disclosure_population','subjects',
		       least(m.privacy_count,nullif(m.excluded_count,0),nullif(m.missing_count,0)),0,0,0
		FROM run r CROSS JOIN measures m
	)
	SELECT id FROM run
`

const sessionReportDetailSQL = `
	WITH chosen AS (
		SELECT r.*, ` + reportMethodNameSQL + ` AS method FROM report_run r WHERE (r.facility_id,r.cohort_id)=($1,$2)
		  AND ($3=0 OR r.revision=$3) AND (` + reportMethodNameSQL + `)=ANY($5::text[])
		ORDER BY r.revision DESC LIMIT 1
	)
	SELECT jsonb_build_object(
		'runId',r.id,'cohortId',c.id,'cohortKey',c.cohort_key,'definitionRef',c.definition_ref,
		'windowStart',lower(c.inclusion_window),'windowEndExclusive',upper(c.inclusion_window),
		'analysisCutoff',c.analysis_cutoff_at,'sourceAsOf',r.source_as_of,'revision',r.revision,
		'method',r.method,'policyId',p.id,'preparedAt',r.prepared_at,
		'measures',m.rows
	)
	FROM chosen r JOIN reporting_cohort c ON (c.facility_id,c.id)=(r.facility_id,r.cohort_id)
	JOIN site_policy p ON p.facility_id=r.facility_id AND p.id::text=split_part(r.method_ref,'/',3)
	JOIN site_control current_policy ON current_policy.facility_id=r.facility_id
	CROSS JOIN LATERAL (
		SELECT jsonb_agg(CASE
			WHEN current_policy.policy_id<>$6::uuid OR d.numerator IS NULL
			  OR d.numerator < greatest($4,(p.rules->>'reportingMinimumCellSize')::integer)
			THEN jsonb_build_object('metric',m.metric_key,'unit',m.unit,'suppressed',true)
			ELSE jsonb_build_object('metric',m.metric_key,'unit',m.unit,'suppressed',false,
				'numerator',trim_scale(m.numerator)::text,'denominator',trim_scale(m.denominator)::text,
				'excludedCount',m.excluded_count,'missingCount',m.missing_count)
		END ORDER BY m.metric_key) AS rows
		FROM report_measure m LEFT JOIN report_measure d ON
			(d.facility_id,d.run_id,d.metric_key,d.stratum_key)=(m.facility_id,m.run_id,m.metric_key,'disclosure_population')
		WHERE (m.facility_id,m.run_id,m.stratum_key)=(r.facility_id,r.id,'all')
	) m
`
