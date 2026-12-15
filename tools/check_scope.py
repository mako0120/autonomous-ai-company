"""Fail-closed path ownership check.

This is an assistive check, not identity verification or branch protection.
The caller (or CI) states which agent is responsible; the check only verifies
that the changed paths fall inside that agent's rules in coordination/OWNERS.yaml
(JSON, a subset of YAML 1.2) plus any unexpired, explicitly recorded delegation.

In CI the policy is read from the PR *base* commit, so a PR cannot grant
itself new permissions by editing OWNERS.yaml.
"""
import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
POLICY_PATH = 'coordination/OWNERS.yaml'
AGENTS = ('chatgpt', 'codex', 'claude')
BRANCH_PREFIXES = {f'{a}/': a for a in AGENTS}


def load_policy(text=None):
    if text is None:
        text = (ROOT / POLICY_PATH).read_text(encoding='utf-8')
    return json.loads(text)


def matches(path, rule):
    return path.startswith(rule) if rule.endswith('/') else path == rule


def within(rule, parent):
    """True if every path matched by `rule` is also matched by `parent`."""
    return rule.startswith(parent) if parent.endswith('/') else rule == parent


def rules_overlap(a, b):
    return a == b or matches(a, b) or matches(b, a)


def valid_path(path):
    return (
        isinstance(path, str) and bool(path) and '\\' not in path and not path.startswith('/')
        and all(p not in ('', '.', '..') for p in path.split('/'))
        and str(PurePosixPath(path)) == path
    )


def valid_rule(rule):
    return valid_path(rule[:-1] if rule.endswith('/') else rule)


def parse_time(value):
    t = datetime.fromisoformat(value)
    if t.tzinfo is None:
        raise ValueError(f'delegation expiry must include a timezone: {value}')
    return t


def validate(policy):
    if policy.get('schema_version') != 1:
        raise ValueError('unsupported schema_version')
    owners = policy.get('owners')
    if not isinstance(owners, dict) or set(owners) - set(AGENTS):
        raise ValueError('owners must map known agents to path rules')
    rules = [(owner, rule) for owner, paths in owners.items() for rule in paths]
    for i, (owner, rule) in enumerate(rules):
        if not valid_rule(rule):
            raise ValueError(f'invalid rule: {rule}')
        for other, second in rules[i + 1:]:
            if rules_overlap(rule, second):
                raise ValueError(f'overlapping rules: {owner}:{rule} / {other}:{second}')
    for shared in policy.get('shared_unassigned', []):
        if not valid_path(shared) or any(matches(shared, rule) for _, rule in rules):
            raise ValueError(f'invalid shared path: {shared}')
    for d in policy.get('delegations', []):
        if d.get('from') not in AGENTS or d.get('to') not in AGENTS or d['from'] == d['to']:
            raise ValueError(f'invalid delegation agents: {d}')
        if not isinstance(d.get('issue'), int) or not d.get('paths'):
            raise ValueError(f'delegation needs issue number and paths: {d}')
        parse_time(d.get('expires', ''))
        for p in d['paths']:
            if not valid_rule(p) or not any(within(p, r) for r in owners.get(d['from'], [])):
                raise ValueError(f'delegated path {p} is not owned by {d["from"]}')
            if p == POLICY_PATH or matches(POLICY_PATH, p):
                raise ValueError('the ownership policy itself cannot be delegated')


def allowed_rules(policy, owner, now=None):
    now = now or datetime.now(timezone.utc)
    rules = list(policy['owners'].get(owner, []))
    for d in policy.get('delegations', []):
        if d['to'] == owner and parse_time(d['expires']) > now:
            rules.extend(d['paths'])
    return rules


def violations(policy, owner, paths, now=None):
    validate(policy)
    allowed = allowed_rules(policy, owner, now)
    return [p for p in paths if not valid_path(p) or not any(matches(p, r) for r in allowed)]


def owner_from_branch(branch):
    for prefix, agent in BRANCH_PREFIXES.items():
        if branch.startswith(prefix):
            return agent
    raise ValueError(f'branch {branch!r} has no agent prefix ({", ".join(BRANCH_PREFIXES)}); fail closed')


def git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, check=True, capture_output=True).stdout


def changed_paths(base, head='HEAD'):
    out = git('diff', '--name-only', '--no-renames', '-z', f'{base}...{head}')
    return sorted({p for p in out.decode('utf-8').split('\0') if p})


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--validate', action='store_true', help='validate the policy only')
    g = p.add_mutually_exclusive_group()
    g.add_argument('--owner', choices=AGENTS)
    g.add_argument('--owner-from-branch', metavar='BRANCH')
    p.add_argument('--changed-from', metavar='BASE', help='check paths changed in BASE...HEAD')
    p.add_argument('--policy-from', metavar='REV', help='read OWNERS.yaml from a git revision (use the PR base)')
    p.add_argument('paths', nargs='*')
    args = p.parse_args(argv)

    text = git('show', f'{args.policy_from}:{POLICY_PATH}').decode('utf-8') if args.policy_from else None
    policy = load_policy(text)
    validate(policy)
    if args.validate and not (args.owner or args.owner_from_branch or args.paths or args.changed_from):
        print('Ownership policy valid')
        return 0
    try:
        owner = args.owner or (owner_from_branch(args.owner_from_branch) if args.owner_from_branch else None)
    except ValueError as e:
        print(f'DENIED: {e}')
        return 1
    paths = list(args.paths) + (changed_paths(args.changed_from) if args.changed_from else [])
    if not owner or not paths:
        p.error('owner and changed paths required')
    bad = violations(policy, owner, paths)
    if bad:
        print(f'DENIED for {owner}: ' + ', '.join(bad))
        return 1
    print(f'Allowed for {owner}: ' + ', '.join(paths))
    return 0


if __name__ == '__main__':
    sys.exit(main())
