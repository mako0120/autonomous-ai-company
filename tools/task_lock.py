"""Single-host SQLite task and path leases with expiry, renewal and fencing.

Scope and limits (do not overstate):
- Exclusive only among processes on ONE machine using the SAME database file.
  It is not a distributed lock. Agents on different machines must serialize
  conflicting work through GitHub Issues until a shared backend exists.
- Not a security boundary: anyone with file access can edit the database.
- Expiry uses this host's clock. Fencing tokens only help if the writer
  calls `check` (or `TaskLocks.check`) right before each protected write.

Default database: <git common dir>/agent-locks.sqlite3, shared by all worktrees
of one clone and never tracked by git.
"""
import argparse
import json
import sqlite3
import subprocess
import sys
import time
import uuid
from pathlib import Path

if __package__ in (None, ''):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.check_scope import rules_overlap, valid_rule  # noqa: E402

MAX_TTL = 86400
SCHEMA = (
    'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS leases (task TEXT PRIMARY KEY, owner TEXT NOT NULL, token TEXT NOT NULL,'
    ' expires REAL NOT NULL, fence INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS lease_paths (task TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY (task, path))',
)


class TaskLocks:
    def __init__(self, db):
        self.db = str(db)
        with self._tx() as c:
            for stmt in SCHEMA:
                c.execute(stmt)
            c.execute("INSERT OR IGNORE INTO meta VALUES ('fence', 0)")

    def _tx(self):
        return _Tx(self.db)

    @staticmethod
    def _now(now):
        return time.time() if now is None else now

    def claim(self, task, owner, ttl, paths, now=None):
        """Atomically claim `task` for `owner` covering `paths`.

        Returns {'granted': True, ...lease} or {'granted': False, 'conflicts': [...]}.
        A claim is refused while another unexpired lease holds the same task or an
        overlapping path. Every grant gets a new, globally increasing fence.
        """
        paths = sorted(set(paths))
        if not task or not owner or not (0 < ttl <= MAX_TTL):
            raise ValueError('invalid task, owner or TTL')
        if not paths or not all(valid_rule(p) for p in paths):
            raise ValueError('at least one valid repository-relative path is required')
        with self._tx() as c:
            now = self._now(now)
            conflicts = []
            row = c.execute('SELECT owner, expires FROM leases WHERE task=?', (task,)).fetchone()
            if row and row[1] > now:
                conflicts.append({'task': task, 'owner': row[0], 'reason': 'task already leased', 'expires': row[1]})
            active = c.execute(
                'SELECT l.task, l.owner, l.expires, p.path FROM leases l JOIN lease_paths p ON p.task=l.task'
                ' WHERE l.expires>? AND l.task<>?', (now, task)).fetchall()
            for other_task, other_owner, expires, other_path in active:
                for p in paths:
                    if rules_overlap(p, other_path):
                        conflicts.append({'task': other_task, 'owner': other_owner, 'path': other_path,
                                          'requested': p, 'reason': 'path overlap', 'expires': expires})
            if conflicts:
                return {'granted': False, 'conflicts': conflicts}
            fence = c.execute("UPDATE meta SET v=v+1 WHERE k='fence' RETURNING v").fetchone()[0]
            token = uuid.uuid4().hex
            c.execute('INSERT INTO leases VALUES (?,?,?,?,?) ON CONFLICT(task) DO UPDATE SET owner=excluded.owner,'
                      ' token=excluded.token, expires=excluded.expires, fence=excluded.fence',
                      (task, owner, token, now + ttl, fence))
            c.execute('DELETE FROM lease_paths WHERE task=?', (task,))
            c.executemany('INSERT INTO lease_paths VALUES (?,?)', [(task, p) for p in paths])
            return {'granted': True, 'task': task, 'owner': owner, 'token': token,
                    'expires': now + ttl, 'fence': fence, 'paths': paths}

    def renew(self, task, token, ttl, now=None):
        """Extend an unexpired lease held with `token`. An expired lease cannot be revived."""
        if not (0 < ttl <= MAX_TTL):
            raise ValueError('invalid TTL')
        with self._tx() as c:
            now = self._now(now)
            n = c.execute('UPDATE leases SET expires=? WHERE task=? AND token=? AND expires>?',
                          (now + ttl, task, token, now)).rowcount
            return n == 1

    def release(self, task, token, now=None):
        with self._tx() as c:
            now = self._now(now)
            return c.execute('UPDATE leases SET expires=? WHERE task=? AND token=? AND expires>?',
                             (now, task, token, now)).rowcount == 1

    def check(self, task, token, fence, now=None):
        """True only if (token, fence) is the current, unexpired lease. Call before each write."""
        with self._tx() as c:
            now = self._now(now)
            row = c.execute('SELECT token, fence, expires FROM leases WHERE task=?', (task,)).fetchone()
            return bool(row) and row[0] == token and row[1] == fence and row[2] > now

    def status(self, now=None):
        with self._tx() as c:
            now = self._now(now)
            rows = c.execute('SELECT task, owner, expires, fence FROM leases WHERE expires>? ORDER BY task',
                             (now,)).fetchall()
            out = []
            for task, owner, expires, fence in rows:
                paths = [r[0] for r in c.execute('SELECT path FROM lease_paths WHERE task=? ORDER BY path', (task,))]
                out.append({'task': task, 'owner': owner, 'expires': expires, 'fence': fence, 'paths': paths})
            return out


class _Tx:
    """BEGIN IMMEDIATE ... COMMIT/ROLLBACK, and always close the connection."""

    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.c = sqlite3.connect(self.db, timeout=10, isolation_level=None)
        self.c.execute('PRAGMA busy_timeout=10000')
        self.c.execute('BEGIN IMMEDIATE')
        return self.c

    def __exit__(self, exc_type, *_):
        try:
            self.c.execute('ROLLBACK' if exc_type else 'COMMIT')
        finally:
            self.c.close()
        return False


def default_db():
    out = subprocess.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'],
                         check=True, capture_output=True, text=True).stdout.strip()
    return Path(out) / 'agent-locks.sqlite3'


def main(argv=None):
    p = argparse.ArgumentParser(description='Single-host task/path leases (not distributed).')
    p.add_argument('--db', help='SQLite file (default: <git common dir>/agent-locks.sqlite3)')
    sub = p.add_subparsers(dest='action', required=True)
    c = sub.add_parser('claim')
    c.add_argument('task')
    c.add_argument('owner')
    c.add_argument('--ttl', type=int, default=900)
    c.add_argument('--path', action='append', required=True, dest='paths')
    for name in ('renew', 'release', 'check'):
        s = sub.add_parser(name)
        s.add_argument('task')
        s.add_argument('token')
        if name == 'renew':
            s.add_argument('--ttl', type=int, default=900)
        if name == 'check':
            s.add_argument('fence', type=int)
    sub.add_parser('status')
    a = p.parse_args(argv)
    locks = TaskLocks(a.db or default_db())
    if a.action == 'claim':
        result = locks.claim(a.task, a.owner, a.ttl, a.paths)
        ok = result['granted']
    elif a.action == 'renew':
        ok = locks.renew(a.task, a.token, a.ttl)
        result = {'renewed': ok}
    elif a.action == 'release':
        ok = locks.release(a.task, a.token)
        result = {'released': ok}
    elif a.action == 'check':
        ok = locks.check(a.task, a.token, a.fence)
        result = {'current': ok}
    else:
        result, ok = locks.status(), True
    print(json.dumps(result, ensure_ascii=False))
    return 0 if ok else 2


if __name__ == '__main__':
    sys.exit(main())
