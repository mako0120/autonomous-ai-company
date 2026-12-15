"""Loopback-only, synthetic HTTP contract experiment. No production auth, persistence or AI.
Run self-tests: python studio-http-reference.py. Optional demo: --serve.
"""
import http.client
import json
import re
import sys
import threading
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIMIT = 32768
TOKENS = {"Bearer demo-a": "A", "Bearer demo-b": "B"}
SPECS = {"prompt": ("compose_prompt", {"goal": 500, "context": 4000, "constraints": 4000, "output": 1000, "verification": 2000}, {"goal", "output"}), "career": ("draft_self_pr", {"facts": 4000, "role": 300, "strength": 300}, {"facts"})}


def now():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def valid(body):
    if not isinstance(body, dict) or set(body) != {"service", "operation", "requestedMode", "input"}:
        return False
    service = body["service"]
    if not isinstance(service, str) or service not in SPECS or body["requestedMode"] not in ("free", "paid"):
        return False
    operation, limits, required = SPECS[service]
    fields = body["input"]
    return (body["operation"] == operation and isinstance(fields, dict) and required <= fields.keys() <= limits.keys()
            and all(isinstance(v, str) and len(v) <= limits[k] and (k not in required or v.strip()) and not any(0xD800 <= ord(c) <= 0xDFFF for c in v) for k, v in fields.items()))


def template(body):
    i = body["input"]
    if body["service"] == "prompt":
        return "目的: " + i["goal"] + "\n背景: " + i.get("context", "未指定") + "\n制約: " + i.get("constraints", "未指定") + "\n成果物: " + i["output"] + "\n検証: " + i.get("verification", "根拠と制約を照合") + "\n外部実行権限なし"
    return "本人申告の経験: " + i["facts"] + "\n希望職種: " + i.get("role", "未確認") + "\n強み: " + i.get("strength", "未確認") + "\n［担当した行動］［実際の成果］を本人が追記。内定保証なし。"


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port=0):
        self.lock = threading.Lock()
        self.quota = {"A": 2, "B": 2}
        self.jobs = {}
        self.keys = {}
        super().__init__(("127.0.0.1", port), Handler)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, payload):
        data = json.dumps(payload, ensure_ascii=True).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True

    def error(self, status, code):
        self.reply(status, {"code": code, "requestId": uuid.uuid4().hex})

    def tenant(self):
        values = self.headers.get_all("Authorization") or []
        t = TOKENS.get(values[0]) if len(values) == 1 else None
        if t is None:
            self.error(401, "UNAUTHENTICATED")
        return t

    def do_GET(self):
        t = self.tenant()
        if not t:
            return
        with self.server.lock:
            if self.path == "/v1/entitlements":
                n = self.server.quota[t]
                self.reply(200, {"services": ["prompt", "career"], "remainingUnits": n, "paidEnabled": False, "freeCapacityStatus": "AVAILABLE" if n else "EXHAUSTED", "asOf": now()})
                return
            job = self.server.jobs.get((t, self.path.removeprefix("/v1/jobs/"))) if self.path.startswith("/v1/jobs/") else None
            if job is None:
                self.error(404, "NOT_FOUND")
            else:
                self.reply(200, job)

    def do_POST(self):
        t = self.tenant()
        if not t:
            return
        if self.path != "/v1/jobs":
            return self.error(404, "NOT_FOUND")
        keys = self.headers.get_all("Idempotency-Key") or []
        lengths = self.headers.get_all("Content-Length") or []
        if len(keys) != 1 or not re.fullmatch(r"[A-Za-z0-9._~-]{16,128}", keys[0]) or len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,9}", lengths[0]) or self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != "application/json":
            return self.error(400, "INVALID_REQUEST")
        size = int(lengths[0])
        if size > LIMIT:
            return self.error(413, "PAYLOAD_TOO_LARGE")
        try:
            self.connection.settimeout(3)
            raw = self.rfile.read(size)
            if len(raw) != size:
                raise ValueError("truncated body")
            body = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_pairs)
            if not valid(body):
                raise ValueError("shape")
        except (ValueError, OSError, RecursionError):
            return self.error(400, "INVALID_REQUEST")
        canonical = json.dumps(body, sort_keys=True, separators=(",", ":"))
        k = (t, keys[0])
        with self.server.lock:
            if k in self.server.keys:
                previous, jid = self.server.keys[k]
                if previous != canonical:
                    return self.error(409, "IDEMPOTENCY_CONFLICT")
                return self.reply(200, self.server.jobs[(t, jid)])
            if body["requestedMode"] == "paid":
                return self.error(403, "PAID_DISABLED")
            if self.server.quota[t] == 0:
                return self.error(429, "QUOTA_EXHAUSTED")
            jid = uuid.uuid4().hex
            queued = {"id": jid, "service": body["service"], "operation": body["operation"], "requestedMode": "free", "createdAt": now(), "status": "QUEUED"}
            output = {"text": template(body), "executionKind": "DETERMINISTIC_TEMPLATE", "evaluationStatus": "NOT_EVALUATED"}
            self.server.jobs[(t, jid)] = dict(queued, status="SUCCEEDED", output=output)
            self.server.keys[k] = (canonical, jid)
            self.server.quota[t] -= 1
        self.reply(202, queued)


