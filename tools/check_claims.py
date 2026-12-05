"""Check design constraints in a disposable PostgreSQL cluster, with two clients.

Requires local PostgreSQL server/client binaries and btree_gist. Set THEATRE_PG_BIN
to their directory if pg_config does not resolve the intended installation.
The cluster only accepts private Unix-socket connections and is deleted on exit.
"""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import time


SETUP = """
CREATE EXTENSION btree_gist;
CREATE TABLE claim (
    facility text NOT NULL, logical_slot text NOT NULL,
    kind text NOT NULL, resource text NOT NULL,
    span tstzrange NOT NULL CHECK (
        NOT isempty(span) AND NOT lower_inf(span) AND NOT upper_inf(span)
        AND lower_inc(span) AND NOT upper_inc(span)
    ),
    enforcing boolean NOT NULL,
    EXCLUDE USING gist (
        facility WITH =, kind WITH =, resource WITH =, span WITH &&
    ) WHERE (enforcing)
);
CREATE TABLE person_claim (facility text NOT NULL, person text NOT NULL,
                           token text NOT NULL, enforcing boolean NOT NULL);
CREATE UNIQUE INDEX one_person ON person_claim (facility, person) WHERE enforcing;
CREATE ROLE example_clerk;
GRANT SELECT ON claim TO example_clerk;
ALTER TABLE claim ENABLE ROW LEVEL SECURITY;
CREATE POLICY facility_scope ON claim FOR SELECT TO example_clerk
    USING (facility = current_setting('app.facility', true));
"""


def run(args, **kwargs):
    return subprocess.run(args, check=True, text=True, capture_output=True, **kwargs)


def room(facility, slot, start, end, table="claim"):
    # All identifiers and times in this experiment are hard-coded synthetic values.
    return f"""INSERT INTO {table} VALUES
      ('{facility}', '{slot}', 'room', 'R1',
       tstzrange('2027-01-11 {start}+02','2027-01-11 {end}+02','[)'),true);"""


def check_database(cli):
    def sql(query):
        return run(cli, input=query).stdout.strip()

    def clerk(name):
        return subprocess.Popen(
            cli, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, env={**os.environ, "PGAPPNAME": name},
        )

    print(sql("SELECT version();").split(",")[0])
    sql(SETUP)
    with clerk("booker_a") as first, clerk("booker_b") as second:
        first.stdin.write("BEGIN;\n" + room("F1", "monday", "08:00", "08:40"))
        first.stdin.write("\nSELECT 'acquired';\n")
        first.stdin.flush()
        assert first.stdout.readline().strip() == "acquired"
        second.stdin.write(room("F1", "alias", "08:20", "09:00") + "\n")
        second.stdin.close()
        try:
            for _ in range(80):
                waiting = sql("""SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                    WHERE application_name='booker_b' AND wait_event_type='Lock');""")
                if waiting == "t":
                    break
                time.sleep(0.05)
            else:
                raise AssertionError("Second client never waited on the live transaction")
        finally:
            first.stdin.write("COMMIT;\n")
            first.stdin.close()
        assert first.wait(timeout=5) == 0
        assert second.wait(timeout=5) != 0 and "23P01" in second.stderr.read()
    print("PASS overlapping intervals under different slot IDs wait and then conflict")
    sql(room("F1", "adjacent", "08:40", "09:00") + room("F2", "monday", "08:00", "08:40"))
    print("PASS adjacent intervals and the same room code at another facility")
    sql("INSERT INTO person_claim VALUES ('F1','B','move-1',true);")
    duplicate = subprocess.run(
        cli, input="INSERT INTO person_claim VALUES ('F1','B','another',true);",
        text=True, capture_output=True,
    )
    assert duplicate.returncode != 0 and "23505" in duplicate.stderr
    print("PASS a second active claim on the same patient is rejected")
    scope = """SET ROLE example_clerk; BEGIN;
               SELECT set_config('app.facility','F1',true);
               SELECT count(*) FROM claim WHERE facility='F1';
               SELECT count(*) FROM claim WHERE facility='F2'; COMMIT;
               SELECT count(*) FROM claim;"""
    assert sql(scope).splitlines() == ["F1", "2", "0", "0"]
    print("PASS non-owner sees only permitted facility, then zero after context clears")
    sql("UPDATE claim SET enforcing=false WHERE facility='F1' AND logical_slot='monday';")
    sql(room("F1", "released", "08:00", "08:40"))
    print("PASS explicit release permits reacquisition")
    sql("CREATE TABLE unguarded AS SELECT * FROM claim WITH NO DATA;")
    sql(room("F1", "old", "08:00", "08:40", "unguarded") +
        room("F1", "new", "08:20", "09:00", "unguarded"))
    assert sql("SELECT count(*) FROM unguarded;") == "2"
    print("NEGATIVE CONTROL removing the guard allows both overlapping rows")


def main():
    configured = os.environ.get("THEATRE_PG_BIN")
    bin_dir = Path(configured or run(["pg_config", "--bindir"]).stdout.strip())
    with TemporaryDirectory(dir="/tmp", prefix="theatre-claim-lab-") as name:
        root = Path(name)
        data = root / "data"
        run([bin_dir / "initdb", "-D", data, "-U", "design_owner",
             "--auth-local=trust", "--no-locale"])
        run([bin_dir / "pg_ctl", "-D", data, "-l", root / "server.log",
             "-o", f"-k {root} -p 54857 -h ''", "-w", "start"])
        cli = [bin_dir / "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
               "-v", "VERBOSITY=verbose", "-h", name, "-p", "54857",
               "-U", "design_owner", "-d", "postgres"]
        try:
            check_database(cli)
        finally:
            run([bin_dir / "pg_ctl", "-D", data, "-m", "fast", "-w", "stop"])


if __name__ == "__main__":
    main()
