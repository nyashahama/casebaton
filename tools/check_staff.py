"""Run staff checks on a disposable PostgreSQL server with the normal service grants."""

import argparse
import contextlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.request import Request, urlopen
from urllib.error import HTTPError

from dev_db import APP_USER, MIGRATION_OWNER, ROOT, Cluster, postgres_bin
from openapi_contract import ContractError, read_contract, registered_routes
from staff_rehearsal import DATABASE, prepare, write_accounts, write_samples


def query_check(cluster):
    # Prepare every SQL statement in the staff packages against the migrated schema as the service.
    env = cluster.environment(DATABASE, APP_USER)
    env["CASEBATON_QUERY_TEST_DSN"] = f"host={cluster.socket} port=5432 dbname={DATABASE} user={APP_USER}"
    subprocess.run(["go","test","-count=1","-run","^TestQueriesMatchSchema$","./internal/staff"], env=env, cwd=ROOT, check=True)


def database_tests(cluster, route_log=None):
    query_check(cluster)
    # The import and funding tests write different scenarios. Each starts on its own copy.
    cluster.psql("postgres", "-qc", f"CREATE DATABASE import_check TEMPLATE {DATABASE}")
    env = cluster.environment("import_check", APP_USER)
    env["CASEBATON_IMPORT_TEST_DSN"] = f"host={cluster.socket} port=5432 dbname=import_check user={APP_USER}"
    if route_log is not None:
        env["CASEBATON_HTTP_ROUTE_LOG"] = str(route_log)
    subprocess.run(["go","test","-count=1","-run","^TestImport","./internal/staff"], env=env, cwd=ROOT, check=True)

    cluster.psql("postgres", "-qc", "CREATE ROLE casebaton_test_runtime LOGIN")
    cluster.psql("postgres", "-qc", f"CREATE DATABASE funding_template OWNER {MIGRATION_OWNER}")
    subprocess.run([ROOT/"bin/casebaton-migrate","up"],env=cluster.environment("funding_template",MIGRATION_OWNER),check=True)
    cluster.psql("funding_template","-q","-v","runtime_role=casebaton_test_runtime","-f",ROOT/"db/grant_runtime.sql",
                 user=MIGRATION_OWNER,stdout=subprocess.DEVNULL)
    cluster.psql("funding_template","-q","-f",ROOT/"db/tests/fixture.sql",stdout=subprocess.DEVNULL)
    cluster.psql("funding_template","-qc","GRANT USAGE ON SCHEMA fixture TO casebaton_test_runtime")
    names = subprocess.check_output(["go","test","-list","^Test(Funding|Opening|ReservePermission|Site)","./internal/staff"],cwd=ROOT,text=True).splitlines()
    for i, name in enumerate(n for n in names if n.startswith(("TestFunding","TestOpening","TestReservePermission","TestSite"))):
        database = f"funding_check_{i}"
        cluster.psql("postgres","-qc",f"CREATE DATABASE {database} TEMPLATE funding_template")
        env = {**cluster.environment(database), "CASEBATON_FUNDING_TEST":"1"}
        if route_log is not None:
            env["CASEBATON_HTTP_ROUTE_LOG"] = str(route_log)
        subprocess.run(["go","test","-count=1","-run",f"^{name}$","./internal/staff"],cwd=ROOT,env=env,check=True)
        cluster.psql("postgres", "-qc", f"DROP DATABASE {database}")


def facility_test(cluster, chrome=None, *, route_log=None, routes=None):
    database = "facility_check"
    cluster.psql("postgres","-qc",f"CREATE DATABASE {database} OWNER {MIGRATION_OWNER}")
    env = cluster.environment(database,MIGRATION_OWNER)
    subprocess.run([ROOT/"bin/casebaton-migrate","up"],env=env,check=True)
    cluster.psql(database,"-q","-v",f"runtime_role={APP_USER}","-f",ROOT/"db/grant_runtime.sql",
                 user=MIGRATION_OWNER,stdout=subprocess.DEVNULL)
    if chrome:
        env["CASEBATON_FACILITY_BROWSER"] = chrome
    if route_log is not None:
        env["CASEBATON_FACILITY_HTTP_ROUTE_LOG"] = str(route_log)
        env["CASEBATON_FACILITY_HTTP_ROUTES"] = json.dumps(sorted(routes))
    subprocess.run(["go","test","-tags","staffui","-count=1","-v","-run","^TestFacility","./cmd/casebaton-staff"],
                   cwd=ROOT,env={**env,"CASEBATON_FACILITY_TEST":"1"},check=True)
    check_site_controls(cluster,database)


