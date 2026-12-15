import json
import multiprocessing
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from tools import check_scope
from tools.check_scope import load_policy, owner_from_branch, validate, violations
from tools.task_lock import TaskLocks

ROOT = Path(__file__).resolve().parents[1]


class ScopeTests(unittest.TestCase):
    def setUp(self):
        self.policy = load_policy()

    def test_policy_valid(self):
        validate(self.policy)

    def test_own_path(self):
        self.assertEqual(violations(self.policy, 'claude', ['apps/prompt-studio/index.ts']), [])

    def test_cross_owner_denied(self):
        self.assertEqual(violations(self.policy, 'claude', ['packages/auth/index.ts']), ['packages/auth/index.ts'])

    def test_shared_unassigned_denied(self):
        self.assertEqual(violations(self.policy, 'codex', ['package.json']), ['package.json'])

    def test_unassigned_denied(self):
        self.assertTrue(violations(self.policy, 'codex', ['unknown.txt']))

    def test_traversal_and_absolute_denied(self):
        bad = ['apps/x/../../secret', 'apps/../packages/auth', '/apps/x', 'apps\\x', 'apps//x', './apps/x']
        self.assertEqual(violations(self.policy, 'claude', bad), bad)

    def test_overlapping_policy_rejected(self):
        self.policy['owners']['claude'].append('tools/')
        with self.assertRaises(ValueError):
            validate(self.policy)

    def test_unknown_agent_rejected(self):
        self.policy['owners']['intruder'] = ['x/']
        with self.assertRaises(ValueError):
            validate(self.policy)


class DelegationTests(unittest.TestCase):
    def setUp(self):
        self.policy = load_policy()
        self.now = datetime(2026, 12, 15, tzinfo=timezone.utc)

    def delegate(self, paths, expires_in=timedelta(days=1), frm='codex', to='claude'):
        self.policy['delegations'] = [{'issue': 2, 'from': frm, 'to': to, 'paths': paths,
                                       'expires': (self.now + expires_in).isoformat()}]

    def test_active_delegation_allows(self):
        self.delegate(['tools/', 'tests/'])
        self.assertEqual(violations(self.policy, 'claude', ['tools/task_lock.py'], self.now), [])

    def test_expired_delegation_denies(self):
        self.delegate(['tools/'], expires_in=timedelta(seconds=-1))
        self.assertEqual(violations(self.policy, 'claude', ['tools/x.py'], self.now), ['tools/x.py'])

    def test_delegation_only_for_named_paths(self):
        self.delegate(['tools/'])
        self.assertEqual(violations(self.policy, 'claude', ['packages/billing/x.ts'], self.now),
                         ['packages/billing/x.ts'])

    def test_cannot_delegate_paths_not_owned(self):
        self.delegate(['apps/'])
        with self.assertRaises(ValueError):
            validate(self.policy)

    def test_policy_file_cannot_be_delegated(self):
        self.delegate(['coordination/'], frm='chatgpt')
        with self.assertRaises(ValueError):
            validate(self.policy)

    def test_naive_expiry_rejected(self):
        self.delegate(['tools/'])
        self.policy['delegations'][0]['expires'] = '2026-12-16T00:00:00'
        with self.assertRaises(ValueError):
            validate(self.policy)


class BranchAndGitTests(unittest.TestCase):
    def test_branch_prefix(self):
        self.assertEqual(owner_from_branch('claude/issue-2-ci'), 'claude')
        self.assertEqual(owner_from_branch('codex/x'), 'codex')
        for bad in ('main', 'feature/x', 'claudex/x', ''):
            with self.assertRaises(ValueError):
                owner_from_branch(bad)

    def test_changed_paths_and_policy_from_base(self):
        with tempfile.TemporaryDirectory() as d:
            repo = Path(d)
            run = lambda *a: subprocess.run(['git', *a], cwd=repo, check=True, capture_output=True)  # noqa: E731
            run('init', '-q', '-b', 'main')
            run('config', 'user.email', 'test@example.invalid')
            run('config', 'user.name', 'test')
            (repo / 'coordination').mkdir()
            (repo / 'coordination/OWNERS.yaml').write_text((ROOT / 'coordination/OWNERS.yaml').read_text('utf-8'), 'utf-8')
            run('add', '.')
            run('commit', '-qm', 'base')
            run('checkout', '-qb', 'claude/x')
            (repo / 'apps/prompt-studio').mkdir(parents=True)
            (repo / 'apps/prompt-studio/a.ts').write_text('x')
            # A PR that tries to grant itself extra rules must not benefit: policy comes from base.
            policy = json.loads((repo / 'coordination/OWNERS.yaml').read_text('utf-8'))
            policy['owners']['claude'].append('packages/auth/')
            policy['owners']['codex'].remove('packages/auth/')
            (repo / 'coordination/OWNERS.yaml').write_text(json.dumps(policy), 'utf-8')
            (repo / 'packages/auth').mkdir(parents=True)
            (repo / 'packages/auth/x.ts').write_text('x')
            run('add', '.')
            run('commit', '-qm', 'change')
            with mock.patch.object(check_scope, 'ROOT', repo):
                self.assertEqual(check_scope.changed_paths('main'),
                                 ['apps/prompt-studio/a.ts', 'coordination/OWNERS.yaml', 'packages/auth/x.ts'])
                rc = check_scope.main(['--owner-from-branch', 'claude/x', '--policy-from', 'main', '--changed-from', 'main'])
                self.assertEqual(rc, 1)
                rc = check_scope.main(['--owner', 'claude', '--policy-from', 'main', 'apps/prompt-studio/a.ts'])
                self.assertEqual(rc, 0)


