"""Exercise deployment backup and restore commands against disposable PostgreSQL clusters."""

import datetime as dt
import json
import shlex
import shutil
import os
from pathlib import Path
import subprocess
import tempfile
import time

from dev_db import MIGRATION_OWNER, ROOT, Cluster, postgres_bin


def run(args, env, **kwargs):
    return subprocess.run(args, env=env, check=True, **kwargs)


def scalar(cluster, statement, *, user=None):
    options = {"capture_output": True, "text": True}
    if user:
        options["user"] = user
    return cluster.psql("postgres", "-qAtc", statement, **options).stdout.strip()


def snapshots(env, mode):
    result = run(["restic", "snapshots", "--tag", "fixture-" + mode, "--json"], env, capture_output=True, text=True)
    return json.loads(result.stdout)


def wait_for_file(path):
    for _ in range(300):
        if path.is_file():
            return
        time.sleep(0.1)
    raise AssertionError(f"WAL segment was not archived: {path.name}")


def rehearse_pitr(pg, root, source, wal, backup, restore, env):
    started = time.monotonic()
    archive = shlex.quote(str(ROOT / "deploy/archive-wal.sh"))
    scalar(source, "ALTER SYSTEM SET archive_mode = 'on'")
    scalar(source, f"ALTER SYSTEM SET archive_command = 'CASEBATON_WAL_SPOOL={wal} {archive} %p %f'")
    source.stop()
    source.start()

    run([backup, "base"], env, stdout=subprocess.DEVNULL)
    base = snapshots(env, "base")[-1]["id"]
    # Require WAL replay beyond the base and ensure a later write cannot leak through the target.
    scalar(source, "INSERT INTO patients VALUES (3, 'committed after base')")
    scalar(source, "INSERT INTO episodes VALUES (2, 3)")
    scalar(source, "SELECT pg_create_restore_point('casebaton_drill')")
    common_at = dt.datetime.now(dt.timezone.utc)
    scalar(source, "INSERT INTO patients VALUES (4, 'committed after restore target')")
    segment = scalar(source, "SELECT pg_walfile_name(pg_switch_wal())")
    wait_for_file(wal / segment)
    archive_env = {**env, "CASEBATON_WAL_SPOOL": str(wal)}
    archived = wal / segment
    run([ROOT / "deploy/archive-wal.sh", archived, segment], archive_env)
    digest = archived.read_bytes()[:4096]
    conflict = root / "conflicting-wal"
    conflict.write_bytes(b"not the original segment")
    refused = subprocess.run([ROOT / "deploy/archive-wal.sh", conflict, segment], env=archive_env)
    assert refused.returncode != 0 and archived.read_bytes()[:4096] == digest
    run([backup, "wal"], env, stdout=subprocess.DEVNULL)
    archive_snapshot = snapshots(env, "wal")[-1]["id"]
    durable_at = dt.datetime.now(dt.timezone.utc)

    restored = root / "pitr"
    run([restore, "pitr", base, archive_snapshot, restored], env, stdout=subprocess.DEVNULL)
    wal_file = next((restored / "wal").rglob(segment))
    socket = root / "socket-pitr"
    socket.mkdir(mode=0o700)
    pgdata = restored / "pgdata"
    with (pgdata / "postgresql.auto.conf").open("a") as config:
        config.write("\n".join([
            "", "archive_mode = off", "listen_addresses = ''",
            f"unix_socket_directories = '{socket}'", "unix_socket_permissions = 0700",
            f"restore_command = 'cp {wal_file.parent}/%f %p'",
            "recovery_target_name = 'casebaton_drill'", "recovery_target_action = 'promote'", "",
        ]))
    run([pg / "pg_ctl", "-D", pgdata, "-l", restored / "postgres.log", "-w", "start"], env,
        stdout=subprocess.DEVNULL)
    try:
        recovered = Cluster(pg, restored, socket)
        assert scalar(recovered, "SELECT string_agg(id::text, ',' ORDER BY id) FROM patients") == "1,2,3"
        assert scalar(recovered, "SELECT string_agg(id::text, ',' ORDER BY id) FROM episodes") == "1,2"
        assert scalar(recovered, "SELECT count(*) FROM patients", user="recovery_probe") == "1"
        assert scalar(recovered, "SELECT count(*) FROM pg_constraint WHERE conrelid='episodes'::regclass AND contype='f' AND convalidated") == "1"
        assert scalar(recovered, "SELECT pg_is_in_recovery()") == "f"
    finally:
        run([pg / "pg_ctl", "-D", pgdata, "-m", "fast", "-w", "stop"], env, stdout=subprocess.DEVNULL)
    delta = (durable_at - common_at).total_seconds()
    print(f"PASS encrypted physical restore replayed archived WAL to the named point ({time.monotonic()-started:.2f}s total, {delta:.2f}s to durable snapshot)", flush=True)


