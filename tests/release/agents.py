"""Check both remote write paths against a TLS fixture on a disposable Docker network."""
import os
import re
import secrets
import sys
import time
from pathlib import Path
from release import NODE, HERE, require, run


def rehearsal(r):
    require(r.fixture and os.environ.get('GITHUB_ACTIONS')=='true','CI only')
    cfg = r.root / 'agents'
    cfg.mkdir()
    dest = cfg/'receiver'
    dest.mkdir()
    for name in ('remote-write-token','loki-write-token'):
        (dest/name).write_text(secrets.token_hex(32))
    run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=receiver',
        '-addext','subjectAltName=DNS:receiver','-keyout',dest/'test.key','-out',dest/'central-ca.crt')
    # The GH runner owns these synthetic bind mounts. Agents drop DAC_OVERRIDE.
    # Only the three files explicitly mounted by Compose need to be readable.
    for name in ('central-ca.crt','remote-write-token','loki-write-token'):
        (dest/name).chmod(0o444)
    run('sudo','journalctl','--sync')
    journal = next(p for p in (Path('/var/log/journal'),Path('/run/log/journal'))
                   if (p/Path('/etc/machine-id').read_text().strip()).exists())
    for name in ('agent.yml','host.yml','logs.alloy','compose.yaml'):
        text=(HERE/'monitoring'/name).read_text().replace('https://45.139.78.65:19443','https://receiver:19443')
        text=text.replace('127.0.0.1:9100','receiver:9100').replace('invitro-services_telemetry',r.project+'_telemetry')
        text=text.replace('/etc/invitrotv-observability/',str(dest)+'/').replace('/var/log/journal:',str(journal)+':')
        text=text.replace('network_mode: host','networks: [telemetry, uplink]\n    ports: ["127.0.0.1:19094:19094"]')
        text=text.replace('--web.listen-address=127.0.0.1:19094','--web.listen-address=0.0.0.0:19094')
        require('45.139.78.65' not in text,'Unexpected external receiver')
        (cfg/name).write_text(text)
        (cfg/name).chmod(0o444)
    cmd = ['docker','compose','-p','invitro-monitor-test','-f',cfg/'compose.yaml']
    container = run('docker','run','-d','--rm','--network',r.project+'_telemetry','--network-alias','receiver',
                    '-v',f'{dest}:/fixture:ro','-v',f'{Path(__file__).with_name("receiver.mjs")}:/server.mjs:ro',
                    NODE,'node','/server.mjs')
    try:
        run(*cmd,'up','-d','--wait',env=r.env)
        time.sleep(4)
        run('logger','--journald',data=b'CONTAINER_TAG=invitrotv.invitro-services-web-1\nMESSAGE={"stage":"probe","reason":"accepted"}\n')
        run(sys.executable,HERE/'monitoring/check.py',timeout=115)
        print('Prometheus host and services plus Alloy passed with separate TLS fixture tokens.')
    except Exception:
        # Keep payloads, label values, URLs and authorizations out of CI output.
        logs=run(*cmd,'logs','--no-color','--tail','50',env=r.env)
        for marker in ('permission denied','connection refused','error','unauthorized','x509','no such host','failed to open','bad request'):
            print(marker,logs.lower().count(marker))
        for component in ('alloy','prometheus','host'):
            last=[line for line in logs.splitlines() if component+'-1' in line and ('error' in line.lower() or 'denied' in line.lower())]
            if last:
                # The disposable agents have generated credentials only. Still suppress all headers, tokens and URLs.
                clean = re.sub(r'https?://\S+|[A-Za-z0-9_=-]{24,}|(?i:Bearer)\s+\S+', '[redacted]', last[-1])
                print(component,clean[:350])
        raise
    finally:
        run(*cmd,'down',env=r.env)
        run('docker','stop',container)
