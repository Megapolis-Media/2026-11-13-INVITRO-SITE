"""An update must never re-run migration or replace the live database."""
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch, call
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'deploy/release'))
import update as u


class Update(unittest.TestCase):
    def exercise(self, failure):
        with tempfile.TemporaryDirectory(dir=Path('work').resolve()) as tmp:
            root=Path(tmp).resolve()
            current=root/'backups/switch-test'
            current.mkdir(parents=True)
            (current/'target').write_text('test')
            (root/'services-active').write_text(str(current))
            old,new='a'*40,'b'*40
            active=root/'active'
            active.write_text(old+' invitro-web:'+old+'\n')
            ingress=root/'ingress'
            ingress.write_text('add_header X-Invitro-Revision '+old+' always; proxy_pass http://127.0.0.1:18178;')
            with patch.multiple(u,BASE=root,ACTIVE=active,NGINX=ingress,FLAG=root/'flag'), \
                 patch.object(u,'approved'),patch.object(u,'compose'),patch.object(u,'verify'), \
                 patch.object(u,'start') as start,patch.object(u,'backup') as backup, \
                 patch.object(u,'reload_nginx',side_effect=ingress.write_text),patch.object(u,'smoke') as smoke:
                if failure=='backup': backup.side_effect=RuntimeError('backup')
                if failure=='https': smoke.side_effect=[RuntimeError('https'),None]
                if failure:
                    with self.assertRaisesRegex(RuntimeError,failure):u.update(new)
                else:u.update(new)
                self.assertEqual(start.call_args_list, [] if failure=='backup' else
                    [call(current,new)]+([call(current,old)] if failure else []))
                self.assertIn(old if failure else new,active.read_text())
                self.assertIn(old if failure else new,ingress.read_text())
                self.assertEqual((root/'services-active').read_text(),str(current))

    def test_release(self):
        for failure in [None,'backup','https']:
            with self.subTest(failure=failure):self.exercise(failure)


if __name__=='__main__':unittest.main()
