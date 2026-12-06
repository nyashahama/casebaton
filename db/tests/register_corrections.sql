BEGIN;
SET LOCAL ROLE casebaton_test_runtime;
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';
-- The booker records one operation against case 40.
INSERT INTO operative_register_entry (facility_id,id,case_id,register_namespace,operation_ref,epoch_id,linked_by_staff_id)
    VALUES (id(1),id(370),id(40),'register','op-correction',id(23),id(12));
INSERT INTO operative_register_revision (facility_id,id,register_entry_id,case_id,revision,source_observation_id,session_id,
    procedure_code,side,disposition,happened_at,verified_by_staff_id)
VALUES (id(1),id(371),id(370),id(40),1,id(84),id(50),'CATARACT','left','completed',slot_start(0),id(12));
-- Moving the operation to case 41 requires a review reference.
SELECT reject($q$INSERT INTO operative_register_revision(facility_id,register_entry_id,case_id,revision,previous_id,
    source_observation_id,session_id,procedure_code,side,disposition,happened_at,verified_by_staff_id)
    VALUES (id(1),id(370),id(41),2,id(371),id(85),id(50),'CATARACT','right','completed',slot_start(0),id(13))$q$,'23514');
-- The supervisor supplies the review reference for the same source operation.
INSERT INTO operative_register_revision(facility_id,register_entry_id,case_id,revision,previous_id,
    source_observation_id,session_id,procedure_code,side,disposition,happened_at,verified_by_staff_id,case_correction_ref)
    VALUES (id(1),id(370),id(41),2,id(371),id(85),id(50),'CATARACT','right','completed',slot_start(0),id(13),'review/1');
-- One operation should have two revisions after the correction.
SELECT require((SELECT count(DISTINCT register_entry_id)=1 AND count(*)=2 FROM operative_register_revision),
               'a reviewed relink duplicated the operation or lost its earlier history');
COMMIT;