def check_site_controls(cluster, database):
    site = json.loads((ROOT/"db/example_site.json").read_text())["facilityId"]
    scope = f"SET app.facility='{site}'; SET search_path=casebaton,pg_catalog;"
    def read(query):
        return cluster.psql(database,"-qAtc",scope+query,user=MIGRATION_OWNER,
                            capture_output=True,text=True).stdout.strip()
    approver, changed = read("SELECT changed_by,changed_at FROM site_control").split("|")
    variables = {"facility_id":site,"approver_id":approver,"expected_changed_at":changed,"policy_revision":"1",
                 "imports":"true","offers":"true","booking":"true","contact":"true","exports":"false",
                 "approval_ref":"test-site-approval"}
    args = [item for name,value in variables.items() for item in ("-v",f"{name}={value}")]
    def run_control():
        return cluster.psql(database,"-q",*args,"-f",ROOT/"db/set_site_controls.sql",user=MIGRATION_OWNER,
                            capture_output=True,text=True)
    run_control()
    try:
        run_control()
    except subprocess.CalledProcessError:
        pass
    else:
        raise AssertionError("A stale operator change replaced the current site controls")
    if read("SELECT booking_enabled AND contact_enabled AND offers_enabled AND booking_mode='staff_mediated' FROM site_control") != "t":
        raise AssertionError("Approved supervised operating settings did not take effect")
    if read("SELECT count(*) FROM audit_event WHERE action='set_site_controls' AND purpose='test-site-approval'") != "1":
        raise AssertionError("Expected one audited transition to supervised operation")
    print("PASS facility operating controls reject stale changes and retain the approval.")


def check_http_routes(route_log, contract, *, facility=False):
    """Validate every synthetic exchange, including failures and individual array members."""
    statuses = {}
    mismatches = set()
    exchanges = 0
    boundary = "facility HTTPS" if facility else "rehearsal loopback"
    if not route_log.is_file():
        raise ContractError(f"The {boundary} tests recorded no HTTP responses.")
    with route_log.open() as trace:
        for line in trace:
            row = json.loads(line)
            route, status = row["pattern"], row["status"]
            try:
                contract.validate(route, status, row["contentType"], row["body"])
            except ContractError as error:
                mismatches.add(str(error))
            statuses.setdefault(route, set()).add(status)
            exchanges += 1
    if facility:
        # Prove the HTTPS trace covers both session outcomes and the provisioned intake path.
        expected = {
            ("POST /v1/login", 404),
            ("GET /v1/session", 200),
            ("GET /v1/session", 401),
            ("GET /v1/facilities/{facility}/sources/{source}/intake-options", 200),
            ("POST /v1/facilities/{facility}/sources/{source}/sessions", 201),
            ("POST /v1/facilities/{facility}/sources/{source}/cases", 201),
        }
        missing = [f"{route}: no HTTP {status} observed" for route, status in sorted(expected)
                   if status not in statuses.get(route, ())]
    else:
        missing = [f"{route}: no success response observed" for route in sorted(contract.operations)
                   if not any(200 <= code < 300 for code in statuses.get(route, ()))]
    for route, codes in sorted(statuses.items()):
        print(f"{route}  {', '.join(str(code) for code in sorted(codes))}")
    if missing or mismatches:
        raise ContractError("Endpoint proof failed:\n  " + "\n  ".join([*missing, *sorted(mismatches)]))
    print(f"PASS OpenAPI validated {exchanges} {boundary} responses across {len(statuses)} registered methods and routes.")


def check_signed_out_routes(origin, contract):
    """Use the real server process to check the access boundary of every API route."""
    for registered in sorted(contract.operations):
        method, template = registered.split(" ", 1)
        route = re.sub(r"\{[^}]+\}", "00000000-0000-4000-8000-000000000000", template.replace("{facility}", "F1"))
        data = b"{}" if method == "POST" else None
        code = "sign_in_required"
        if registered == "POST /v1/login":
            data = b'{"username":"clerk","password":"wrong-test-password"}'
            code = "invalid_login"
        req = Request(origin + route, data=data, method=method,
                      headers={"Content-Type": "application/json"} if data is not None else {})
        try:
            with urlopen(req, timeout=5) as response:
                contract.validate(registered, response.status, response.headers.get("Content-Type", ""), response.read())
                raise AssertionError(f"Signed-out {registered} returned {response.status}")
        except HTTPError as err:
            with err:
                body = err.read()
                contract.validate(registered, err.code, err.headers.get("Content-Type", ""), body)
                if err.code != 401 or json.loads(body) != {"code": code} or err.headers["Cache-Control"] != "no-store":
                    raise AssertionError(f"Signed-out {registered} returned an unexpected error") from err
    print(f"PASS running staff binary protected and matched the OpenAPI schema for all {len(contract.operations)} routes.")


