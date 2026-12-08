# CaseBaton backup and restore

The backup operator sends PostgreSQL backups to a separate encrypted Restic repository. The operator can recover a logical snapshot or replay archived WAL to a chosen point in time. The independently protected booking and patient-contact journal stays outside both kinds of database backup.

## Set up the backup job

1. Provision a private backup repository on storage outside the database host. Use credentials scoped to this facility and cluster. Protect older snapshots against deletion from the database host with an append-only service or a separate storage retention policy. Keep repository administration and restore credentials separately. Record the approved location and retention schedule with the site information officer.
2. Run `deploy/make-secrets.sh` on the backup-enabled installation to create its owner-only PostgreSQL backup password file. This also works on an existing installation and preserves the database password. Create a mode-`0700` WAL spool on encrypted storage. Give the PostgreSQL container's host user write access. Use a separate spool and backup tag for each PostgreSQL cluster, including a new cluster that inherits a restored timeline. Do not mix archives from independent clusters.
3. Put the backup configuration in a mode-`0600` operator environment file outside the checkout. Use the same spool location when starting Compose and running the backup jobs. Point Restic to a private repository locator and a distinct, private encryption password file. The example uses paths only.

   ```sh
   export CASEBATON_BACKUP_TAG=site1-primary
   export CASEBATON_WAL_DIR=/var/lib/casebaton-wal/site1-primary
   export RESTIC_REPOSITORY_FILE=/etc/casebaton/repository
   export RESTIC_PASSWORD_FILE=/etc/casebaton/repository-password
   ```

4. Initialize the repository with the backup administrator's account. Start the database with the backup Compose override during an approved maintenance window. It adds the WAL archive mount and a one-minute switch interval for an active WAL segment. The database still has no network interface. Restic runs on the host and does not give the staff app or PostgreSQL container repository credentials.

   ```sh
   . /etc/casebaton/backup.env
   docker compose --env-file deploy/.env -f deploy/compose.yaml -f deploy/backup.compose.yaml up -d postgres
   deploy/backup.sh base
   deploy/backup.sh wal
   deploy/backup.sh logical
   ```

5. Install [the example schedule](../deploy/backup-crontab.example) for the backup operator. It sends archived WAL every five minutes. A logical dump and a physical base run nightly in separate windows. The full backups share a lock. WAL uploads have their own lock so a long dump or base backup can continue while new segments reach the repository. Configure the site's job-failure and storage alerts. Verify the remote snapshot inventory, archive progress and the private spool's remaining space. A stalled archive job can fill both the spool and PostgreSQL's WAL directory.

The physical base and logical dumps stream directly to Restic. If PostgreSQL exits before finishing, Restic cancels the snapshot. A WAL archive is acknowledged only after its bytes and directory entry reach the spool. The off-server recovery point advances when the next successful WAL backup reaches the separate repository. A successful WAL backup can contain only old segments if archiving stopped. Compare the database archiver's last success and failed count, changes in database activity and the remote archive contents. The schedule supports a 15-minute recovery-point target under normal operation. Measure the actual gap on the intended infrastructure.

Keep enough WAL history to recover from the oldest retained physical base, including timeline history. Verify a snapshot in the independent repository before pruning its source spool. The jobs leave retention and pruning to the backup administrator. The backup operator needs local Docker access to read the private database socket as the PostgreSQL administrator. The normal application and migration roles remain separate. Store the exact release, private site configuration, active legal holds, erasure suppressions and recovery procedures under the site's operator controls.

## Restore into a fresh isolated cluster

Freeze external effects first. Stop new booking instructions and patient-contact authorisations. Contact any staff member who already saw an instruction. Advance the generation in the surviving independent journal through its storage operator. Keep staff network access, mail delivery and other integrations disabled during restore.

Select full snapshot IDs from the repository inventory. Check the facility and cluster tag, capture date and intended restore point. Re-establish the deployment from its recorded release and private configuration.

