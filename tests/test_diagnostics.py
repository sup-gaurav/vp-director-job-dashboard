import json
import os
import tempfile
import unittest
from pathlib import Path

import diagnose_shortlist


class DiagnosticsTests(unittest.TestCase):
    def test_new_repository_without_a_saved_scan_gets_an_empty_report(self):
        home = os.getcwd()
        with tempfile.TemporaryDirectory() as folder:
            os.chdir(folder)
            try:
                Path('site').mkdir()
                Path('site/jobs.json').write_text(json.dumps({'last_scan': '2026-12-23T00:00:00+00:00', 'jobs': []}), encoding='utf-8')
                diagnose_shortlist.main()
                summary = json.loads(Path('diagnostic-output/summary.json').read_text(encoding='utf-8'))
                self.assertEqual(summary['unique_checkpoint_candidates'], 0)
                self.assertTrue(Path('diagnostic-output/candidate-exclusions.csv').exists())
            finally:
                os.chdir(home)


if __name__ == '__main__':
    unittest.main()
