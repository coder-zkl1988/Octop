"""X02 project scope and X06 CSV regression coverage for the bundled XHS workbench."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from tests.unit.test_xhs_workspace import FULL, ctx_with, domain, workspace


@pytest.mark.asyncio
async def test_bizdoc_edit_and_delete_preserve_project_scope() -> None:
    ctx = ctx_with(FULL)
    ctx.doc["projects"].append({"id": "p2", "name": "乙"})
    body = {"kind": "project", "name": "路线甲", "fields": {"价格": "35"}}
    await domain.command(ctx, "bizdoc.save", {**body, "project_id": "p1"})
    doc_id = ctx.doc["biz_docs"][0]["id"]
    for version, scope in enumerate(({}, {"project_id": ""}), 1):
        edit = {**body, "id": doc_id, "version": version, **scope}
        await domain.command(ctx, "bizdoc.save", edit)
        assert ctx.doc["biz_docs"][0]["project_id"] == "p1"
        assert not workspace.project_biz_facts(ctx.doc, "p2")["biz_docs"]
    current = {"id": doc_id, "version": 3}
    for invalid in ({"project_id": "p2"}, {"shared": True}):
        with pytest.raises(domain.PluginAppError, match="project_mismatch"):
            await domain.command(ctx, "bizdoc.save", {**body, **current, **invalid})
    for invalid in ({}, {"project_id": "p2"}):
        with pytest.raises(domain.PluginAppError, match="project_mismatch"):
            await domain.command(ctx, "bizdoc.delete", {**current, **invalid})
    with pytest.raises(domain.PluginAppError, match="version_conflict"):
        await domain.command(ctx, "bizdoc.delete", {**current, "project_id": "p1", "version": 2})
    await domain.command(ctx, "bizdoc.delete", {**current, "project_id": "p1"})
    assert not ctx.doc["biz_docs"]


@pytest.mark.asyncio
async def test_only_explicit_shared_facts_reach_multiple_projects() -> None:
    ctx = ctx_with(FULL)
    body = {"kind": "project", "name": "甲专属"}
    await domain.command(ctx, "bizdoc.save", body)
    assert ctx.doc["biz_docs"][0]["project_id"] == "p1"
    ctx.doc["projects"][0]["business"] = {"价格": "35"}
    ctx.doc["projects"].append({"id": "p2", "name": "乙", "business": {"价格": "20"}})
    ctx.doc["biz_docs"].append({"id": "old", "name": "未指定", "project_id": ""})
    with pytest.raises(domain.PluginAppError, match="project_required"):
        await domain.command(ctx, "bizdoc.save", body)
    with pytest.raises(domain.PluginAppError, match="not_found"):
        await domain.command(ctx, "bizdoc.save", {**body, "project_id": "unknown"})
    await domain.command(ctx, "bizdoc.save", {**body, "name": "公共", "shared": True})
    for pid, expected in [("p1", ["甲专属", "公共"]), ("p2", ["公共"]), ("", ["公共"])]:
        facts = workspace.project_biz_facts(ctx.doc, pid)
        assert [b["name"] for b in facts["biz_docs"]] == expected
        prompt = workspace._plan_prompt(
            ctx, ctx.doc, workspace.effective(ctx, ctx.doc), "", project_id=pid
        )
        plan = json.loads(prompt)
        assert [b["name"] for b in plan["biz_docs"]] == expected
        assert [p["project_id"] for p in plan["project_business"]] == ([pid] if pid else [])


def test_biz_csv_quoted_records_and_invalid_imports() -> None:
    node = shutil.which("node")
    if not node:
        pytest.skip("Node.js required to run the bundled CSV parser")
    ui = Path(workspace.__file__).parent / "ui" / "index.js"
    source = ui.read_text(encoding="utf-8")
    parser = source[source.index("const BIZ_FIELDS") : source.index("function BizDocsPanel")]
    checks = r"""
const assert = require('node:assert/strict');
const head = '\uFEFF项目,核心卖点,价格,适用条件,注意事项,资料来源\r\n';
const sample = head + '路线甲,直达,20,常规,带伞,手工\r\n路线乙,"换乘,直达",35,高峰,提早,手工\r\n';
const docs = parseBizCsv(sample, 'qa.csv');
assert.equal(docs.length, 2);
assert.equal(docs[0].fields['价格'], '20');
assert.deepEqual(docs[1].fields, {
  '核心卖点':'换乘,直达', '价格':'35', '适用条件':'高峰', '注意事项':'提早'
});
assert.equal(docs[1].source, '手工');
const multiline = parseBizCsv('"项目",价格,核心卖点\n乙,35,"换""乘\r\n直达"', 'q.csv');
assert.equal(multiline[0].fields['核心卖点'], '换"乘\r\n直达');
assert.equal(parseBizCsv('项目\t价格\n乙\t35', 'q.tsv')[0].fields['价格'], '35');
for (const invalid of ['', head, sample + '丙,20', sample + '丙,1,2,3,4,5,6',
    '项目,价格\n乙,"35', '项目,价格\n乙,"35"错', '项目,项目\n甲,乙',
    '名称,价格\n乙,35', '项目,价格\n,35', '项目,价格\n' + '乙,35\n'.repeat(51)]) {
  assert.throws(() => parseBizCsv(invalid, 'qa.csv'));
}
"""
    subprocess.run([node, "-"], input=(parser + checks).encode(), check=True)
