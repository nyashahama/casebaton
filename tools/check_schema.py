"""Install, exercise, and restore the shipped schema in an isolated local PostgreSQL cluster."""
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from dev_db import Cluster, ROOT, postgres_bin
from schema_races import check_races


def contents(cluster, database):
    # Compare values even when a restored table has a different physical row order.
    query = r"""SELECT format(
        'SELECT %L, sha256(convert_to(coalesce(string_agg(row_data, chr(10) ORDER BY row_data COLLATE "C"), %L), %L))
         FROM (SELECT to_jsonb(t)::text AS row_data FROM %I.%I t) rows',
        schemaname || '.' || tablename, '', 'UTF8', schemaname, tablename)
        FROM pg_tables WHERE schemaname = 'casebaton' OR (schemaname,tablename) = ('public','schema_migrations')
        ORDER BY schemaname, tablename
        \gexec
    """
    return cluster.psql(database, "-qAt", input=query, capture_output=True, text=True).stdout


def main():
    migration = ROOT / "bin" / "casebaton-migrate"
    if not migration.is_file():
        raise SystemExit("Run make build before this check.")
    with TemporaryDirectory(prefix="casebaton-schema-", dir="/tmp") as tmp:
        state = Path(tmp)
        bin_dir = postgres_bin()
        cluster = Cluster(bin_dir, state, state)
        try:
            cluster.start()
            cluster.psql("postgres", "-qc", "CREATE ROLE casebaton_test_owner LOGIN")
            cluster.psql("postgres", "-qc", "CREATE ROLE casebaton_test_runtime NOLOGIN")
            cluster.psql("postgres", "-qc", "CREATE DATABASE casebaton_schema OWNER casebaton_test_owner")
            database = "casebaton_schema"
            environment = cluster.environment(database)
            owner_env = {**environment, "PGUSER": "casebaton_test_owner"}
            subprocess.run([migration, "up"], env=owner_env, check=True)
            replay = subprocess.check_output([migration, "up"], env=owner_env, text=True).strip()
            if replay != "Schema is current.":
                raise AssertionError(replay)
            cluster.psql(database, "-q", "-v", "runtime_role=casebaton_test_runtime",
                         "-f", ROOT / "db/grant_runtime.sql", stdout=subprocess.DEVNULL)
            tests = ROOT / "db" / "tests"
            cluster.psql(database, "-q", "-f", tests / "fixture.sql", stdout=subprocess.DEVNULL)
            cluster.psql(database, "-qc", "GRANT USAGE ON SCHEMA fixture TO casebaton_test_runtime")
            for name in ("access", "lists_and_funding", "register_corrections", "operations", "booking_and_outcomes"):
                cluster.psql(database, "-q", "-f", tests / f"{name}.sql", stdout=subprocess.DEVNULL)
                print(f"PASS {name}", flush=True)
            check_races(cluster, database)

            archive = state / "release.dump"
            subprocess.run([bin_dir / "pg_dump", "-Fc", "-f", archive], env=environment, check=True)
            cluster.psql("postgres", "-qc", "CREATE DATABASE casebaton_restored OWNER casebaton_test_owner")
            subprocess.run([bin_dir / "pg_restore", "--exit-on-error", "-d", "casebaton_restored", archive],
                           env=environment, check=True)
            restored_env = {**cluster.environment("casebaton_restored"), "PGUSER": "casebaton_test_owner"}
            if subprocess.check_output([migration, "up"], env=restored_env, text=True).strip() != replay:
                raise AssertionError("Restore changed migration history")
            for target in (database, "casebaton_restored"):
                cluster.psql(target, "-q", "-f", tests / "access.sql", stdout=subprocess.DEVNULL)
            if contents(cluster, database) != contents(cluster, "casebaton_restored"):
                raise AssertionError("Restore lost committed fixtures or schema versions")
            print("PASS restore preserved rows, grant boundaries and migration history", flush=True)
        finally:
            cluster.stop()


if __name__ == "__main__":
    main()
