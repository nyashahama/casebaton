package staff

// Evaluate the permitted cases against one opening and policy snapshot. Readiness is based on staff evidence.
const openingCandidatesSQL = `
WITH target AS MATERIALIZED (
    SELECT o.*,sc.offers_enabled
    FROM opening_review o JOIN site_control sc ON sc.facility_id=o.facility_id
    WHERE (o.facility_id,o.id,sc.policy_id)=($1,$2,$4)
      AND ($10::bigint IS NULL OR o.version=$10)
), permitted AS MATERIALIZED (
    SELECT c.*,p.decision,p.version AS permission_version,p.preferred_dates,p.restrictions_ref,
           coalesce(array_position($5::text[],c.priority),cardinality($5)+1) AS tier
    FROM target o JOIN operative_case c ON c.facility_id=o.facility_id
    JOIN LATERAL (
        SELECT decision,version,preferred_dates,restrictions_ref FROM reserve_permission p
        WHERE (p.facility_id,p.case_id)=(c.facility_id,c.id) ORDER BY p.version DESC LIMIT 1
    ) p ON true
    WHERE c.id IS DISTINCT FROM o.displaced_case_id AND staff_allowed($3,'view_case','case',c.id)
), reviewed AS (
    SELECT c.*,origin.booking_id,
        array_remove(ARRAY[
            o.hold_reason,
            CASE WHEN c.decision <> 'opted_in' THEN 'reserve_withdrawn' END,
            CASE WHEN c.preferred_dates IS NOT NULL AND NOT c.preferred_dates @> o.service_date THEN 'outside_preferred_dates' END,
            CASE WHEN c.restrictions_ref IS NOT NULL THEN 'preferences_need_review' END,
            CASE WHEN c.tier>cardinality($5) THEN 'priority_unmapped' END,
            CASE
                WHEN origin.matches>1 THEN 'origin_ambiguous'
                WHEN origin.booking_id IS NULL AND NOT coalesce(waiting.verified,false) THEN 'origin_unverified'
                WHEN origin.booking_id IS NOT NULL AND NOT origin.verified THEN 'origin_needs_review'
                WHEN origin.booking_id IS NOT NULL AND lower(origin.slot)<upper(o.slot) THEN 'opening_not_earlier'
                WHEN origin.booking_id IS NOT NULL AND origin.surgeon_id<>o.surgeon_id THEN 'surgeon_mismatch'
            END,
            CASE WHEN EXISTS (SELECT FROM offer_pause p WHERE p.facility_id=c.facility_id AND p.released_at IS NULL
                      AND (p.case_id=c.id OR p.session_id IN (o.session_id,origin.session_id))) THEN 'offers_paused' END,
            CASE WHEN has_contact_hold(c.facility_id,c.id) THEN 'contact_hold' END,
            CASE WHEN EXISTS (SELECT FROM offer_person_claim claim WHERE (claim.facility_id,claim.person_id)=(c.facility_id,c.person_id)
                      AND claim.released_at IS NULL) THEN 'patient_claimed' END,
            CASE WHEN EXISTS (SELECT FROM offer_resource_claim claim WHERE claim.facility_id=c.facility_id
                      AND claim.released_at IS NULL AND (
                          (claim.slot && o.slot AND ((claim.resource_kind='room' AND claim.resource_id=o.room_id)
                           OR (claim.resource_kind='surgeon' AND claim.resource_id=o.surgeon_id)))
                          OR (claim.slot && origin.slot AND ((claim.resource_kind='room' AND claim.resource_id=origin.room_id)
                           OR (claim.resource_kind='surgeon' AND claim.resource_id=origin.surgeon_id))))) THEN 'resource_claimed' END,
            CASE WHEN NOT EXISTS (
                SELECT FROM work_task t JOIN readiness_evidence e ON (e.facility_id,e.id)=(t.facility_id,t.evidence_id)
                WHERE (t.facility_id,t.case_id,t.opening_id,t.requirement_kind)=(c.facility_id,c.id,o.id,'funding')
                  AND t.state='resolved' AND e.opening_id=o.id AND funding_applies(t,e.id)
                  AND NOT EXISTS (
                      SELECT FROM readiness_evidence adverse
                      WHERE (adverse.facility_id,adverse.case_id,adverse.opening_id,adverse.kind)=(e.facility_id,e.case_id,e.opening_id,'funding')
                        AND adverse.status IN ('denied','withdrawn','needs_review','unavailable')
                        AND adverse.recorded_at>=e.recorded_at
                        AND NOT EXISTS (SELECT FROM readiness_evidence newer
                            WHERE (newer.facility_id,newer.supersedes_id)=(adverse.facility_id,adverse.id))
                  )
            ) THEN 'funding_required' END
        ],NULL::text) || coalesce(checks.missing,ARRAY[]::text[]) AS blockers
    FROM permitted c JOIN target o ON o.facility_id=c.facility_id
    LEFT JOIN LATERAL (
        SELECT b.id AS booking_id,ob.slot,ob.room_id,ob.surgeon_id,ob.session_id,count(*) OVER () AS matches,
               ep.active AND ep.source_id=s.source_id AND src.list_max_age IS NOT NULL
               AND s.slot @> ob.slot AND s.room_id=ob.room_id
               AND obs.observed_at<=statement_timestamp() AND obs.observed_at+src.list_max_age>statement_timestamp()
               AND (ob.listed_procedure,ob.listed_side)=(c.procedure_code,c.side)
               AND NOT EXISTS (SELECT FROM source_issue i WHERE (i.facility_id,i.session_id)=(c.facility_id,ob.session_id)
                   AND i.resolved_at IS NULL AND (i.booking_id IS NULL OR i.booking_id=b.id)) AS verified
        FROM booking b JOIN booking_observation ob ON (ob.facility_id,ob.id)=(b.facility_id,b.current_observation_id)
        JOIN theatre_session s ON (s.facility_id,s.id)=(ob.facility_id,ob.session_id)
        JOIN source_observation obs ON (obs.facility_id,obs.id)=(ob.facility_id,ob.source_observation_id)
        JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
        JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
        WHERE (b.facility_id,b.case_id)=(c.facility_id,c.id) AND ob.disposition='booked'
        ORDER BY lower(ob.slot),b.id LIMIT 1
    ) origin ON true
    LEFT JOIN LATERAL (
        SELECT e.disposition='waiting' AND e.waiting_list_ref=c.waiting_list_ref AND ep.active
               AND obs.observed_at<=statement_timestamp() AND obs.observed_at+src.list_max_age>statement_timestamp() AS verified
        FROM booking_endpoint e
        JOIN source_observation obs ON (obs.facility_id,obs.id)=(e.facility_id,e.source_observation_id)
        JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
        JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
        WHERE (e.facility_id,e.case_id)=(c.facility_id,c.id) AND e.disposition IN ('waiting','placed')
        ORDER BY obs.observed_at DESC,e.observed_at DESC,e.id LIMIT 1
    ) waiting ON origin.booking_id IS NULL
    LEFT JOIN LATERAL (
        SELECT array_agg(rule.kind||'_required' ORDER BY rule.kind)
            FILTER (WHERE NOT coalesce(proof.current,false)) AS missing
        FROM jsonb_to_recordset($6::jsonb) rule(kind text,"maxAgeHours" integer)
        LEFT JOIN LATERAL (
            SELECT e.status='verified' AND e.policy_id=$4 AND ep.active
                   AND (e.procedure_code,e.side,e.provider_id)=(c.procedure_code,c.side,o.surgeon_id)
                   AND e.valid_dates @> o.service_date
                   AND obs.observed_at<=statement_timestamp()
                   AND obs.observed_at+make_interval(hours=>rule."maxAgeHours")>statement_timestamp() AS current
            FROM readiness_evidence e
            JOIN source_observation obs ON (obs.facility_id,obs.id)=(e.facility_id,e.source_observation_id)
            JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
            WHERE (e.facility_id,e.case_id,e.opening_id,e.kind)=(c.facility_id,c.id,o.id,rule.kind)
              AND NOT EXISTS (SELECT FROM readiness_evidence newer WHERE (newer.facility_id,newer.supersedes_id)=(e.facility_id,e.id))
            ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1
        ) proof ON true
    ) checks ON true
    WHERE $7::integer IS NULL OR (c.tier,c.waiting_since,c.id)>($7,$8::timestamptz,$9::uuid)
), page AS (
    SELECT * FROM reviewed ORDER BY tier,waiting_since,id LIMIT $11
)
SELECT o.version,o.usable_until,o.service_date::text,o.hold_reason,o.offers_enabled,
       coalesce((SELECT jsonb_agg(jsonb_build_object(
           'caseId',p.id,'caseLabel',p.waiting_list_ref,'caseVersion',p.version,'bookingId',p.booking_id,
           'priority',p.priority,'waitingSince',p.waiting_since,'permissionVersion',p.permission_version,
           'eligible',cardinality(p.blockers)=0,'blockers',p.blockers) ORDER BY p.tier,p.waiting_since,p.id)
           FROM page p),'[]'::jsonb)
FROM target o
`
