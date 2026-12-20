"""One-time transition from invitro-pg-live. No production action on import."""
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
SQL = HERE.parent / 'microservices'
NODE = 'node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54'
SERVICES = ['public-read', 'identity', 'participation', 'broadcast', 'event', 'media', 'support']


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, data=None, stdin=None, stdout=None, env=None, timeout=600):
    result = subprocess.run(args, input=data, stdin=stdin, env=env, timeout=timeout, check=True,
                            stdout=stdout or subprocess.PIPE)
    return (result.stdout or b'').decode().strip()


def digest(file):
    sha = hashlib.sha256()
    with file.open('rb') as f:
        for chunk in iter(lambda: f.read(1024*1024), b''):
            sha.update(chunk)
    return sha.hexdigest()


class Release:
    def __init__(self, base, revision, fixture=False):
        require(bool(re.fullmatch('[a-f0-9]{40}', revision)), 'Invalid revision')
        self.revision = revision
        self.fixture = fixture
        self.root = base / ('switch-' + revision[:12] + '-' + secrets.token_hex(4))
        self.config = self.root / 'config'
        self.config.mkdir(mode=0o700, parents=True)
        self.envfile = self.root / 'invitrotv.env' if fixture else Path('/srv/invitrotv-pg-secrets-production/invitrotv.env')
        self.project = 'invitro-ms-test' if fixture else 'invitro-services'
        self.target = 'invitro_ms_' + secrets.token_hex(6)
        self.pg = 'invitro-stack-rehearsal-postgres-1' if fixture else 'invitro-pg-live-postgres-1'
        self.source = 'postgres' if fixture else 'invitro'
        self.user = 'test_owner' if fixture else 'invitro_admin'
        self.network = 'invitro-stack-rehearsal_store' if fixture else 'invitro-pg-live_data'
        self.image = 'invitro-transfer:' + revision
        self.env = {**os.environ, 'REVISION':revision, 'CONFIG_DIR':str(self.config),
                    'STORE_NETWORK':self.network, 'INVITRO_LOG_DRIVER':'json-file' if fixture else 'journald'}
        (self.root/'release.env').write_text(''.join(f'{k}={self.env[k]}\n' for k in
            ['REVISION','CONFIG_DIR','STORE_NETWORK','INVITRO_LOG_DRIVER']))
        (self.root/'target').write_text(self.target+'\n')

    def compose(self, *args):
        return run('docker','compose','--project-name',self.project,'-f',HERE/'compose.yaml',
                   *args,env=self.env,timeout=1400)

    def query(self, db, sql):
        return run('docker','exec','-i',self.pg,'psql','-XAtqw','-v','ON_ERROR_STOP=1',
                   '-U',self.user,'-d',db,data=sql.encode())

    def fingerprint(self, db):
        result = self.query(db,(HERE/'verify.sql').read_text())
        require('participants|' in result and 'tickets|' in result and 'broadcast_posts|' in result,
                'Incomplete manifest')
        return result

    def prepare(self):
        require(self.envfile.is_file(), 'Missing site environment')
        run('docker','run','--rm','--network','none','--user',str(os.getuid()),'-v',f'{self.envfile}:/input/invitrotv.env:ro',
            '-v',f'{HERE}/configure.mjs:/configure.mjs:ro','-v',f'{self.config}:/output',
            NODE,'node','/configure.mjs',self.target,self.pg)
        self.compose('config','--quiet')
        self.compose('--parallel','3','build')
        # The VPS uses Compose's built-in BuildKit. Standalone docker build uses the legacy builder.
        self.compose('--profile','offline-transfer','build','transfer')
        require(not self.compose('ps','-aq'), 'Existing service project. Refusing initial migration')
        for name in ['web','mail',*SERVICES]:
            actual = run('docker','inspect','--type=image','-f','{{index .Config.Labels "org.opencontainers.image.revision"}}',
                         f'invitro-{name}:{self.revision}')
            require(actual==self.revision, 'Unexpected image revision')

    def transfer(self, mode, directory, url, count, size):
        return run('docker','run','--rm','--network',self.network,
                   '-v',f'{directory}:/snapshot','-v',f'{url}:/input/media.url:ro',
                   self.image,mode,'/snapshot',count,size,timeout=900)

    def backup(self, source_r2):
        before = self.fingerprint(self.source)
        (self.root/'before.txt').write_text(before+'\n')
        dump = self.root/'database.dump'
        with dump.open('xb') as f:
            run('docker','exec',self.pg,'pg_dump','-U',self.user,'-d',self.source,'-Fc',
                *(['--exclude-schema=invitro_*'] if self.fixture else []),stdout=f)
            f.flush()
            os.fsync(f.fileno())
        archive = self.root/'r2.tar'
        run('tar','-C',source_r2,'-cf',archive,'.')
        hashes = {f.name:digest(f) for f in (dump,archive)}
        (self.root/'backup.sha256').write_text(''.join(f'{h}  {n}\n' for n,h in hashes.items()))
        run('sync','-f',self.root)
        require(self.fingerprint(self.source)==before, 'Source changed during backup')
        return before

    def restore(self, before):
        # The existing database and R2 directory never receive DDL, imports or updates.
        for line in (self.root/'backup.sha256').read_text().splitlines():
            sha,name = line.split()
            require(digest(self.root/name)==sha,'Corrupt backup')
        self.query('postgres', f'CREATE DATABASE {self.target} TEMPLATE template0;\n'
                   f'REVOKE ALL ON DATABASE {self.target} FROM PUBLIC;')
        with (self.root/'database.dump').open('rb') as f:
            run('docker','exec','-i',self.pg,'pg_restore','-U',self.user,'-d',self.target,
                '--single-transaction','--no-owner','--no-privileges','--exit-on-error',stdin=f)
        require(self.fingerprint(self.target)==before,'Restored rows or sequences differ')
        for service in SERVICES:
            self.query(self.target,(SQL/(service+'.sql')).read_text())
        self.query(self.target,(self.config/'roles.sql').read_text())
        (self.config/'roles.sql').unlink()
        count,size = self.query(self.target,"SELECT count(*),coalesce(sum(bytes),0) FROM media_upload_usage WHERE object_key<>'';").split('|')
        copy = self.root/'r2-copy'
        copy.mkdir()
        run('tar','-C',copy,'-xf',self.root/'r2.tar')
        self.transfer('import',copy,self.config/'media.url',count,size)
        (self.config/'media.url').unlink()
        self.verify_rows(before)

    def verify_rows(self, before):
        after = self.fingerprint(self.target)
        (self.root/'after.txt').write_text(after+'\n')
        require(before==after and self.fingerprint(self.source)==before,'Data changed before activation')
        print('Matched all rows and sequences:',len(after.splitlines()),flush=True)

    def start(self):
        self.compose('up','--no-build','--wait','--wait-timeout','150')
        run('docker','run','--rm','--network',self.project+'_telemetry',
            '-v',f'{self.envfile}:/input/invitrotv.env:ro','-v',f'{self.config}/metrics.token:/input/metrics.token:ro',
            '-v',f'{HERE}/verify.mjs:/verify.mjs:ro',NODE,'node','/verify.mjs',timeout=120)
        print('Private probes passed',flush=True)


if __name__ == '__main__':
    sys.exit('Use cutover.py with the approved master SHA or tests/release/rehearse.py on CI.')