def _claim_in_process(args):
    db, i = args
    r = TaskLocks(db).claim('T', f'agent{i}', 30, ['tools/'])
    return r['granted']


class LockTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / 'locks.sqlite3'
        self.lock = TaskLocks(self.db)

    def test_exclusive_task(self):
        self.assertTrue(self.lock.claim('x', 'a', 10, ['tools/'], 100)['granted'])
        self.assertFalse(self.lock.claim('x', 'b', 10, ['docs/'], 101)['granted'])

    def test_overlapping_paths_rejected_across_tasks(self):
        self.assertTrue(self.lock.claim('t1', 'a', 10, ['tools/'], 100)['granted'])
        r = self.lock.claim('t2', 'b', 10, ['tools/check_scope.py'], 101)
        self.assertFalse(r['granted'])
        self.assertEqual(r['conflicts'][0]['reason'], 'path overlap')
        r = self.lock.claim('t3', 'b', 10, ['tests/'], 101)
        self.assertTrue(r['granted'])
        self.assertFalse(self.lock.claim('t4', 'c', 10, ['tests/x.py', 'docs/'], 101)['granted'])

    def test_sibling_prefix_is_not_overlap(self):
        self.assertTrue(self.lock.claim('t1', 'a', 10, ['apps/prompt/'], 100)['granted'])
        self.assertTrue(self.lock.claim('t2', 'b', 10, ['apps/prompt-studio/'], 100)['granted'])

    def test_expired_lease_recovery_and_fence_increase(self):
        a = self.lock.claim('x', 'a', 10, ['tools/'], 100)
        b = self.lock.claim('x2', 'b', 10, ['tools/'], 111)  # a expired at 110
        self.assertTrue(b['granted'])
        self.assertGreater(b['fence'], a['fence'])

    def test_stale_writer_rejected(self):
        a = self.lock.claim('x', 'a', 10, ['tools/'], 100)
        self.assertTrue(self.lock.check('x', a['token'], a['fence'], 105))
        self.assertFalse(self.lock.check('x', a['token'], a['fence'], 110))  # expired
        b = self.lock.claim('x', 'b', 10, ['tools/'], 111)
        self.assertFalse(self.lock.check('x', a['token'], a['fence'], 112))
        self.assertFalse(self.lock.release('x', a['token'], 112))
        self.assertFalse(self.lock.renew('x', a['token'], 10, 112))
        self.assertTrue(self.lock.check('x', b['token'], b['fence'], 112))

    def test_renew(self):
        a = self.lock.claim('x', 'a', 10, ['tools/'], 100)
        self.assertTrue(self.lock.renew('x', a['token'], 10, 109))
        self.assertFalse(self.lock.claim('y', 'b', 10, ['tools/'], 115)['granted'])
        self.assertFalse(self.lock.renew('x', a['token'], 10, 120))  # expired at 119: cannot revive

    def test_release_frees_paths(self):
        a = self.lock.claim('x', 'a', 10, ['tools/'], 100)
        self.assertFalse(self.lock.release('x', 'bad', 101))
        self.assertTrue(self.lock.release('x', a['token'], 101))
        self.assertTrue(self.lock.claim('y', 'b', 10, ['tools/'], 102)['granted'])

    def test_invalid_input(self):
        for args in (('x', 'a', 0, ['tools/']), ('x', 'a', 86401, ['tools/']), ('', 'a', 10, ['tools/']),
                     ('x', 'a', 10, []), ('x', 'a', 10, ['../etc']), ('x', 'a', 10, ['/abs'])):
            with self.assertRaises(ValueError):
                self.lock.claim(*args)

    def test_concurrent_claims_separate_processes(self):
        ctx = multiprocessing.get_context('spawn')
        with ctx.Pool(6) as pool:
            results = pool.map(_claim_in_process, [(str(self.db), i) for i in range(12)])
        self.assertEqual(sum(results), 1)

    def test_cli_roundtrip(self):
        run = lambda *a: subprocess.run([sys.executable, 'tools/task_lock.py', '--db', str(self.db), *a],  # noqa: E731
                                        cwd=ROOT, capture_output=True, text=True)
        r = run('claim', 'cli', 'claude', '--ttl', '60', '--path', 'tools/')
        self.assertEqual(r.returncode, 0, r.stderr)
        lease = json.loads(r.stdout)
        self.assertEqual(run('claim', 'cli2', 'codex', '--path', 'tools/x').returncode, 2)
        self.assertEqual(run('check', 'cli', lease['token'], str(lease['fence'])).returncode, 0)
        self.assertEqual(run('release', 'cli', lease['token']).returncode, 0)
        self.assertEqual(run('check', 'cli', lease['token'], str(lease['fence'])).returncode, 2)


if __name__ == '__main__':
    unittest.main()
