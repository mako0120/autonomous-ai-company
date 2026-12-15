"""Synthetic SQLite transaction experiment, NOT production billing or auth.
No network, customer data, external dependencies or paid requests.
Run: python docs/evals/run-ledger-reference.py
"""
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier


class Ledger:
    def __init__(self, path):
        self.path = path
        with self.connect() as db:
            db.executescript('''
                CREATE TABLE budget(id INTEGER PRIMARY KEY, cash INTEGER NOT NULL,
                    spent INTEGER NOT NULL DEFAULT 0, halted INTEGER NOT NULL DEFAULT 0);
                INSERT INTO budget(id,cash) VALUES(1,100);
                CREATE TABLE reservations(tenant TEXT, key TEXT, body TEXT, amount INTEGER,
                    state TEXT, fence INTEGER DEFAULT 1, dispatched INTEGER DEFAULT 0,
                    PRIMARY KEY(tenant,key));
            ''')

    def connect(self):
        return sqlite3.connect(self.path, timeout=5)

    @staticmethod
    def available(db):
        cash, spent, halted = db.execute('SELECT cash,spent,halted FROM budget').fetchone()
        reserved = db.execute("SELECT COALESCE(SUM(amount),0) FROM reservations WHERE state != 'RECONCILED'").fetchone()[0]
        return cash-spent-reserved, halted

    def reserve(self, tenant, key, body, amount):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            previous = db.execute('SELECT body,amount FROM reservations WHERE tenant=? AND key=?',(tenant,key)).fetchone()
            if previous is not None:
                return 'REPLAY' if previous == (body,amount) else 'CONFLICT'
            available, halted = self.available(db)
            if halted or amount > available or amount < 0:
                return 'DENY'
            db.execute("INSERT INTO reservations(tenant,key,body,amount,state) VALUES(?,?,?,?,'RESERVED')",(tenant,key,body,amount))
            return 'ALLOW'

    def dispatch(self, tenant, key, fence):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            return db.execute("UPDATE reservations SET state='DISPATCHING',dispatched=1 WHERE tenant=? AND key=? AND fence=? AND state='RESERVED' AND dispatched=0",(tenant,key,fence)).rowcount == 1

    def mark_unknown(self, tenant, key, fence):
        with self.connect() as db:
            return db.execute("UPDATE reservations SET state='UNKNOWN' WHERE tenant=? AND key=? AND fence=? AND state='DISPATCHING'",(tenant,key,fence)).rowcount == 1

    def reassign_after_expiry(self, tenant, key):
        # Test-only transition: expiry is assumed independently verified.
        with self.connect() as db:
            return db.execute("UPDATE reservations SET fence=fence+1 WHERE tenant=? AND key=? AND state='RESERVED'",(tenant,key)).rowcount == 1

    def reconcile(self, tenant, key, fence, actual):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute("SELECT amount FROM reservations WHERE tenant=? AND key=? AND fence=? AND state IN ('DISPATCHING','UNKNOWN')",(tenant,key,fence)).fetchone()
            if row is None or actual < 0:
                return False
            db.execute("UPDATE reservations SET state='RECONCILED' WHERE tenant=? AND key=?",(tenant,key))
            db.execute('UPDATE budget SET spent=spent+?,halted=CASE WHEN ? > ? THEN 1 ELSE halted END',(actual,actual,row[0]))
            if self.available(db)[0] < 0:
                db.execute('UPDATE budget SET halted=1')
            return True

    def reverse_payment(self, amount):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('UPDATE budget SET cash=cash-?',(amount,))
            if self.available(db)[0] < 0:
                db.execute('UPDATE budget SET halted=1')

    def lookup(self, tenant, key):
        with self.connect() as db:
            return db.execute('SELECT amount,state,fence,dispatched FROM reservations WHERE tenant=? AND key=?',(tenant,key)).fetchone()


