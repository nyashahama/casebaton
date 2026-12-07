package outcomes

const sessionReportMoveCTEs = `
	slot_latest AS (
		SELECT DISTINCT ON (s.move_id,s.endpoint_kind) s.*, o.observed_at
		FROM slot_disposition s JOIN source_observations o ON o.id=s.source_observation_id
		CROSS JOIN settings c WHERE s.facility_id=c.facility_id AND s.recorded_at<=c.source_cutoff
		ORDER BY s.move_id,s.endpoint_kind,s.revision DESC
	), submitted_moves AS (
		SELECT m.facility_id,m.id,m.case_id,o.origin_endpoint_id,o.destination_endpoint_id,
		       readback.verified_at AS reconciled_at,
		       CASE WHEN readback.outcome='confirmed' THEN readback.verified_at END AS confirmed_at,
		       destination.booking_id AS confirmed_booking_id
		FROM settings c JOIN booking_move m ON m.facility_id=c.facility_id
		JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
		LEFT JOIN move_reconciliation readback ON (readback.facility_id,readback.id)=(m.facility_id,m.reconciliation_id)
		  AND readback.outcome IN ('confirmed','not_applied','superseded') AND readback.verified_at<=c.analysis_cutoff_at
		LEFT JOIN booking_endpoint destination ON (destination.facility_id,destination.id)=(m.facility_id,readback.destination_endpoint_id)
		WHERE m.submitted_at<=c.analysis_cutoff_at
	), reviewed_move_slots AS (
		SELECT m.id AS move_id,m.case_id,endpoint.kind,e.session_id,e.slot,
		       s.successor_opening_id,current_register.id AS operation_id,current_register.case_id AS operated_case_id,
		       current_register.move_id AS performed_move_id,
		       CASE
		         WHEN current_register.id IS NOT NULL THEN 'completed'
		         WHEN s.disposition='idle' AND upper(e.slot)<=c.analysis_cutoff_at THEN 'idle'
		         WHEN s.disposition='closed' AND (s.observed_at<=c.analysis_cutoff_at OR upper(e.slot)<=c.analysis_cutoff_at) THEN 'closed'
		         WHEN s.disposition='staffed_opening' THEN 'staffed_opening'
		         ELSE 'censored'
		       END AS status
		FROM submitted_moves m CROSS JOIN settings c
		CROSS JOIN LATERAL (VALUES ('origin',m.origin_endpoint_id),('destination',m.destination_endpoint_id)) endpoint(kind,id)
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(m.facility_id,endpoint.id) AND e.slot IS NOT NULL
		LEFT JOIN slot_latest s ON (s.move_id,s.endpoint_kind)=(m.id,endpoint.kind)
		LEFT JOIN operative_register_revision cited ON (cited.facility_id,cited.id)=(m.facility_id,s.register_revision_id)
		LEFT JOIN register_at_analysis current_register ON current_register.register_entry_id=cited.register_entry_id
		  AND current_register.disposition='completed' AND current_register.session_id=e.session_id
		  AND (e.slot @> current_register.happened_at OR EXISTS (
		      SELECT FROM booking_observation b JOIN source_observations evidence ON evidence.id=b.source_observation_id
		      WHERE (b.facility_id,b.booking_id,b.session_id,b.slot)=
		            (m.facility_id,current_register.booking_id,e.session_id,e.slot)
		  ))
	), verified_replacements AS (
		SELECT m.id,m.case_id,min(r.happened_at) AS happened_at
		FROM submitted_moves m JOIN reviewed_move_slots destination ON (destination.move_id,destination.kind)=(m.id,'destination')
		JOIN register_at_analysis r ON (r.case_id,r.session_id)=(m.case_id,destination.session_id)
		  AND r.disposition='completed' AND r.happened_at>=m.confirmed_at
		  AND (r.id=destination.operation_id OR
		       ((r.move_id=m.id OR r.booking_id=m.confirmed_booking_id) AND destination.slot @> r.happened_at))
		GROUP BY m.id,m.case_id
	), successor_slots AS (
		SELECT slot.move_id,slot.kind,child.id AS child_move_id,
		       CASE WHEN operation.id IS NOT NULL
		            THEN 'completed'
		            WHEN destination.status IN ('idle','closed') THEN destination.status
		            ELSE 'censored' END AS status
		FROM reviewed_move_slots slot JOIN submitted_moves m ON m.id=slot.move_id
		CROSS JOIN settings c
		JOIN opening o ON o.id=slot.successor_opening_id AND o.facility_id=c.facility_id
		JOIN submitted_moves child ON child.id=o.filled_by_move_id
		  AND o.filled_at<=c.analysis_cutoff_at AND child.confirmed_at>m.reconciled_at
		JOIN reviewed_move_slots destination ON (destination.move_id,destination.kind)=(child.id,'destination')
		LEFT JOIN verified_replacements operation ON operation.id=child.id
	), move_slots AS (
		SELECT s.case_id,s.status IN ('censored','staffed_opening') AND
		       coalesce(next.status,'censored')='censored' AND performed.id IS NULL AS unresolved
		FROM reviewed_move_slots s JOIN staffed scope ON scope.session_id=s.session_id AND scope.staffed_slot @> s.slot
		LEFT JOIN successor_slots next USING (move_id,kind)
		LEFT JOIN verified_replacements performed ON performed.id=s.move_id AND s.kind='destination'
	), chain_nodes AS (
		SELECT origin.move_id,origin.case_id,origin.session_id,origin.slot,
		       CASE WHEN origin.status='staffed_opening' THEN coalesce(next.status,'censored')
		            ELSE origin.status END AS status,
		       child_origin.move_id AS next_id
		FROM reviewed_move_slots origin JOIN submitted_moves m ON m.id=origin.move_id AND m.confirmed_at IS NOT NULL
		LEFT JOIN successor_slots next ON (next.move_id,next.kind)=(origin.move_id,origin.kind)
		-- A successor is verified strictly later than its predecessor, which bounds recursion.
		LEFT JOIN submitted_moves child ON child.id=CASE
		      WHEN next.status='completed' THEN next.child_move_id
		      WHEN origin.status='completed' THEN origin.performed_move_id END
		  AND child.confirmed_at>m.confirmed_at
		  AND EXISTS (
		      SELECT FROM reviewed_move_slots dst
		      WHERE (dst.move_id,dst.kind,dst.session_id,dst.slot)=(child.id,'destination',origin.session_id,origin.slot)
		        AND (origin.operated_case_id IS NULL OR origin.operated_case_id=child.case_id)
		  )
		LEFT JOIN reviewed_move_slots child_origin ON (child_origin.move_id,child_origin.kind)=(child.id,'origin')
		WHERE origin.kind='origin'
	), chain_walk AS (
		SELECT n.move_id AS root_id,n.case_id AS root_case_id,n.move_id,n.status,n.next_id
		FROM chain_nodes n JOIN staffed s ON s.session_id=n.session_id AND s.staffed_slot @> n.slot
		UNION ALL
		SELECT walk.root_id,walk.root_case_id,n.move_id,n.status,n.next_id
		FROM chain_walk walk JOIN chain_nodes n ON n.move_id=walk.next_id
	), chain_tails AS (
		SELECT walk.root_case_id,walk.status FROM chain_walk walk
		WHERE walk.next_id IS NULL AND NOT EXISTS (
		    SELECT FROM chain_walk parent WHERE parent.move_id=walk.root_id AND parent.root_id<>walk.root_id
		)
	), chain_summary AS (
		SELECT count(*) AS chains,
		       count(*) FILTER (WHERE status='completed') AS chains_completed,
		       count(*) FILTER (WHERE status='idle') AS chains_idle,
		       count(*) FILTER (WHERE status='closed') AS chains_closed,
		       count(*) FILTER (WHERE status='censored') AS chains_censored,
		       least(count(DISTINCT root_case_id),
		             nullif(count(DISTINCT root_case_id) FILTER (WHERE status='completed'),0),
		             nullif(count(DISTINCT root_case_id) FILTER (WHERE status='idle'),0),
		             nullif(count(DISTINCT root_case_id) FILTER (WHERE status='closed'),0),
		             nullif(count(DISTINCT root_case_id) FILTER (WHERE status='censored'),0)) AS chain_privacy
		FROM chain_tails
	), displaced_cases AS (
		SELECT DISTINCT ON (r.displaced_case_id) r.displaced_case_id AS case_id,
		       lower(e.slot) AS original_date,r.released_at
		FROM settings c JOIN capacity_release r ON r.facility_id=c.facility_id
		JOIN source_observations evidence ON evidence.id=r.source_observation_id
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(r.facility_id,r.displaced_endpoint_id)
		JOIN staffed s ON s.session_id=e.session_id AND s.staffed_slot @> e.slot
		WHERE r.released_at<=c.analysis_cutoff_at
		ORDER BY r.displaced_case_id,lower(e.slot),r.released_at,r.id
	), displaced_outcomes AS (
		SELECT d.case_id,d.original_date,min(r.happened_at) AS operation_date
		FROM displaced_cases d LEFT JOIN register_at_analysis r ON r.case_id=d.case_id
		  AND r.disposition='completed' AND r.happened_at>=d.released_at
		GROUP BY d.case_id,d.original_date
	), displacement_summary AS (
		SELECT count(*) AS displaced,count(operation_date) AS displaced_completed,
		       coalesce(sum(extract(epoch FROM greatest(operation_date-original_date,interval '0'))/86400) FILTER (WHERE operation_date IS NOT NULL),0) AS displaced_delay,
		       least(count(*),nullif(count(operation_date),0),nullif(count(*)-count(operation_date),0)) AS displaced_privacy
		FROM displaced_outcomes
	), advanced_cases AS (
		SELECT DISTINCT ON (r.case_id) r.case_id,lower(origin.slot) AS original_date,r.happened_at
		FROM verified_replacements r JOIN reviewed_move_slots origin ON (origin.move_id,origin.kind)=(r.id,'origin')
		JOIN reviewed_move_slots destination ON (destination.move_id,destination.kind)=(r.id,'destination')
		JOIN staffed s ON s.session_id=destination.session_id AND s.staffed_slot @> destination.slot
		WHERE r.happened_at<lower(origin.slot)
		ORDER BY r.case_id,r.happened_at,r.id
	), advanced_summary AS (
		SELECT count(*) AS advanced_cases,coalesce(sum(extract(epoch FROM (original_date-happened_at))/86400),0) AS advanced_days
		FROM advanced_cases
	)`
