"""Exercise PostgreSQL lock ordering, version checks and uniqueness across clients."""

from contextlib import contextmanager
from selectors import DefaultSelector, EVENT_READ
import subprocess
import time


FIXTURE_CONTEXT = "SET search_path = casebaton, fixture, public; SET app.facility = '00000000-0000-4000-8000-000000000001';"
# Limit how long each wait or reply check may run.
TIMEOUT = 8


def query(cluster, database, sql):
    return cluster.psql(
        database, "-qAtc", FIXTURE_CONTEXT + sql,
        text=True, capture_output=True, timeout=TIMEOUT,
    ).stdout.strip()


@contextmanager
def client(cluster, database):
    # Each client is a separate database session.
    with subprocess.Popen(
        [cluster.bin_dir / "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
         "-v", "VERBOSITY=verbose"],
        env=cluster.environment(database),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    ) as proc:
        try:
            send(proc, f"BEGIN; SET LOCAL ROLE casebaton_test_runtime; {FIXTURE_CONTEXT} "
                       "SET LOCAL statement_timeout = '20s'; SELECT pg_backend_pid();")
            # Use the backend ID to check exactly which client is blocking.
            yield proc, int(read(proc))
        finally:
            if proc.poll() is None:
                proc.kill()


def send(proc, sql):
    proc.stdin.write(sql + "\n")
    proc.stdin.flush()


def read(proc):
    with DefaultSelector() as selector:
        selector.register(proc.stdout, EVENT_READ)
        if not selector.select(timeout=TIMEOUT):
            raise AssertionError("PostgreSQL client did not return a result")
        line = proc.stdout.readline()
    if not line:
        raise AssertionError(f"PostgreSQL client exited: {proc.stderr.read()}")
    return line.strip()


def finish(proc, expected_error=None):
    stdout, stderr = proc.communicate(timeout=TIMEOUT)
    if expected_error is None:
        if proc.returncode:
            raise AssertionError(f"PostgreSQL transaction failed: {stderr}")
    elif proc.returncode != 3 or expected_error not in stderr:
        raise AssertionError(f"Expected PostgreSQL {expected_error}, got {proc.returncode}: {stderr}")
    return stdout.strip()


def wait_for_block(cluster, database, waiting, waiting_pid, blocking_pid):
    # Ask PostgreSQL who holds the lock instead of guessing from a delay.
    deadline = time.monotonic() + TIMEOUT
    while time.monotonic() < deadline:
        if waiting.poll() is not None:
            raise AssertionError(f"Backend {waiting_pid} exited before it blocked: {waiting.stderr.read()}")
        if query(
            cluster, database,
            f"SELECT {blocking_pid} = ANY(pg_blocking_pids({waiting_pid}));",
        ) == "t":
            return
    raise AssertionError(f"Backend {waiting_pid} did not wait for backend {blocking_pid}")


def require(actual, expected, message):
    if actual != expected:
        raise AssertionError(f"{message}: got {actual!r}, expected {expected!r}")


def setup(cluster, database):
    # Use booking 404 for all three races.
    query(cluster, database, """
        INSERT INTO person (facility_id,id) VALUES (id(1),id(401));
        INSERT INTO operative_case
            (facility_id,id,person_id,practice_id,clinical_owner_id,procedure_code,side,
             plan_ref,priority,waiting_since,waiting_list_ref)
        VALUES (id(1),id(402),id(401),id(21),id(13),'CATARACT','left','A','routine',now(),'RACE');
        INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
        VALUES (id(1),id(403),id(22),'RACE-FIRST',id(110),id(112),
                tstzrange(slot_start(0),slot_start(0) + interval '4 hours','[)'));
        INSERT INTO booking (facility_id,id,case_id) VALUES (id(1),id(404),id(402));
        INSERT INTO source_observation
            (facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
        SELECT id(1),id(observation),id(23),'manual','race:' || observation,now(),id(12)
        FROM generate_series(410,413) observation;
        INSERT INTO roster_import
            (facility_id,id,source_id,epoch_id,session_id,file_key,revision,schema_version,kind,
             coverage,extracted_at,submitted_by,expected_rows,declared_file_sha256,file_sha256,object_ref)
        SELECT id(1),id(420 + revision),id(22),id(23),id(403),'race-file:' || revision,revision,1,
               'full',slot,now(),id(10),1,decode(repeat('ab',32),'hex'),
               decode(repeat('ab',32),'hex'),'fixture:race:' || revision
        FROM theatre_session CROSS JOIN generate_series(1,3) revision
        WHERE (facility_id,theatre_session.id) = (id(1),id(403));
    """)