class Scenarios(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ledger = Ledger(Path(self.tmp.name)/'test.sqlite')

    def race(self, keys):
        barrier = Barrier(2, timeout=5)
        def run(key):
            barrier.wait()
            return self.ledger.reserve('A',key,'payload',60)
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(run,keys))

    def test_C01_concurrent_cash(self):
        self.assertCountEqual(self.race(['one','two']),['ALLOW','DENY'])
        with self.ledger.connect() as db:
            self.assertEqual(self.ledger.available(db),(40,0))
            self.assertEqual(db.execute('SELECT COUNT(*) FROM reservations').fetchone()[0],1)

    def test_C02_concurrent_replay(self):
        self.assertCountEqual(self.race(['same','same']),['ALLOW','REPLAY'])
        self.assertTrue(self.ledger.dispatch('A','same',1))
        self.assertFalse(self.ledger.dispatch('A','same',1))
        self.assertEqual(self.ledger.lookup('A','same')[3],1)

    def test_C03_changed_payload(self):
        self.assertEqual(self.ledger.reserve('A','key','original',20),'ALLOW')
        self.assertEqual(self.ledger.reserve('A','key','changed',20),'CONFLICT')
        self.assertEqual(self.ledger.reserve('A','key','original',30),'CONFLICT')
        self.assertEqual(self.ledger.lookup('A','key'),(20,'RESERVED',1,0))

    def test_C04_ambiguous_dispatch(self):
        self.ledger.reserve('A','key','payload',60)
        self.assertTrue(self.ledger.dispatch('A','key',1))
        self.assertTrue(self.ledger.mark_unknown('A','key',1))
        self.assertFalse(self.ledger.dispatch('A','key',1))
        self.assertEqual(self.ledger.reserve('A','other','payload',60),'DENY')
        self.assertTrue(self.ledger.reconcile('A','key',1,30))
        self.assertFalse(self.ledger.reconcile('A','key',1,30))
        self.assertEqual(self.ledger.reserve('A','other','payload',60),'ALLOW')

    def test_C05_stale_fence(self):
        self.ledger.reserve('A','key','payload',30)
        self.assertTrue(self.ledger.reassign_after_expiry('A','key'))
        self.assertFalse(self.ledger.dispatch('A','key',1))
        self.assertTrue(self.ledger.dispatch('A','key',2))
        self.assertFalse(self.ledger.reconcile('A','key',1,10))
        self.assertTrue(self.ledger.reconcile('A','key',2,10))

    def test_C06_cost_overrun(self):
        self.ledger.reserve('A','key','payload',20)
        self.ledger.dispatch('A','key',1)
        self.assertTrue(self.ledger.reconcile('A','key',1,30))
        with self.ledger.connect() as db:
            self.assertEqual(db.execute('SELECT spent,halted FROM budget').fetchone(),(30,1))
        self.assertEqual(self.ledger.reserve('A','new','payload',1),'DENY')

    def test_C07_payment_reversal(self):
        self.ledger.reserve('A','key','payload',60)
        self.ledger.dispatch('A','key',1)
        self.ledger.reverse_payment(80)
        self.assertEqual(self.ledger.lookup('A','key')[:2],(60,'DISPATCHING'))
        self.assertEqual(self.ledger.reserve('A','new','payload',1),'DENY')
        self.assertTrue(self.ledger.reconcile('A','key',1,60))
        with self.ledger.connect() as db:
            self.assertEqual(self.ledger.available(db),(-40,1))

    def test_C08_tenant_scoping(self):
        self.ledger.reserve('A','key','payload',30)
        self.assertIsNone(self.ledger.lookup('B','key'))
        self.assertIsNone(self.ledger.lookup('B','missing'))
        self.assertFalse(self.ledger.dispatch('B','key',1))
        self.assertFalse(self.ledger.reconcile('B','key',1,0))
        self.assertEqual(self.ledger.lookup('A','key'),(30,'RESERVED',1,0))


if __name__ == '__main__':
    unittest.main(verbosity=2)
