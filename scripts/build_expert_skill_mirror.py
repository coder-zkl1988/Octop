"""Stage individually verified expert extension archives on a connected build host.

Run with uv run --frozen python scripts/build_expert_skill_mirror.py DIRECTORY.
No code from a downloaded package is imported or executed. Publication is separate.
"""

from __future__ import annotations

import argparse
import asyncio
import io
import json
import zipfile
from pathlib import Path

from octop.infra.agents.experts.extensions import (
    download_extension,
    mirror_key,
    verify_mirror_archive,
)
from octop.infra.agents.experts.skill_profiles import PROFILES, SkillReference


async def stage(root: Path, ref: SkillReference) -> str:
    key = mirror_key(ref.name)
    dest = root / key
    if dest.exists():
        verify_mirror_archive(ref.name, dest.read_bytes())
        return key
    package = await download_extension(ref)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        for name, data in package.files:
            archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
    verify_mirror_archive(ref.name, buf.getvalue())
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = dest.with_suffix(".part")
    temp.write_bytes(buf.getvalue())
    temp.replace(dest)
    return key


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, fromfile_prefix_chars="@")
    parser.add_argument("directory", type=Path, help="Private staging directory")
    refs = {p.extension.name: p.extension for p in PROFILES.values() if p.extension}
    parser.add_argument(
        "--skill",
        action="append",
        choices=sorted(refs),
        help="Limit staging to this role extension (repeatable)",
    )
    args = parser.parse_args()
    slots = asyncio.Semaphore(2)

    async def build(name: str) -> tuple[str, str]:
        async with slots:
            key = await stage(args.directory, refs[name])
            print(f"Verified {key}", flush=True)
            return name, key

    pairs = await asyncio.gather(*(build(n) for n in sorted(set(args.skill or refs))))
    (args.directory / "index.json").write_text(
        json.dumps(dict(pairs), indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    asyncio.run(main())