def stage(revision, surgeon):
    # Each version gets its own staged row for the same booking.
    return f"""
        INSERT INTO booking_observation
            (facility_id,id,booking_id,case_id,session_id,source_observation_id,import_id,
             record_number,room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
        VALUES (id(1),id({430 + revision}),id(404),id(402),id(403),id({410 + revision}),
                id({420 + revision}),2,id(110),id({surgeon}),
                tstzrange(slot_start(0),slot_start(0) + interval '40 minutes','[)'),
                'CATARACT','left','booked');
    """


def publish(revision):
    return f"""UPDATE roster_import SET state = 'published'
                WHERE (facility_id,id) = (id(1),id({420 + revision}));"""


def check_first_publications(cluster, database):
    with client(cluster, database) as (older, older_pid), client(cluster, database) as (newer, newer_pid):
        send(older, stage(1, 112) + "SELECT 'staged';")
        send(newer, stage(2, 113) + "SELECT 'staged';")
        require(read(older), "staged", "Older roster staged")
        require(read(newer), "staged", "Newer roster staged")

        # Both staged rows hold a KEY SHARE lock on the session.
        # The newer file must publish while the older client is still open.
        send(newer, publish(2) + "SELECT 'published';")
        try:
            require(read(newer), "published", "Newer roster published within its transaction")
        except AssertionError as error:
            blocked = query(cluster, database, f"SELECT {older_pid} = ANY(pg_blocking_pids({newer_pid}));")
            if blocked == "t":
                raise AssertionError("First publication waited on the older staged roster's session lock") from error
            raise
        # The older client should wait while the newer file is still being saved.
        send(older, publish(1))
        wait_for_block(cluster, database, older, older_pid, newer_pid)
        send(newer, "COMMIT;")
        finish(newer)
        # 23514 means the older file can no longer publish.
        finish(older, "23514")

    # The live booking should use version 2 and surgeon 113.
    require(query(cluster, database, """
        SELECT i.revision || ':' || o.surgeon_id
        FROM theatre_session s
        JOIN roster_import i ON (i.facility_id,i.id) = (s.facility_id,s.published_import_id)
        JOIN booking b ON (b.facility_id,b.id) = (s.facility_id,id(404))
        JOIN booking_observation o ON (o.facility_id,o.id) = (b.facility_id,b.current_observation_id)
        WHERE (s.facility_id,s.id) = (id(1),id(403));
    """), "2:00000000-0000-4000-8000-000000000113", "Newer publication and booking remain current")
    # The failed publish rolls back the staged row and leaves the import receipt.
    require(query(cluster, database, """
        SELECT state || ':' || (SELECT count(*) FROM booking_observation WHERE (facility_id,id) = (id(1),id(431)))
        FROM roster_import WHERE (facility_id,id) = (id(1),id(421));
    """), "received:0", "Failed older publication left its durable receipt and rolled back staging")
    # Mark the old file rejected without putting a hold on the live list.
    query(cluster, database, """
        UPDATE roster_import SET state = 'rejected', problem_code = 'older_revision'
        WHERE (facility_id,id) = (id(1),id(421));
    """)
    require(query(cluster, database, """
        SELECT count(*) FROM source_issue WHERE (facility_id,session_id) = (id(1),id(403));
    """), "0", "Rejecting the older revision left the current session without a false hold")
    print("PASS concurrent first publications serialize after staging; the older revision rolls back")


