"""Synthetic empty account. Explicitly observed zero is distinct from missing metrics."""

from typing import Any


def inventory(**change: Any) -> dict[str, Any]:
    proof: dict[str, Any] = {
        "status": "read",
        "verified": True,
        "account_matches": True,
        "profile": {"nickname": "A", "bio": "B"},
        "metrics": {"followers": 0, "following": 2, "likesAndSaves": 0, "visibleNoteCount": 0},
        "observations": [],
        "listEndObserved": True,
        "scrollPages": 0,
        "stopReason": "empty",
        "observedCardCount": 0,
        "deduplicatedNoteCount": 0,
        "unknownMetricCount": 0,
        "ambiguousNoteCount": 0,
        "unparsedCardCount": 0,
        "screenStability": "stable",
        "accountRechecked": True,
        "auditEvidenceVersion": 1,
        "evidenceCompleteness": "verified",
    }
    return {**proof, **change}
