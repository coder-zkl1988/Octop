"""Independently assess an inventory. A successful transport never confirms a baseline."""

from __future__ import annotations

from typing import Any

_COUNTERS = ("following", "followers", "likesAndSaves")
_LIMITS = {
    "scrollPages": 9,
    "observedCardCount": 10000,
    "deduplicatedNoteCount": 1000,
    "unknownMetricCount": 2003,
    "ambiguousNoteCount": 1000,
    "unparsedCardCount": 10000,
}


def _count(value: object, limit: int = 2**31 - 1) -> bool:
    return type(value) is int and 0 <= value <= limit


def assess(
    proof: dict[str, Any], *, native: bool, trusted: bool, error: str | None = None
) -> dict[str, Any]:
    evidence: dict[str, Any] = {}

    def verdict(status: str, *reasons: str) -> dict[str, Any]:
        return {**evidence, "evidenceCompleteness": status, "evidenceReasons": list(reasons)}

    if (
        error == "ACCOUNT_MISMATCH"
        or proof.get("account_matches") is False
        or proof.get("accountRechecked") is False
    ):
        return verdict("conflict", "account")
    if not trusted:
        return verdict("unknown", "receipt")
    profile = proof.get("profile")
    notes = proof.get("observations")
    metrics = proof.get("metrics")
    if (
        not isinstance(profile, dict)
        or not isinstance(profile.get("nickname"), str)
        or not profile["nickname"].strip()
        or not isinstance(profile.get("bio"), str)
    ):
        return verdict("unknown", "profile")
    evidence["profile"] = {"nickname": profile["nickname"][:80], "bio": profile["bio"][:500]}
    if (
        not native
        or proof.get("status") != "read"
        or not isinstance(metrics, dict)
        or not isinstance(notes, list)
    ):
        return verdict("unknown", "legacy")
    if len(notes) > 1000:
        return verdict("conflict", "count")
    selected = {
        k: metrics[k]
        for k in (*_COUNTERS, "visibleNoteCount", "visibleLikes", "visibleReads")
        if k in metrics
    }
    if not all(_count(v, 2**53 - 1) for v in selected.values()):
        return verdict("conflict", "metrics")
    observations = []
    seen = set()
    missing = sum(key not in selected for key in _COUNTERS)
    for note in notes:
        if (
            not isinstance(note, dict)
            or note.get("type") not in ("笔记", "图文", "视频")
            or not isinstance(note.get("title"), str)
            or len(note["title"]) > 350
            or note.get("untitled", False) is not (note["title"] == "")
            or (note["title"] != "" and not note["title"].strip())
        ):
            return verdict("conflict", "card")
        key = (note["type"], note["title"].strip())
        if key in seen:
            return verdict("conflict", "duplicate")
        seen.add(key)
        if note.get("date") is not None and not isinstance(note["date"], str):
            return verdict("conflict", "card")
        for field in ("reads", "likes"):
            if note.get(field) is None:
                missing += 1
            elif not _count(note[field]):
                return verdict("conflict", "metrics")
        row = {k: note.get(k) for k in ("type", "title", "date", "reads", "likes")}
        if note.get("untitled") is True:
            row["untitled"] = True
        observations.append(row)
    evidence.update(metrics=selected, observations=observations)
    end = proof.get("listEndObserved")
    if type(end) is bool:
        evidence["listEndObserved"] = end
    if type(proof.get("auditEvidenceVersion")) is not int or proof["auditEvidenceVersion"] != 1:
        return verdict("unknown", "legacy")
    evidence["auditEvidenceVersion"] = 1
    if not all(_count(proof.get(k), limit) for k, limit in _LIMITS.items()):
        return verdict("unknown", "coverage")
    evidence.update({k: proof[k] for k in _LIMITS})
    # Older phones did not report adjacent page overlap. Never infer it from the bottom alone.
    gaps = proof.get("pageGapCount", 0)
    if not _count(gaps, proof["scrollPages"]):
        return verdict("conflict", "coverage")
    if "pageGapCount" in proof:
        evidence["pageGapCount"] = gaps
    if proof.get("accountRechecked") is not True or proof.get("screenStability") != "stable":
        return verdict("unknown", "recheck")
    evidence.update(accountRechecked=True, screenStability="stable")
    if type(end) is not bool:
        return verdict("unknown", "coverage")
    stop = proof.get("stopReason")
    if stop not in ("empty", "stable_end", "card_limit", "step_limit"):
        return verdict("unknown", "coverage")
    evidence["stopReason"] = stop
    if (
        selected.get("visibleNoteCount") != len(notes)
        or proof["deduplicatedNoteCount"] != len(notes)
        or proof["observedCardCount"] < len(notes)
        or proof["unknownMetricCount"] != missing
        or (end and stop != ("stable_end" if notes else "empty"))
        or (not end and stop != ("card_limit" if len(notes) >= 40 else "step_limit"))
        or (stop == "stable_end" and proof["scrollPages"] < 2)
        or (
            stop == "empty"
            and (proof["observedCardCount"] or proof["scrollPages"] or proof["unparsedCardCount"])
        )
    ):
        return verdict("conflict", "count")
    if proof["ambiguousNoteCount"]:
        return verdict("conflict", "duplicate")
    reasons = []
    if not end:
        reasons.append("truncated")
    if gaps:
        reasons.append("page_gap")
    if missing:
        reasons.append("missing_metrics")
    if proof["unparsedCardCount"]:
        reasons.append("unreadable_card")
    for field, total in (("reads", "visibleReads"), ("likes", "visibleLikes")):
        complete = all(note.get(field) is not None for note in notes)
        if total in selected and (
            not complete or selected[total] != sum(note[field] for note in notes)
        ):
            return verdict("conflict", "totals")
        if notes and complete and total not in selected and not proof["unparsedCardCount"]:
            return verdict("unknown", "totals")
    expected = "partial" if reasons else "verified"
    if proof.get("evidenceCompleteness") != expected:
        return verdict("conflict", "verdict")
    return verdict(expected, *reasons)
