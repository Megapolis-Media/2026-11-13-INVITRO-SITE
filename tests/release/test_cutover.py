"""Check the migration interlock and automatic rollback without privileged access."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'deploy/release'))
import cutover as c

nginx = """server {
    location / {
        if (-f /srv/invitrotv-pg-switch/maintenance) { return 503; }
        proxy_set_header X-Real-IP $remote_addr;
        proxy_pass https://127.0.0.1:18177;
    }
}
"""


class Cutover(unittest.TestCase):
    def test_ingress(self):
        new = c.nginx_config(nginx,'a'*40)
        self.assertIn('location = /metrics',new)
        self.assertIn('http://127.0.0.1:18178',new)
        self.assertNotIn('18177',new)
        self.assertIn('X-Real-IP $remote_addr',new)
        self.assertNotIn(':POST:',new)
        with self.assertRaises(RuntimeError):
            c.nginx_config(new,'b'*40)

    def simulate(self, failure):
        with tempfile.TemporaryDirectory(dir=Path('work').resolve()) as tmp:
            root = Path(tmp)
            flag = root/'maintenance'
            active = root/'active'
            old = '1f54655025365285fe7f39367930dc4efe98ec60 old-image\n'
            active.write_text(old)
            ingress = root/'ingress'
            fixture = nginx.replace('/srv/invitrotv-pg-switch/maintenance',flag.as_posix())
            ingress.write_text(fixture)
            release = MagicMock(root=root)
            release.query.return_value = '0'
            calls = []
            def run(*cmd,**_):
                calls.append(cmd)
                if cmd[1]=='inspect':
                    return 'old-image'
                if 'check' in cmd and failure=='credentials':
                    raise RuntimeError('credentials')
            def route(text):
                self.assertTrue(flag.exists())
                ingress.write_text(text)
            def smoke(sha):
                self.assertTrue(flag.exists())
                if failure=='probe':
                    raise RuntimeError('probe')
            with patch.multiple(c,BASE=root,FLAG=flag,ACTIVE=active,NGINX=ingress,R2=root,run=run,
                                smoke=smoke,reload_nginx=route,Release=lambda *_:release,approved=lambda _:None,
                                healthy=lambda _:None), patch('time.sleep'), patch('signal.signal'), patch('signal.SIGHUP',1,create=True):
                if failure:
                    with self.assertRaisesRegex(RuntimeError,failure):
                        c.cutover('a'*40)
                    self.assertEqual(active.read_text(),old)
                    self.assertEqual(ingress.read_text(),fixture)
                    self.assertFalse((root/'services-active').exists())
                else:
                    c.cutover('a'*40)
                    self.assertTrue((root/'services-active').exists())
                    self.assertIn('18178',ingress.read_text())
                self.assertFalse(flag.exists())
                self.assertEqual(('docker','start',c.APP) in calls,failure=='probe')
                self.assertEqual(any(cmd[:2]==('docker','stop') for cmd in calls),failure!='credentials')

    def test_rollback(self):
        for failure in ('credentials','probe',None):
            with self.subTest(failure=failure):
                self.simulate(failure)


if __name__=='__main__':
    unittest.main()
