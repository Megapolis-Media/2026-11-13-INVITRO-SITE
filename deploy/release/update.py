"""Compatible application updates after the one-time PostgreSQL cutover."""
import os
import re
import shutil
import signal
import sys
import time
from pathlib import Path
from cutover import ACTIVE, BASE, FLAG, NGINX, approved, reload_nginx, replace, smoke
from release import SERVICES, digest, require, run

PROJECT = 'invitro-services'
PG = 'invitro-pg-live-postgres-1'
NAMES = ['mail', *SERVICES, 'web']


def config(sha):
    require(re.fullmatch('[a-f0-9]{40}',sha), 'Invalid release')
    return BASE/'approved'/sha/'deploy/release/compose.yaml'


def compose(root, sha, *args):
    file = config(sha)
    env = {**os.environ, 'REVISION':sha, 'INVITRO_DELIVERY_REPORTS':'1'}
    return run('docker','compose','-p',PROJECT,'--env-file',root/'release.env',
               '-f',file,'--parallel','3',*args,env=env,timeout=1400)


def verify(sha):
    for name in NAMES:
        info = run('docker','inspect','--format','{{.Config.Image}} {{.State.Health.Status}}',
                   f'{PROJECT}-{name}-1')
        require(info == f'invitro-{name}:{sha} healthy','Unexpected image or health: '+name)


def backup(root, target):
    require(re.fullmatch('invitro_ms_[0-9a-f]{12}',target),'Unexpected database')
    require(shutil.disk_usage(BASE).free>8*1024**3,'Insufficient backup space')
    dump = root/'database.dump'
    with dump.open('xb') as f:
        run('docker','exec',PG,'pg_dump','-U','invitro_admin','-Fc','-d',target,stdout=f)
    with dump.open('rb') as f:
        toc = run('docker','exec','-i',PG,'pg_restore','-l',stdin=f)
    for name in ['participants','tickets','broadcast_posts','ticket_mail','objects']:
        require(' '+name+' ' in toc,'Incomplete backup')
    (root/'backup.sha256').write_text(digest(dump)+'  database.dump\n')


def start(root, sha):
    # Reuse the production networks and credentials. Do not start transfer or replace PostgreSQL.
    compose(root,sha,'up','-d','--no-build','--wait','--wait-timeout','120',*NAMES)
    verify(sha)


def update(sha):
    approved(sha)
    root = Path((BASE/'services-active').read_text().strip()).resolve()
    require(root.parent==BASE/'backups' and root.name.startswith('switch-') and not FLAG.exists(),'Not live')
    marker = ACTIVE.read_text()
    old = marker.split()[0]
    require(old!=sha and marker.split()==[old,'invitro-web:'+old],'Unexpected release')
    verify(old)
    nginx = NGINX.read_text()
    header = 'add_header X-Invitro-Revision '+old+' always;'
    require(nginx.count(header)==1 and 'proxy_pass http://127.0.0.1:18178;' in nginx,'Ingress drift')
    new = nginx.replace(header,header.replace(old,sha))
    snapshot = BASE/'backups'/('update-'+sha[:12]+'-'+str(time.time_ns()))
    snapshot.mkdir(mode=0o700)
    (snapshot/'old-active').write_text(marker)
    (snapshot/'old-nginx.conf').write_text(nginx)
    print('Building approved services',sha,flush=True)
    compose(root,sha,'build',*NAMES)
    backup(snapshot,(root/'target').read_text().strip())
    approved(sha)
    verify(old)
    require(NGINX.read_text()==nginx and ACTIVE.read_text()==marker,'Concurrent change')
    print('Snapshot verified. Updating services.',flush=True)
    try:
        start(root,sha)
        reload_nginx(new)
        smoke(sha)
        replace(ACTIVE,sha+' invitro-web:'+sha+'\n')
    except BaseException:
        print('Reinstating previous images on the same live database',flush=True)
        start(root,old)
        reload_nginx(nginx)
        replace(ACTIVE,marker)
        smoke(old)
        raise
    print('Healthy release',sha,flush=True)


if __name__=='__main__':
    os.umask(0o077)
    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        signal.signal(sig,lambda *_:sys.exit(1))
    update(sys.argv[1])