def rehearse_application(pg, root, env):
    source = Cluster(pg, root / "app-source", root / "app-source")
    target = Cluster(pg, root / "app-target", root / "app-target")
    database = "funding_check_encrypted"
    try:
        for cluster in (source, target):
            cluster.start()
            scalar(cluster, f"CREATE ROLE {MIGRATION_OWNER} LOGIN")
            scalar(cluster, "CREATE ROLE casebaton_test_runtime LOGIN")
            scalar(cluster, f"CREATE DATABASE {database} OWNER {MIGRATION_OWNER}")
        run([ROOT / "bin/casebaton-migrate", "up"], source.environment(database, MIGRATION_OWNER),
            stdout=subprocess.DEVNULL)
        source.psql(database, "-q", "-v", "runtime_role=casebaton_test_runtime", "-f", ROOT / "db/grant_runtime.sql",
                    user=MIGRATION_OWNER, stdout=subprocess.DEVNULL)
        source.psql(database, "-q", "-f", ROOT / "db/tests/fixture.sql", stdout=subprocess.DEVNULL)
        source.psql(database, "-qc", "GRANT USAGE ON SCHEMA fixture TO casebaton_test_runtime")
        postgres = {key: value for key, value in source.environment(database).items() if key.startswith("PG")}
        settings = {
            **env, **postgres, "CASEBATON_FUNDING_TEST": "1", "CASEBATON_BACKUP_TAG": "fixture-app",
            "CASEBATON_RECOVERY_TARGET_SOCKET": str(target.socket), "CASEBATON_RECOVERY_DEPLOY": str(ROOT / "deploy"),
            "CASEBATON_HTTP_ROUTE_LOG": str(root / "route-status.log"),
        }
        run(["go", "test", "-count=1", "-v", "-run", "^TestOpeningRecoveryFencesOldSessionsAndLostEffects$",
             "./internal/staff"], settings, cwd=ROOT)
        print("PASS restored the application runtime into a fresh cluster, fenced both effects and reconciled them", flush=True)
    finally:
        target.stop()
        source.stop()


def main():
    backup = ROOT / "deploy/backup.sh"
    restore = ROOT / "deploy/restore-backup.sh"
    if not (ROOT / "bin/casebaton-migrate").is_file():
        raise SystemExit("Run make build to prepare the migration binary.")
    if not shutil.which("restic"):
        raise SystemExit("Install Restic 0.18 or later for the backup rehearsal.")
    pg = postgres_bin()
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="cb-backup-", dir="/tmp") as tmp:
        root = Path(tmp)
        source = Cluster(pg, root / "source", root / "source")
        target = Cluster(pg, root / "restore", root / "restore")
        wal = root / "wal"
        wal.mkdir(mode=0o700)
        password = root / "password"
        password.touch(mode=0o600)
        password.write_text("disposable-backup-proof-only\n")
        env = {
            **source.environment("postgres"),
            "PATH": str(pg) + ":" + os.environ["PATH"],
            "RESTIC_REPOSITORY": str(root / "independent-repository"),
            "RESTIC_PASSWORD_FILE": str(password),
            "CASEBATON_BACKUP_TAG": "fixture",
            "CASEBATON_BACKUP_DIRECT": "1",
            "CASEBATON_WAL_DIR": str(wal),
        }
        try:
            source.start()
            target.start()
            run(["restic", "init"], env, stdout=subprocess.DEVNULL)
            scalar(source, "CREATE ROLE recovery_probe LOGIN")
            scalar(target, "CREATE ROLE recovery_probe LOGIN")
            seed = """
                CREATE TABLE patients (id int PRIMARY KEY, label text NOT NULL);
                CREATE TABLE episodes (id int PRIMARY KEY, patient_id int NOT NULL REFERENCES patients);
                ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
                ALTER TABLE patients FORCE ROW LEVEL SECURITY;
                CREATE POLICY own_fixture ON patients USING (id=1);
                GRANT SELECT ON patients, episodes TO recovery_probe;
                INSERT INTO patients VALUES (1, 'synthetic-backup-plaintext-test'), (2, 'other');
                INSERT INTO episodes VALUES (1, 1);
            """
            scalar(source, seed)
            run([backup, "logical"], env, stdout=subprocess.DEVNULL)
            logical = snapshots(env, "logical")[-1]["id"]
            failed = subprocess.run([backup, "logical"], env={**env, "PGDATABASE": "absent"},
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            assert failed.returncode != 0 and len(snapshots(env, "logical")) == 1
            target_connection = {key: value for key, value in target.environment("postgres").items()
                                 if key.startswith("PG")}
            target_env = {**env, **target_connection}
            run([restore, "logical", logical], target_env, stdout=subprocess.DEVNULL)
            repeated = subprocess.run([restore, "logical", logical], env=target_env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            assert repeated.returncode != 0
            assert scalar(target, "SELECT count(*) FROM patients") == "2"
            assert scalar(target, "SELECT count(*) FROM patients", user="recovery_probe") == "1"
            assert scalar(target, "SELECT count(*) FROM episodes") == "1"
            assert scalar(target, "SELECT count(*) FROM pg_constraint WHERE conrelid='episodes'::regclass AND contype='f' AND convalidated") == "1"
            wrong = root / "wrong-password"
            wrong.touch(mode=0o600)
            wrong.write_text("wrong-disposable-password\n")
            bad_auth = {**env, "RESTIC_PASSWORD_FILE": str(wrong)}
            assert subprocess.run(["restic", "snapshots"], env=bad_auth, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0
            assert all(b"synthetic-backup-plaintext-test" not in p.read_bytes()
                       for p in (root / "independent-repository" / "data").rglob("*") if p.is_file())
            run(["restic", "check", "--read-data"], env, stdout=subprocess.DEVNULL)
            print(f"PASS encrypted logical restore into distinct cluster, counts, FK and runtime RLS ({time.monotonic()-started:.2f}s)", flush=True)
            rehearse_pitr(pg, root, source, wal, backup, restore, env)
            rehearse_application(pg, root, env)
        finally:
            target.stop()
            source.stop()


if __name__ == "__main__":
    main()
