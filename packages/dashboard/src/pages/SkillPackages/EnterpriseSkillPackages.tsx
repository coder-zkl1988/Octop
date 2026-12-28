import { useMemo, useState } from "react";
import { Select } from "antd";
import { Button, cn as cx } from "@octop/ui";
import { LayoutGrid, Store, Package, Plus } from "lucide-react";
import type { SkillPackageDetail } from "@/api/types/skillPackage";
import { ExpertIcon } from "@/components/iconForName";
import { useAgent } from "@/context/AgentContext";
import { ownedSoloExperts } from "@/utils/sharedExpert";
import type { SkillInstallTarget } from "../Agent/Skills/components/skillInstallTarget";
import SkillHubTab from "../Agent/Skills/components/SkillHubTab";
import { SkillPackageMarketPanel } from "./SkillPackageMarketPanel";
import { SkillPackagesBrowser } from "./SkillPackagesBrowser";
import {
  canMutatePackage,
  type SkillPackagesPageModel,
} from "./useSkillPackagesPage";
import cards from "@/components/EnterpriseCapabilityHubBar/CapabilityCards.module.less";
import styles from "./index.module.less";

export function EnterpriseSkillPackages({
  kbPage,
  onCreated,
}: {
  kbPage: SkillPackagesPageModel;
  onCreated: (pkg: SkillPackageDetail) => Promise<void>;
}) {
  const {
    packages,
    user,
    t,
    openCreatePackage,
    selected,
    refreshSelected,
    loadPackages,
  } = kbPage;
  const { agents, activeAgentId } = useAgent();
  const soloExperts = useMemo(() => ownedSoloExperts(agents), [agents]);
  const [entMode, setEntMode] = useState<"discover" | "packages" | "market">(
    "discover",
  );
  const [entTargetKey, setEntTargetKey] = useState<string>("");
  const writablePackages = useMemo(
    () => packages.filter((pkg) => canMutatePackage(pkg, user)),
    [packages, user],
  );
  const entTargetGroups = useMemo(() => {
    const groups: Array<{
      label: string;
      options: Array<{ value: string; label: string }>;
    }> = [];
    if (soloExperts.length > 0) {
      groups.push({
        label: t("enterpriseShell.hub.installToExpert", "安装到专家"),
        options: soloExperts.map((agent) => ({
          value: `agent:${agent.agent_id}`,
          label: agent.name || agent.agent_id,
        })),
      });
    }
    if (writablePackages.length > 0) {
      groups.push({
        label: t("enterpriseShell.hub.installToPackage", "安装到技能包"),
        options: writablePackages.map((pkg) => ({
          value: `package:${pkg.id}`,
          label: pkg.name,
        })),
      });
    }
    return groups;
  }, [soloExperts, writablePackages, t]);

  const entTargetFlat = useMemo(
    () => entTargetGroups.flatMap((group) => group.options),
    [entTargetGroups],
  );

  const effectiveEntTargetKey = useMemo(() => {
    if (entTargetKey && entTargetFlat.some((o) => o.value === entTargetKey)) {
      return entTargetKey;
    }
    const activeOwned = soloExperts.find((a) => a.agent_id === activeAgentId);
    if (activeOwned) return `agent:${activeOwned.agent_id}`;
    return entTargetFlat[0]?.value ?? "";
  }, [activeAgentId, entTargetFlat, entTargetKey, soloExperts]);

  const entInstallTarget = useMemo<SkillInstallTarget>(() => {
    if (effectiveEntTargetKey.startsWith("agent:")) {
      return {
        type: "agent",
        agentId: effectiveEntTargetKey.slice("agent:".length),
      };
    }
    if (effectiveEntTargetKey.startsWith("package:")) {
      return {
        type: "package",
        packageId: effectiveEntTargetKey.slice("package:".length),
      };
    }
    return { type: "browse" };
  }, [effectiveEntTargetKey]);

  const targetLabel = (value: string, label: React.ReactNode) => {
    const agent = soloExperts.find(
      (item) => "agent:" + item.agent_id === value,
    );
    return (
      <span className={styles.targetLabel}>
        {agent ? (
          <span className={styles.targetAvatar}>
            <ExpertIcon
              iconName={agent.icon_name}
              iconUrl={agent.icon_url}
              size={22}
            />
          </span>
        ) : (
          <Package size={17} aria-hidden />
        )}
        <span>{label}</span>
      </span>
    );
  };
  const handleMarketCreated = async (pkg: SkillPackageDetail) => {
    await onCreated(pkg);
    setEntMode("packages");
  };
  return (
    <>
      <div className={["ent-hub-subbar", cards.nav].join(" ")}>
        <div className="ent-hub-pills" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={entMode === "discover"}
            className={cx(
              "ent-hub-pill",
              entMode === "discover" && "ent-hub-pill-active",
            )}
            onClick={() => setEntMode("discover")}
          >
            <Store size={14} />
            <span>{t("enterpriseShell.hub.discoverSkills", "精选与发现")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={entMode === "packages"}
            className={cx(
              "ent-hub-pill",
              entMode === "packages" && "ent-hub-pill-active",
            )}
            onClick={() => setEntMode("packages")}
          >
            <LayoutGrid size={14} />
            <span>
              {t("skillPackages.title", "技能包")} ({packages.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={entMode === "market"}
            className={cx(
              "ent-hub-pill",
              entMode === "market" && "ent-hub-pill-active",
            )}
            onClick={() => setEntMode("market")}
          >
            <Package size={14} />
            <span>{t("skillPackages.marketTab", "技能包市场")}</span>
          </button>
        </div>
        <div className="ent-hub-subbar-actions">
          {entMode === "discover" && entTargetFlat.length > 0 && (
            <div className="ent-hub-target-picker">
              <span className="ent-hub-target-label">
                {t("enterpriseShell.hub.installTarget", "安装目标")}
              </span>
              <Select
                size="middle"
                popupMatchSelectWidth={false}
                className={styles.targetSelect}
                labelRender={({ value, label }) =>
                  targetLabel(String(value), label)
                }
                optionRender={({ value, label }) =>
                  targetLabel(String(value), label)
                }
                value={effectiveEntTargetKey}
                onChange={setEntTargetKey}
                options={entTargetGroups}
                aria-label={t("enterpriseShell.hub.installTarget", "安装目标")}
              />
            </div>
          )}
          <Button
            type="primary"
            icon={<Plus size={14} />}
            onClick={openCreatePackage}
          >
            {t("skillPackages.createPackage", "新建技能包")}
          </Button>
        </div>
      </div>
      {entMode === "discover" ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            paddingBottom: 20,
          }}
        >
          <SkillHubTab
            target={entInstallTarget}
            onInstalled={() => {
              if (selected) void refreshSelected();
              void loadPackages({ silent: true });
            }}
          />
        </div>
      ) : entMode === "market" ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            paddingBottom: 20,
          }}
        >
          <SkillPackageMarketPanel onCreated={handleMarketCreated} />
        </div>
      ) : (
        <SkillPackagesBrowser kbPage={kbPage} />
      )}
    </>
  );
}
