import { useTranslation } from "react-i18next";
import type { ExpertExtension } from "../api/modules/expertMarket";

export function ExpertExtensionLink({ source }: { source: ExpertExtension }) {
  const { t } = useTranslation();
  if (source.mirrored) {
    return (
      <span style={{ overflowWrap: "anywhere" }}>
        {t("experts.skillMatch.mirror")} · {source.name}
      </span>
    );
  }
  return (
    <span style={{ overflowWrap: "anywhere" }}>
      <a href={source.url} rel="noopener noreferrer" target="_blank">
        {source.url.startsWith("https://skillhub.cn/") ? "SkillHub" : "GitHub"}
        {" · "}
        {source.name}
        {source.version ? " v" + source.version : ""} ↗
      </a>
      {source.fallback_url && (
        <>
          {" · "}
          <a
            href={source.fallback_url}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t("experts.skillMatch.fallback")} ↗
          </a>
        </>
      )}
    </span>
  );
}