@contextlib.contextmanager
def staff_process(cluster, accounts, journal=None, mail_dir=None):
    # Port zero asks the OS for an unused loopback port.
    command = [ROOT/"bin/casebaton-staff","-accounts",accounts,"-listen","127.0.0.1:0"]
    if journal is not None:
        command.extend(["-booking-journal", str(journal)])
    if mail_dir is not None:
        command.extend(["-mail-dir", str(mail_dir)])
    with subprocess.Popen(command, env=cluster.environment(DATABASE, APP_USER),stdout=subprocess.PIPE,text=True) as proc:
        try:
            line = proc.stdout.readline()
            if not line.startswith("Staff rehearsal at http://127.0.0.1:"):
                raise RuntimeError("Rehearsal web process failed to start")
            yield line.strip().split()[-1].rstrip("/")
        finally:
            proc.terminate()
            proc.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--browser",action="store_true")
    mode.add_argument("--contracts",action="store_true")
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
                route_log = state / "api-responses.ndjson" if args.contracts else None
                contract = read_contract() if args.contracts else None
                routes = registered_routes() if args.contracts else None
                if contract is not None:
                    contract.check_routes(routes)
                database_tests(cluster, route_log)
                facility_log = state / "facility-api-responses.ndjson" if args.contracts else None
                facility_test(cluster, route_log=facility_log, routes=routes)
                if route_log is not None:
                    check_http_routes(route_log, contract)
                    check_http_routes(facility_log, contract, facility=True)
                    accounts = state / "accounts.json"
                    write_accounts(accounts)
                    with staff_process(cluster, accounts) as origin:
                        check_signed_out_routes(origin, contract)
                return
            accounts = state/"accounts.json"
            write_accounts(accounts)
            write_samples(cluster,state,7)
            chrome = os.environ.get("CHROME_BIN") or shutil.which("google-chrome") or shutil.which("chromium")
            if not chrome:
                raise SystemExit("Set CHROME_BIN to the local Chrome or Chromium executable.")
            facility_test(cluster,chrome)
            # The new and earlier staff UIs use separate fixture databases so each can publish its own list revisions.
            cluster.psql("postgres", "-qc", f"CREATE DATABASE earlier_staff_check TEMPLATE {DATABASE}")
            workspace_files = state / "workspace"
            workspace_files.mkdir(mode=0o700)
            workspace_accounts = workspace_files / "accounts.json"
            write_accounts(workspace_accounts)
            with tempfile.TemporaryDirectory(dir="/tmp",prefix="cb-journal-") as journal_tmp:
                journal = Path(journal_tmp)
                os.chmod(journal, 0o700)
                (journal / "generation").write_text("1\n")
                mail_dir = state / "mail"
                mail_dir.mkdir(mode=0o700, exist_ok=True)
                os.chmod(mail_dir, 0o700)
                # Only the workspace rehearsal needs S11 to start and end during the run.
                cluster.psql("postgres", "-qc", f"DROP DATABASE {DATABASE}")
                # Give slower machines more time before the real booking cutoff.
                prepare(cluster, workspace_minutes=int(os.environ.get("STAFF_TEST_MINUTES", "4")))
                write_samples(cluster, workspace_files, 7)
                with staff_process(cluster, workspace_accounts, journal=journal, mail_dir=mail_dir) as origin:
                    env = {**os.environ,"STAFF_URL":origin,"STAFF_FILES":str(workspace_files),"STAFF_MAIL":str(mail_dir),"CHROME_BIN":chrome}
                    subprocess.run(["node","workspace/test/live.mjs"],cwd=ROOT,env=env,check=True)
            cluster.psql("postgres", "-qc", f"DROP DATABASE {DATABASE}")
            cluster.psql("postgres", "-qc", f"ALTER DATABASE earlier_staff_check RENAME TO {DATABASE}")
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
    try:
        main()
    except ContractError as error:
        raise SystemExit(str(error)) from None
