"""Run staff checks on a disposable PostgreSQL server with the normal service grants."""

import argparse
import contextlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.request import urlopen
from urllib.error import HTTPError

from dev_db import APP_USER, MIGRATION_OWNER, ROOT, Cluster, postgres_bin
from staff_rehearsal import DATABASE, prepare, write_accounts, write_samples


def database_tests(cluster):
    # The import and funding tests write different scenarios. Each starts on its own copy.
    cluster.psql("postgres", "-qc", f"CREATE DATABASE import_check TEMPLATE {DATABASE}")
    env = cluster.environment("import_check", APP_USER)
    env["CASEBATON_IMPORT_TEST_DSN"] = f"host={cluster.socket} port=5432 dbname=import_check user={APP_USER}"
    subprocess.run(["go","test","-count=1","-run","^TestImport","./internal/staff"], env=env, cwd=ROOT, check=True)

    cluster.psql("postgres", "-qc", "CREATE ROLE casebaton_test_runtime LOGIN")
    cluster.psql("postgres", "-qc", f"CREATE DATABASE funding_template OWNER {MIGRATION_OWNER}")
    subprocess.run([ROOT/"bin/casebaton-migrate","up"],env=cluster.environment("funding_template",MIGRATION_OWNER),check=True)
    cluster.psql("funding_template","-q","-v","runtime_role=casebaton_test_runtime","-f",ROOT/"db/grant_runtime.sql",
                 user=MIGRATION_OWNER,stdout=subprocess.DEVNULL)
    cluster.psql("funding_template","-q","-f",ROOT/"db/tests/fixture.sql",stdout=subprocess.DEVNULL)
    cluster.psql("funding_template","-qc","GRANT USAGE ON SCHEMA fixture TO casebaton_test_runtime")
    names = subprocess.check_output(["go","test","-list","^Test(Funding|Opening|ReservePermission)","./internal/staff"],cwd=ROOT,text=True).splitlines()
    for i, name in enumerate(n for n in names if n.startswith(("TestFunding","TestOpening","TestReservePermission"))):
        database = f"funding_check_{i}"
        cluster.psql("postgres","-qc",f"CREATE DATABASE {database} TEMPLATE funding_template")
        env = {**cluster.environment(database), "CASEBATON_FUNDING_TEST":"1"}
        subprocess.run(["go","test","-count=1","-run",f"^{name}$","./internal/staff"],cwd=ROOT,env=env,check=True)


@contextlib.contextmanager
def staff_process(cluster, accounts):
    # Port zero asks the OS for an unused loopback port.
    with subprocess.Popen([ROOT/"bin/casebaton-staff","-accounts",accounts,"-listen","127.0.0.1:0"],
                          env=cluster.environment(DATABASE, APP_USER),stdout=subprocess.PIPE,text=True) as proc:
        try:
            line = proc.stdout.readline()
            if not line.startswith("Staff rehearsal at http://127.0.0.1:"):
                raise RuntimeError("Rehearsal web process failed to start")
            yield line.strip().split()[-1].removesuffix("/staff")
        finally:
            proc.terminate()
            proc.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser",action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir="/tmp",prefix="cb-staff-") as tmp:
        state = Path(tmp)
        cluster = Cluster(postgres_bin(),state,state)
        try:
            cluster.start()
            for role in (APP_USER,MIGRATION_OWNER):
                cluster.psql("postgres","-qc",f"CREATE ROLE {role} LOGIN")
            prepare(cluster)
            if not args.browser:
                database_tests(cluster)
                return
            accounts = state/"accounts.json"
            write_accounts(accounts)
            write_samples(cluster,state,7)
            chrome = os.environ.get("CHROME_BIN") or shutil.which("google-chrome") or shutil.which("chromium")
            if not chrome:
                raise SystemExit("Set CHROME_BIN to the local Chrome or Chromium executable.")
            with staff_process(cluster,accounts) as origin:
                # An unauthenticated browser must never receive staff data.
                try:
                    urlopen(origin+"/v1/session",timeout=5)
                except HTTPError as err:
                    if err.code != 401: raise
                else: raise AssertionError("A signed-out request received session data.")
                env = {**cluster.environment(DATABASE),"STAFF_URL":origin,"STAFF_FILES":tmp,"CHROME_BIN":chrome,
                       "PSQL":str(cluster.bin_dir/"psql")}
                subprocess.run(["node","staffweb/test/rehearsal.mjs"],cwd=ROOT,env=env,check=True)
        finally:
            cluster.stop()


if __name__ == "__main__":
    main()