### Restore a logical snapshot

Create an empty database on a fresh PostgreSQL 18 cluster with the saved role names and matching socket configuration. Run the restore as its database administrator. Use a private, encrypted temporary directory for the authenticated dump, which the restore command removes on exit. The restore applies the archive as one transaction.

```sh
export PGHOST=/srv/casebaton-recovery/socket
export PGDATABASE=casebaton
export PGUSER=postgres
export PGPASSFILE=/srv/casebaton-recovery/restore.pgpass
export TMPDIR=/srv/casebaton-recovery/temporary
deploy/restore-backup.sh logical "$LOGICAL_SNAPSHOT"
```

### Restore to a point in time

Choose a physical base completed before the target and an archive snapshot with a continuous WAL sequence from that base through the target. Use a new path with no existing database. Bring the physical backup up with a compatible PostgreSQL 18 release and matching architecture. Leave it off the network and disable archive writes and external jobs. The staging command creates `recovery.signal`, expands the authenticated physical base and verifies the downloaded WAL archive. The operator sets a private socket, `archive_mode=off`, a `restore_command` that reads from the restored WAL directory, `recovery_target_time` or `recovery_target_name`, and `recovery_target_action=pause` before starting PostgreSQL.

```sh
deploy/restore-backup.sh pitr "$BASE_SNAPSHOT" "$WAL_SNAPSHOT" /srv/casebaton-recovery/attempt1
```

Set `WAL_FILES` to the directory containing the recovered segments under `wal`. Create the private socket directory and set the incident-approved time in `RECOVERY_POINT`, with its time zone. This example opens a read-only server at the chosen point.

```sh
RECOVERY_ROOT=/srv/casebaton-recovery/attempt1
pg_ctl -D "$RECOVERY_ROOT/pgdata" -l "$RECOVERY_ROOT/postgres.log" -w start \
  -o "-c archive_mode=off -c listen_addresses='' -c unix_socket_directories=$RECOVERY_SOCKET \
      -c unix_socket_permissions=0700 -c restore_command='cp $WAL_FILES/%f %p' \
      -c recovery_target_time='$RECOVERY_POINT' -c recovery_target_action=pause"
```

Inspect the recovery log and confirm that `pg_get_wal_replay_pause_state()` reports `paused` at the chosen target. Verify the affected data and resume recovery with `pg_wal_replay_resume()` so this isolated test cluster completes recovery. Keep the application and external effects fenced during the following checks.

### Return to safe service

1. Check migration versions and checksums. Check representative row counts, foreign keys and access with the unprivileged runtime login. Reapply approved legal holds and erasure suppressions. Rotate sensitive credentials when the incident requires it.
2. Open the recovery workspace with new staff sessions. Confirm old sessions are refused. Scan the independent journal from the verified common point. Compare both booking and contact markers to the hospital's native records and resolve any missing or uncertain effects.
3. Verify that neither old command can issue a second instruction. Record disposition evidence, resolve older open offers and move/contact intents, and obtain the facility's approval before releasing the fence. Record the restored point, observed data-loss window, time to safe service and any still-fenced scopes.

## Local rehearsal

Run `make test-backup-restore` on Linux with PostgreSQL 18 and Restic 0.18 or later. The drill uses disposable private sockets and a temporary Restic repository separate from all PostgreSQL data directories. It checks an authenticated logical restore, an encrypted physical restore that replays WAL to a named point, counts, constraints and runtime row security. It also runs the application with a booking handoff and patient-contact event after a backup, restores the backup into another fresh cluster, rejects the pre-restore sessions and commands, and reconciles both surviving markers before releasing the fence.

The local repository demonstrates encryption and backup/restore behavior. Site acceptance still depends on off-host storage access, deletion protection, protection and custody of the independent journal, job and storage alerts, recovery against site-sized data, and a facility-supervised recovery rehearsal.
