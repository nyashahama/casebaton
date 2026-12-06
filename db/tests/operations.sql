BEGIN;
SET LOCAL search_path = casebaton, fixture, public;
SET LOCAL app.facility = '00000000-0000-4000-8000-000000000001';

-- This site starts with booking and patient contact turned off.
SELECT reject($q$SELECT require_site_action(id(1),'booking','staff')$q$,'23514');
SELECT reject($q$SELECT require_site_action(id(1),'contact')$q$,'23514');
-- Turning on staff booking should still block an adapter.
UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1);
SELECT require_site_action(id(1),'booking','staff');
SELECT reject($q$SELECT require_site_action(id(1),'booking','adapter')$q$,'23514');

-- A ledger row without a case goes to the review queue.
INSERT INTO outcome_discrepancy (facility_id,id,source_observation_id,record_kind,source_ref,reason,owner_id)
VALUES (id(1),id(330),id(84),'finance','ledger-unknown','unmatched_episode',id(12));
SELECT require(NOT EXISTS (SELECT FROM finance_posting), 'unmatched posting counted as recognised finance');

-- Link the payment to case 40 so it can count toward collections.
INSERT INTO finance_posting (facility_id,id,case_id,epoch_id,ledger_namespace,posting_ref,source_observation_id,kind,currency,amount_minor,posted_on)
-- Store rand in cents. Here 1000 means R10.00.
VALUES (id(1),id(331),id(40),id(23),'billing','collection-1',id(84),'collection','ZAR',1000,current_date);
UPDATE outcome_discrepancy SET posting_id=id(331),resolved_by=id(12),resolved_at=now(),disposition='linked'
    WHERE id=id(330);
-- Two refunds use up the whole payment. One more cent should fail.
INSERT INTO finance_posting (facility_id,case_id,epoch_id,ledger_namespace,posting_ref,source_observation_id,kind,currency,amount_minor,posted_on,reverses_posting_id)
VALUES (id(1),id(40),id(23),'billing','refund-1',id(85),'reversal','ZAR',-250,current_date,id(331)),
       (id(1),id(40),id(23),'billing','refund-2',id(85),'reversal','ZAR',-750,current_date,id(331));
SELECT reject($q$INSERT INTO finance_posting (facility_id,case_id,epoch_id,ledger_namespace,posting_ref,source_observation_id,kind,currency,amount_minor,posted_on,reverses_posting_id)
    VALUES (id(1),id(40),id(23),'billing','over-refund',id(85),'reversal','ZAR',-1,current_date,id(331))$q$,'23514');
SELECT require((SELECT sum(amount_minor)=0 FROM finance_posting), 'partial reversals did not reconcile');

-- A new ledger system can start its numbering over.
INSERT INTO source_epoch(facility_id,id,source_id,epoch_key) VALUES (id(1),id(338),id(22),'replacement');
INSERT INTO source_observation(facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
    VALUES (id(1),id(339),id(338),'ledger','ledger/replacement',now(),id(12));
-- The reused posting number needs a source row from the new system run.
SELECT reject($q$INSERT INTO finance_posting
    (facility_id,case_id,epoch_id,ledger_namespace,posting_ref,source_observation_id,kind,currency,amount_minor,posted_on)
    VALUES (id(1),id(40),id(338),'billing','collection-1',id(84),'collection','ZAR',500,current_date)$q$,'23503');
INSERT INTO finance_posting
    (facility_id,case_id,epoch_id,ledger_namespace,posting_ref,source_observation_id,kind,currency,amount_minor,posted_on)
    VALUES (id(1),id(40),id(338),'billing','collection-1',id(339),'collection','ZAR',500,current_date);

-- A second staff session cannot use the first session token.
INSERT INTO staff_session (facility_id,staff_id,token_digest,csrf_digest,recovery_generation,expires_at)
VALUES (id(1),id(11),sha256('synthetic session'::bytea),sha256('synthetic csrf'::bytea),1,now()+interval '1 hour');
SELECT reject($q$INSERT INTO staff_session(facility_id,staff_id,token_digest,csrf_digest,recovery_generation,expires_at)
    VALUES (id(1),id(10),sha256('synthetic session'::bytea),sha256('second csrf'::bytea),1,now()+interval '1 hour')$q$,'23505');

-- The export rule gives staff two days after delivery.
INSERT INTO retention_rule(facility_id,id,policy_id,data_class,start_event,retain_for,disposal_method,accountable_staff_id)
VALUES (id(1),id(335),id(20),'export','delivered',interval '2 days','expire object',id(13));
SELECT reject($q$INSERT INTO restricted_export(facility_id,requested_by,purpose,policy_id,scope_ref,expires_at)
    VALUES (id(1),id(12),'reconciliation',id(20),'case/D',now()+interval '1 day')$q$,'23514');
-- An enabled export still needs an end time after its start.
UPDATE site_control SET export_enabled=true WHERE facility_id=id(1);
INSERT INTO restricted_export(facility_id,id,requested_by,purpose,policy_id,scope_ref,expires_at)
VALUES (id(1),id(336),id(12),'case reconciliation',id(20),'case/D',now()+interval '1 day');
SELECT reject($q$UPDATE restricted_export SET expires_at=created_at WHERE id=id(336)$q$,'23514');
-- The supervisor records a hold on the case export.
INSERT INTO legal_hold(facility_id,data_class,subject_ref,authority_ref,placed_by)
VALUES (id(1),'export','case/D','fixture hold',id(13));
SELECT require((SELECT count(*)=1 FROM legal_hold WHERE released_at IS NULL), 'active hold missing');

-- The worker starts delivery of a report notice.
INSERT INTO outbox_event(facility_id,id,event_type,envelope_version,aggregate_kind,aggregate_id,aggregate_version,correlation_id,payload)
    VALUES (id(1),id(380),'ReportReady',1,'cohort',id(385),1,id(381),'{}');
INSERT INTO delivery_attempt(facility_id,id,event_id,attempt_number,outcome)
    VALUES (id(1),id(382),id(380),1,'started');
-- An unknown delivery result cannot later be edited to say delivered.
UPDATE delivery_attempt SET outcome='ambiguous',ended_at=now() WHERE id=id(382);
SELECT reject($q$UPDATE delivery_attempt SET outcome='delivered',result_ref='assumed' WHERE id=id(382)$q$,'55000');

-- Keep both report runs so a late result can be seen as a change.
INSERT INTO reporting_cohort(facility_id,id,cohort_key,definition_ref,inclusion_window,analysis_cutoff_at,defined_by_staff_id,defined_at)
    VALUES (id(1),id(385),'staffed','methods/sessions-v1',daterange(current_date-14,current_date),now()-interval '1 day',id(12),now()-interval '15 days');
INSERT INTO report_run(facility_id,id,cohort_id,revision,source_as_of,method_ref,prepared_by)
    VALUES (id(1),id(386),id(385),1,now()-interval '1 day','metrics/v1',id(12)),
           (id(1),id(387),id(385),2,now(),'metrics/v1',id(12));
INSERT INTO report_measure(facility_id,run_id,metric_key,unit,numerator,denominator,excluded_count,missing_count)
    VALUES (id(1),id(386),'completions_per_session','operations/session',1,2,0,1),
           (id(1),id(387),'completions_per_session','operations/session',2,2,0,0);
-- 55000 means the database refused an edit to the saved report.
SELECT reject($q$UPDATE report_measure SET numerator=2 WHERE run_id=id(386)$q$,'55000');
SELECT require((SELECT sum(numerator)=3 AND sum(missing_count)=1 FROM report_measure),
               'a late register correction erased the prior report');
COMMIT;
