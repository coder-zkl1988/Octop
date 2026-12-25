import { useState } from "react";
import { App, Button } from "antd";
import { useTranslation } from "react-i18next";
import { enterpriseApi } from "../../enterprise/api/core";
import { useEnterprise } from "../../enterprise/EnterpriseContext";
import { apiErrorMessage } from "../../utils/apiError";

export default function ManagedChannels({
  agentId,
  onChange,
}: {
  agentId: string;
  onChange: () => void;
}) {
  const { snapshot } = useEnterprise();
  const { message } = App.useApp();
  const { t } = useTranslation();
  const [busy, setBusy] = useState("");
  const channels = snapshot?.policy?.channels;
  if (
    !channels?.length ||
    !snapshot?.policy.permissions?.includes("channel_config")
  )
    return null;
  const bind = async (id: string) => {
    setBusy(id);
    try {
      await enterpriseApi.bindChannel(id, agentId);
      onChange();
      message.success(t("enterpriseBots.bound"));
    } catch (e) {
      message.error(apiErrorMessage(e, t("enterpriseBots.error"), t));
    } finally {
      setBusy("");
    }
  };
  return (
    <section
      style={{
        padding: "14px 16px",
        background: "var(--fn-bg-container)",
        marginBottom: 14,
        borderRadius: 12,
      }}
    >
      <b>{t("enterpriseBots.heading")}</b>
      {channels.map((item) => (
        <div
          key={item.id}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            marginTop: 10,
          }}
        >
          <span>
            {item.name} · {item.kind}
          </span>
          <Button
            disabled={!!busy}
            loading={busy === item.id}
            onClick={() => void bind(item.id)}
          >
            {t("enterpriseBots.bind")}
          </Button>
        </div>
      ))}
    </section>
  );
}
