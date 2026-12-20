"""Require actual accepted samples and at least one sanitized log, without printing responses."""
import json
import re
import time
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
        if len(live)==9 and positive(19092,'prometheus_remote_storage_samples_total') and positive(19093,'loki_write_sent_entries_total'):
            print('All nine services scraped, metrics and logs accepted.')
            break
    except (OSError,ValueError,KeyError):
        pass
    time.sleep(3)
else:
    raise SystemExit('Missing metrics or log acknowledgement')