class HTTPChecks(unittest.TestCase):
    def setUp(self):
        self.s = Server()
        self.worker = threading.Thread(target=self.s.serve_forever, daemon=True)
        self.worker.start()
        self.addCleanup(self.s.server_close)
        self.addCleanup(self.worker.join, 3)
        self.addCleanup(self.s.shutdown)
        self.body = {"service": "prompt", "operation": "compose_prompt", "requestedMode": "free", "input": {"goal": "要約", "output": "箇条書き", "constraints": "日本語"}}

    def call(self, path="/v1/jobs", body=None, token="demo-a", key="synthetic-key-0001", raw=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.s.server_port, timeout=5)
        headers = {"Content-Type": "application/json", "Idempotency-Key": key}
        if token:
            headers["Authorization"] = "Bearer " + token
        method = "POST" if body is not None or raw is not None else "GET"
        data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
        try:
            conn.request(method, path, data, headers)
            response = conn.getresponse()
            return response.status, json.loads(response.read())
        finally:
            conn.close()

    def test_01_flow(self):
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 2)
        status, job = self.call(body=self.body)
        self.assertEqual((status, job["status"]), (202, "QUEUED"))
        status, done = self.call("/v1/jobs/" + job["id"])
        self.assertEqual((status, done["status"], done["output"]["executionKind"]), (200, "SUCCEEDED", "DETERMINISTIC_TEMPLATE"))
        self.assertIn("日本語", done["output"]["text"])
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 1)

    def test_02_career(self):
        b = dict(service="career", operation="draft_self_pr", requestedMode="free", input={"facts": "資料作成"})
        _, job = self.call(body=b)
        _, done = self.call("/v1/jobs/" + job["id"])
        self.assertIn("資料作成", done["output"]["text"])
        self.assertIn("［実際の成果］", done["output"]["text"])

    def test_03_auth(self):
        for t in (None, "wrong"):
            self.assertEqual(self.call("/v1/entitlements", token=t)[0], 401)
            self.assertEqual(self.call(body=self.body, token=t)[0], 401)

    def test_04_tenant(self):
        _, job = self.call(body=self.body)
        a = self.call("/v1/jobs/" + job["id"], token="demo-b")
        b = self.call("/v1/jobs/missing", token="demo-b")
        self.assertEqual((a[0], a[1]["code"]), (b[0], b[1]["code"]))
        self.assertEqual(a[0], 404)
        self.assertEqual(self.call(body=self.body, token="demo-b")[0], 202)

    def test_05_paid_denied(self):
        self.assertEqual(self.call(body=dict(self.body, requestedMode="paid"))[1]["code"], "PAID_DISABLED")
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 2)

    def test_06_replay(self):
        _, job = self.call(body=self.body)
        status, replay = self.call(body=self.body)
        self.assertEqual((status, replay["id"]), (200, job["id"]))
        self.assertEqual(self.call(body=dict(self.body, input={"goal": "new", "output": "text"}))[0], 409)
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 1)

    def test_07_reject_shapes(self):
        for b in [dict(self.body, tenantId="B"), dict(self.body, provider="x"), dict(self.body, operation="draft_self_pr"), dict(self.body, input={"goal": " ", "output": "x"}), dict(self.body, input={"goal": "a"*501, "output": "x"}), dict(self.body, input={"goal": "\ud800", "output": "x"})]:
            self.assertEqual(self.call(body=b)[0], 400)
        self.assertEqual(self.call(body=self.body, key="short")[0], 400)
        self.assertEqual(self.call(raw=b'{"x":1,"x":2}')[0], 400)
        self.assertEqual(self.call(raw=b'\xff')[0], 400)
        self.assertEqual(self.call(raw=b'x'*(LIMIT+1))[0], 413)
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 2)

    def test_08_concurrent_quota(self):
        with ThreadPoolExecutor(max_workers=5) as pool:
            statuses = list(pool.map(lambda n: self.call(body=self.body, key=f"synthetic-key-{n:04d}")[0], range(5)))
        self.assertCountEqual(statuses, [202, 202, 429, 429, 429])
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 0)

    def test_09_concurrent_replay(self):
        with ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(lambda _: self.call(body=self.body), range(5)))
        self.assertCountEqual([s for s, _ in results], [202, 200, 200, 200, 200])
        self.assertEqual(len({j["id"] for _, j in results}), 1)
        self.assertEqual(self.call("/v1/entitlements")[1]["remainingUnits"], 1)


if __name__ == "__main__":
    if sys.argv[1:] == ["--serve"]:
        with Server(8787) as server:
            print("Synthetic local demo only: http://127.0.0.1:8787", flush=True)
            server.serve_forever()
    else:
        unittest.main(verbosity=2)
