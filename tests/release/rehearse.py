"""Disposable CI rehearsal. Only the isolated stack with test_owner is accepted."""
import os
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SITE = Path(os.environ['TEST_RELEASE_ROOT'])
if (SITE/'show-games').exists() or not (SITE/'app/api/games/route.ts').is_file():
    raise RuntimeError('Invalid server checkout')
sys.path.insert(0,str(SITE/'deploy/release'))
from release import Release, require, run
from agents import rehearsal

os.umask(0o077)
require(os.environ.get('INVITRO_TEST_STACK')=='compose' and os.environ.get('GITHUB_ACTIONS')=='true',
        'Use the isolated CI workflow')
r = Release(ROOT/'work',os.environ['GITHUB_SHA'],fixture=True)
require(r.query('postgres',"SELECT count(*) FROM tickets")=='2','Missing test games')
require(r.query('postgres',"SELECT count(*) FROM broadcast_posts WHERE delivery='queued'")=='1','Missing retry fixture')
r.envfile.write_text(''.join(k+'='+secrets.token_hex(32)+'\n' for k in [
    'STUDIO_ACCESS_TOKEN','STUDIO_PASSWORD','STUDIO_LOGIN','MAIL_OTP_SECRET','AUTODJ_READ_TOKEN_SHA256',
    'INVITRO_SUPPORT_API_KEY','SMTP_PASSWORD','SMTP_USER'])+'MAIL_FROM=test@example.invalid\n')
r.prepare()
try:
    # Freeze the disposable source. Generate a legacy R2 snapshot from the two synthetic attachments.
    run('docker','compose','-p','invitro-stack-rehearsal','-f',ROOT/'deploy/microservices/compose.stack.yaml',
        'stop','web','broadcast','media','public-read','event','identity')
    r.query('postgres',"INSERT INTO media_upload_usage VALUES('',0,NULL) ON CONFLICT DO NOTHING;")
    password = next(v.split('=',1)[1] for v in (ROOT/'work/stack-fixture/postgres.env').read_text().splitlines()
                    if v.startswith('POSTGRES_PASSWORD='))
    url = r.root/'source.url'
    url.write_text('postgres://test_owner:'+password+'@'+r.pg+':5432/postgres')
    snapshot = r.root/'legacy'
    snapshot.mkdir()
    r.transfer('export',snapshot,url,'2','16')
    before = r.backup(snapshot)
    r.restore(before)
    require(r.query(r.target,"SELECT count(*) FROM invitro_media.objects")=='2','Missing assets')
    r.start()
    rehearsal(r)
    r.verify_rows(before)
    # A value-only change without changing the row count must fail the acceptance gate.
    r.query(r.target,"UPDATE participants SET first=first||'-after-restore'")
    require(r.fingerprint(r.target)!=before,'Modified row undetected')
    require(r.fingerprint(r.source)==before,'Original data changed')
    print('Backup, restore, R2 migration, service probes and mutation detection passed.')
finally:
    r.compose('down')
