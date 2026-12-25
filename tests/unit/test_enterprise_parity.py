"""Run in normal backend CI as well as after rebasing upstream."""

from __future__ import annotations

import json
import runpy
from pathlib import Path

from octop.infra.enterprise_access import GRANT_KEYS
from octop.infra.users.permissions import ASSIGNABLE_PERMISSION_KEYS

ROOT = Path(__file__).resolve().parents[2]


def test_official_surface_has_been_classified() -> None:
    parity = runpy.run_path(str(ROOT / "scripts/check_enterprise_parity.py"))
    official = parity["snapshot"]()
    assert GRANT_KEYS.isdisjoint(parity["MACHINE"])
    assert set(official["permissions"]) == ASSIGNABLE_PERMISSION_KEYS
    assert not ASSIGNABLE_PERMISSION_KEYS.difference(GRANT_KEYS | parity["MACHINE"])
    report = parity["report"](json.loads(parity["BASELINE"].read_text()), official)
    assert not report, (
        "Review new Octop pages/actions with scripts/check_enterprise_parity.py before accepting the new baseline.\n"
        + report
    )
    agreement = json.loads((ROOT / "tests/enterprise-permissions-v2.json").read_text())
    assert sorted(GRANT_KEYS) == agreement["permissions"] and agreement["schema"] == 2


def test_inventory_reports_new_and_regated_endpoints() -> None:
    tool = runpy.run_path(str(ROOT / "scripts/check_enterprise_parity.py"))
    src = '@router.post("/x")\nasync def act(user=Depends(require_permission("mobile"))): pass'
    old = tool["routes"](src)
    new = tool["routes"](
        src.replace('"mobile"', '"tools"')
        + '\n@router.websocket("/stream")\nasync def stream(): pass'
    )
    diff = tool["report"]({"api": old}, {"api": new})
    assert "mobile" in diff and "tools" in diff and "WEBSOCKET" in diff


def test_dashboard_permissions_and_router_auth_changes_require_review() -> None:
    tool = runpy.run_path(str(ROOT / "scripts/check_enterprise_parity.py"))
    source = 'export const NAV_PERMISSIONS = {\n"admin-plugins": PERM.plugins,\n mobile: ["mobile","mobile_view"]\n} as const'
    expected = tool["tab_grants"](source)
    assert expected == {
        "NAV_PERMISSIONS": {"admin-plugins": ["PERM.plugins"], "mobile": ["mobile", "mobile_view"]}
    }
    assert tool["tab_grants"](source.replace("mobile_view", "mobile_control")) != expected
    src = '@router.get("/list")\nasync def page(user=Depends(current_user)): pass'
    assert tool["routes"](src) != tool["routes"](src.replace("user=Depends(current_user)", ""))
