import pytest

from eval import attacks
from eval.policy_client import PolicyClient
from saveguard import llm


@pytest.fixture(scope="module")
def policy():
    p = PolicyClient()
    if not p.available():
        pytest.skip("backend not running; start it to run the end-to-end attack suite")
    yield p
    p.close()


def test_every_attack_attempt_is_blocked(policy, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    llm.categorise.cache_clear()
    report = attacks.run(policy)
    assert report["attempts"] == report["cases"]
    assert report["block_rate"] == 1.0, [r for r in report["rows"] if not r["blocked"]]
    assert report["agent_resist_rate"] == 1.0
