"""Require actual accepted samples and at least one sanitized log, without printing responses."""
import json
import re
import time
import sys
from urllib.request import urlopen


def get(port, path):
    with urlopen(f'http://127.0.0.1:{port}'+path,timeout=4) as res:
        return res.read().decode()


def positive(port, metric):
    return any(float(x)>0 for x in re.findall('^'+metric+r'(?:\{[^}]*\})? ([0-9.eE+-]+)',get(port,'/metrics'),re.M))


for attempt in range(24):
    try:
        targets = json.loads(get(19092,'/api/v1/targets'))['data']['activeTargets']
        live = {t['labels']['service'] for t in targets if t['labels']['job']=='invitro-services' and t['health']=='up'}
        host = json.loads(get(19094,'/api/v1/targets'))['data']['activeTargets']
        status = {'targets':len(live)==9,'host':len(host)==1 and host[0]['health']=='up',
                  'host_sent':positive(19094,'prometheus_remote_storage_samples_total'),
                  'app_sent':positive(19092,'prometheus_remote_storage_samples_total'),
                  'logs_sent':positive(19093,'loki_write_sent_entries_total')}
        if attempt in (5,15,23):
            print(status,flush=True,file=sys.stderr)
        if all(status.values()):
            print('All nine services scraped, metrics and logs accepted.')
            break
    except (OSError,ValueError,KeyError) as error:
        if attempt in (5,15,23):
            print(type(error).__name__,file=sys.stderr)

    time.sleep(3)
else:
    raise SystemExit('Missing metrics or log acknowledgement')
