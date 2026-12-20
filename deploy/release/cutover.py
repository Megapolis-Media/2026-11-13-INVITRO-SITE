"""Initial migration under the production SSH controller, after explicit owner approval."""
import json
import os
import re
import shutil
import signal
import sys
import time
from pathlib import Path
from release import HERE, REPO, Release, require, run

BASE = Path('/srv/invitrotv-release')
ACTIVE = BASE/'active-release'
FLAG = Path('/srv/invitrotv-pg-switch/maintenance')
NGINX = Path('/etc/nginx/conf.d/invitrotv-pg.conf')
APP, API = 'invitro-pg-live-app-1', 'invitro-pg-live-db-api-1'
R2 = Path('/var/lib/docker/volumes/invitro-pg-live_app_data/_data/state/v3/r2')
REMOTE = 'https://github.com/Megapolis-Media/2026-11-13-INVITRO-SITE.git'


def replace(path, text, mode=0o600):
    tmp = path.with_suffix('.next')
    with tmp.open('x') as out:
        out.write(text)
        out.flush()
        os.fsync(out.fileno())
    tmp.chmod(mode)
    tmp.replace(path)


def nginx_config(current, revision):
    old = 'proxy_pass https://127.0.0.1:18177;'
    flag = 'if (-f '+FLAG.as_posix()+') { return 503; }'
    require(current.count(old)==1 and current.count(flag)==1 and
            'proxy_set_header X-Real-IP $remote_addr;' in current,'Ingress drift')
    # Only loopback GETs to the acceptance paths may pass during the final checks.
    guard = f"""set $invitro_block 0;
        if (-f {FLAG.as_posix()}) {{ set $invitro_block 1; }}
        if ($invitro_local_probe) {{ set $invitro_block 0; }}
        if ($invitro_block) {{ return 503; }}"""
    header = 'add_header X-Invitro-Revision '+revision+' always;'
    return ("""map "$remote_addr:$request_method:$uri" $invitro_local_probe {
    default 0;
    "127.0.0.1:GET:/" 1;
    "127.0.0.1:GET:/api/event" 1;
    "127.0.0.1:GET:/healthz" 1;
    "127.0.0.1:GET:/api/lottery/stats" 1;
}
""" + current.replace(flag,guard).replace(old,
       header+'\n        proxy_pass http://127.0.0.1:18178;').replace(
       '    location / {\n        set $invitro_block',
       '    location = /metrics { return 404; }\n    location / {\n        set $invitro_block'))


def reload_nginx(text):
    replace(NGINX,text,0o644)
    run('nginx','-t')
    run('systemctl','reload','nginx')
    time.sleep(2)


def smoke(revision):
    for path in ['/healthz','/','/api/event','/api/lottery/stats']:
        headers = run('curl','-fsS','--max-time','10','--noproxy','*','--resolve','invitrotv.ru:443:127.0.0.1',
                      '-o','/dev/null','-D','-','https://invitrotv.ru'+path)
        require('x-invitro-revision: '+revision in headers.lower() and
                headers.split()[1]==('204' if path=='/healthz' else '200'),'Wrong upstream or status')


def healthy(container):
    for _ in range(60):
        if run('docker','inspect','-f','{{.State.Health.Status}}',container)=='healthy':
            return
        time.sleep(2)
    raise RuntimeError('Unhealthy '+container)


def approved(revision):
    require(run('git','ls-remote',REMOTE,'refs/heads/master').split()[0]==revision,'Master changed')
    require(REPO.name==revision and REPO.parent==BASE/'approved','Wrong release directory')


def cutover(revision):
    approved(revision)
    old_marker = ACTIVE.read_text()
    old_sha, old_image = old_marker.split()
    require(old_sha=='1f54655025365285fe7f39367930dc4efe98ec60' and
            old_image==run('docker','inspect','-f','{{.Config.Image}}',APP), 'Unexpected source release')
    require(R2.is_dir() and not FLAG.exists() and not (BASE/'services-active').exists(),'Source is not live')
    for name in (APP,API,'invitro-pg-live-postgres-1'):
        healthy(name)
    current = NGINX.read_text()
    candidate = nginx_config(current,revision)
    require('location = /metrics' in candidate,'Expected metrics guard')
    r = Release(BASE/'backups',revision)
    print('Release files and recovery snapshots:',r.root,flush=True)
    (r.root/'old-nginx.conf').write_text(current)
    (r.root/'old-active').write_text(old_marker)
    r.prepare()
    require(shutil.disk_usage(BASE).free>10*1024**3,'Insufficient space for snapshot and WAL')
    # Fail before any outage if the monitoring handoff is incomplete.
    monitor = HERE/'monitoring'/'agent.sh'
    run('bash',monitor,'check',r.root)
    approved(revision)
    require(NGINX.read_text()==current and ACTIVE.read_text()==old_marker,'Source changed')
    started = ingress = observing = False
    FLAG.touch(mode=0o644,exist_ok=False)
    try:
        # Drain in-flight requests and stop all legacy writers before taking either snapshot.
        time.sleep(25)
        run('docker','stop','-t','60',APP,API)
        require(r.query('postgres',"SELECT count(*) FROM pg_stat_activity WHERE datname='invitro' AND backend_type='client backend'")=='0',
                'Unexpected source connections')
        before = r.backup(R2)
        r.restore(before)
        started = True
        r.start()
        r.verify_rows(before)
        observing = True
        run('bash',monitor,'up',r.root)
        approved(revision)
        ingress = True
        reload_nginx(candidate)
        smoke(revision)
        r.verify_rows(before)
        replace(ACTIVE,revision+' invitro-web:'+revision+'\n')
        replace(BASE/'services-active',str(r.root)+'\n')
        run('sync','-f',BASE)
        FLAG.unlink()  # Point of no automatic rollback: new user writes can arrive immediately.
    except BaseException:
        if not FLAG.exists():
            raise
        for signum in (signal.SIGTERM,signal.SIGINT,signal.SIGHUP):
            signal.signal(signum,signal.SIG_IGN)
        if ingress:
            reload_nginx(current)
        if observing:
            run('bash',monitor,'down',r.root)
        if started:
            r.compose('stop')
        run('docker','start',API)
        healthy(API)
        run('docker','start',APP)
        healthy(APP)
        run('curl','-kfsS','--max-time','10','-H','Host: invitrotv.ru','-o','/dev/null','https://127.0.0.1:18177/api/event')
        replace(ACTIVE,old_marker)
        (BASE/'services-active').unlink(missing_ok=True)
        FLAG.unlink()
        raise
    print('Committed release',revision,flush=True)


def interrupt(*_):
    raise InterruptedError('Release interrupted')


if __name__=='__main__':
    import fcntl
    os.umask(0o077)
    require(os.getuid()==0 and len(sys.argv)==2 and re.fullmatch('[a-f0-9]{40}',sys.argv[1]),'Expected master SHA')
    for sig in (signal.SIGTERM,signal.SIGINT,signal.SIGHUP):
        signal.signal(sig,interrupt)
    with (BASE/'release.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        cutover(sys.argv[1])