def check_funding_context(cluster, database):
    insert = """
        INSERT INTO work_task
            (facility_id,id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,due_at)
        VALUES (id(1),id({task}),id(402),'funding','booking',id(404),id(11),now() + interval '1 day')
        ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id) DO NOTHING;
    """
    with client(cluster, database) as (first, first_pid), client(cluster, database) as (second, second_pid):
        send(first, insert.format(task=440) + "SELECT 'inserted';")
        require(read(first), "inserted", "First task inserted")
        # Try a new task ID for the same case, booking, and funding check.
        send(second, insert.format(task=441))
        wait_for_block(cluster, database, second, second_pid, first_pid)
        send(first, "COMMIT;")
        finish(first)
        # After commit, the second client should find the first task.
        send(second, "SELECT id = id(440) FROM work_task WHERE (facility_id,case_id) = (id(1),id(402)); COMMIT;")
        require(finish(second), "t", "Second task discovery sees only the already committed task")

    require(query(cluster, database, """
        SELECT count(*) FROM work_task WHERE (facility_id,case_id) = (id(1),id(402));
    """), "1", "Funding task context stays unique after both commits")
    print("PASS concurrent funding discovery commits one reusable task")


def check_stale_save(cluster, database):
    # Save the case version the liaison saw before the surgeon changed.
    version = int(query(cluster, database, """
        SELECT version FROM operative_case WHERE (facility_id,id) = (id(1),id(402));
    """))

    with client(cluster, database) as (publisher, publisher_pid), client(cluster, database) as (liaison, liaison_pid):
        # Hold the surgeon change open while the liaison saves.
        send(publisher, stage(3, 112) + publish(3) + "SELECT 'published';")
        require(read(publisher), "published", "Provider change held before commit")

        # The liaison saves evidence, receipt, and audit only if the case version matches.
        # PostgreSQL checks the version again after the wait.
        send(liaison, f"""
            WITH accepted AS (
                UPDATE operative_case SET version = version + 1
                WHERE (facility_id,id,version) = (id(1),id(402),{version})
                RETURNING facility_id,id
            ), evidence AS (
                INSERT INTO readiness_evidence
                    (facility_id,id,case_id,booking_id,kind,status,policy_id,verified_by,
                     source_observation_id,issuer,procedure_code,side,plan_ref,provider_id,valid_dates)
                SELECT facility_id,id(450),id,id(404),'funding','approved',id(20),id(11),id(410),
                       'SCHEME','CATARACT','left','A',id(113),
                       daterange((slot_start(0) AT TIME ZONE 'Africa/Johannesburg')::date,
                                 (slot_start(0) AT TIME ZONE 'Africa/Johannesburg')::date,'[]')
                FROM accepted RETURNING facility_id,case_id
            ), receipt AS (
                INSERT INTO command_receipt
                    (facility_id,id,principal_id,operation,idempotency_key,request_sha256,target_ref,
                     expected_version,case_id,result)
                SELECT facility_id,id(451),id(11),'record_case_evidence','race-stale-save',
                       decode(repeat('cd',32),'hex'),'case:402',{version},case_id,'{{}}'::jsonb
                FROM evidence RETURNING facility_id,id
            ), audit AS (
                INSERT INTO audit_event
                    (facility_id,id,principal_id,purpose,action,object_kind,object_ref,outcome,
                     command_id,correlation_id)
                SELECT facility_id,id(452),id(11),'verify funding','record evidence','case','case:402',
                       'recorded',id,id(453)
                FROM receipt RETURNING 1
            )
            SELECT count(*) FROM audit;
        """)
        wait_for_block(cluster, database, liaison, liaison_pid, publisher_pid)
        send(publisher, "COMMIT;")
        finish(publisher)
        # Expect zero audit rows when the version is out of date.
        require(read(liaison), "0", "Stale CAS wrote no audit")
        send(liaison, "COMMIT;")
        finish(liaison)

    require(query(cluster, database, """
        SELECT (SELECT count(*) FROM readiness_evidence WHERE (facility_id,case_id) = (id(1),id(402)))
             + (SELECT count(*) FROM command_receipt WHERE (facility_id,case_id) = (id(1),id(402)))
             + (SELECT count(*) FROM audit_event WHERE (facility_id,object_ref) = (id(1),'case:402'));
    """), "0", "Stale CAS persisted no evidence, receipt or audit")
    # Only the surgeon change should move the case version ahead.
    require(query(cluster, database, """
        SELECT version FROM operative_case WHERE (facility_id,id) = (id(1),id(402));
    """), str(version + 1), "Only the provider correction advanced the case version")
    print("PASS provider change defeats a blocked stale save without writing evidence, receipt or audit")


def check_races(cluster, database):
    setup(cluster, database)
    check_first_publications(cluster, database)
    check_funding_context(cluster, database)
    check_stale_save(cluster, database)
