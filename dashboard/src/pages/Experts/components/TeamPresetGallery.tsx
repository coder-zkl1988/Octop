import { useEffect, useState } from "react";
import { Button, Checkbox, Input, Modal, Tag, Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  pluginAppAccess,
  pluginAppsApi,
  type PluginApp,
} from "../../../api/modules/pluginApps";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { userCan } from "../../../utils/permissions";
import { useAgent } from "../../../context/AgentContext";
import { message } from "../../../utils/antdMessage";
import { apiErrorMessage } from "../../../utils/apiError";
import {
  OctopCard,
  OctopCardGrid,
  OctopCardHeader,
  OctopCardIcon,
  OctopCardTitleBlock,
  OctopCardNameRow,
  OctopCardName,
  OctopCardState,
  OctopCardDesc,
  OctopCardFooter,
  OctopCardFooterStart,
  OctopCardFooterRight,
} from "../../../components/OctopCard";
import { ExpertIcon } from "./iconForName";
import {
  presetKeys,
  presetRoster,
  createPresetTeam,
  type PresetKey,
} from "./presetRoster";
import type { ExpertCatalogState } from "../../../hooks/useExpertCatalog";
import styles from "./TeamPresets.module.less";

/** Only query plugin access when previewing the operations team. */
function RednoteAccess({ busy }: { busy: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [app, setApp] = useState<PluginApp | "loading" | "unknown" | "offline">(
    "loading",
  );
  useEffect(() => {
    let active = true;
    void pluginAppsApi.list().then(
      (apps) => {
        if (!active) return;
        const match = apps.find((item) => item.id === "xhs-ops");
        setApp(match && match.enabled !== false ? match : "offline");
      },
      () => {
        if (active) setApp("unknown");
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const status = typeof app === "string" ? app : pluginAppAccess(app);
  const features = typeof app === "string" ? [] : app.license?.features ?? [];
  const labels = [
    "ops",
    "takeover",
    "content",
    "publish",
    "comment",
    "analytics",
  ]
    .filter((id) => features.includes("xhs." + id))
    .map((id) => t("experts.teams.rednoteAccess." + id));
  const showApp = typeof app !== "string";
  return (
    <div className={styles.access}>
      <div>
        <strong>{t("experts.teams.rednoteAccess.title")}</strong>
        {status !== "loading" && (
          <Button
            type="link"
            size="small"
            disabled={busy}
            onClick={() => navigate(showApp ? "/apps/xhs-ops" : "/apps")}
          >
            {t(
              showApp
                ? "experts.teams.rednoteAccess.action"
                : "experts.teams.rednoteAccess.apps",
            )}
          </Button>
        )}
      </div>
      <p role="status">
        {t("experts.teams.rednoteAccess." + status, {
          features: labels.join(" · "),
        })}
      </p>
    </div>
  );
}

export function TeamPresets({
  catalog,
  lang,
  hasTeams,
  query,
}: {
  catalog: ExpertCatalogState;
  lang: "zh" | "en";
  hasTeams: boolean;
  query: string;
}) {
  const { t } = useTranslation();
  const { agents, refresh, setActiveAgent } = useAgent();
  const navigate = useNavigate();
  const canInstall = userCan(useCurrentUser(), "skills");
  const [installExtensions, setInstallExtensions] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<PresetKey | null>(null);
  const [name, setName] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const busy = progress !== null;
  const presets = presetKeys.map((key) => {
    const title = t("experts.teams.presets." + key + ".name");
    const description = t("experts.teams.presets." + key + ".description");
    const members = presetRoster(key, agents, catalog.items, lang);
    const created = agents.find(
      (a) =>
        a.kind === "team" &&
        a.is_owner === true &&
        !a.bridge &&
        (a.config?.team_preset === key ||
          (a.name === title &&
            members.every(
              (m) => m.existing && a.member_ids?.includes(m.existing.agent_id),
            ))),
    );
    return { key, title, description, members, created };
  });
  const current = presets.find((p) => p.key === selected);
  const extensionCount =
    current?.members.filter(
      (m) => !m.existing && m.template?.skill_profile?.extension,
    ).length ?? 0;
  const reused = current?.members.filter((m) => m.existing).length ?? 0;
  const unavailable = current?.members.some((m) => !m.existing && !m.template);
  const taken = agents.some(
    (a) => a.is_owner === true && !a.bridge && a.name.trim() === name.trim(),
  );
  const open = !hasTeams || expanded || Boolean(query);
  const visible = query
    ? presets.filter((p) =>
        [p.title, p.description, ...p.members.map((m) => m.name)].some((text) =>
          text.toLowerCase().includes(query),
        ),
      )
    : presets;

  async function create() {
    if (!current || busy || unavailable || taken || !name.trim()) return;
    setProgress(0);
    const missing: string[] = [];
    try {
      const result = await createPresetTeam(
        current.key,
        name.trim(),
        current.description,
        current.members,
        setProgress,
        canInstall && installExtensions,
        (member, skills) =>
          missing.push(member + " (" + skills.join(", ") + ")"),
      );
      message.success(t("experts.teams.added", { name: result.name }));
      setSelected(null);
      setExpanded(false);
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("experts.createFailed"), t) +
          " " +
          t("experts.teams.presetError"),
      );
    } finally {
      if (missing.length)
        message.warning(
          t("experts.skillMatch.partial", { names: missing.join(", ") }),
          8,
        );
      await refresh({ silent: true, force: true });
      setProgress(null);
    }
  }

  if (!visible.length) return null;
  return (
    <section className={styles.presets}>
      <div className={styles.heading}>
        <h3>
          {t("experts.teams.presetTitle")} <span>{visible.length}</span>
        </h3>
        {hasTeams && !query ? (
          <Button
            type="link"
            size="small"
            aria-expanded={open}
            onClick={() => setExpanded(!expanded)}
          >
            {t(
              expanded
                ? "experts.teams.hideTemplates"
                : "experts.teams.showTemplates",
            )}
          </Button>
        ) : null}
      </div>
      {open ? (
        <>
          <p className={styles.caption}>{t("experts.teams.presetGuide")}</p>
          <OctopCardGrid className={styles.grid}>
            {visible.map((p) => {
              const action = () => {
                if (p.created) {
                  setActiveAgent(p.created.agent_id);
                  navigate("/chat/" + p.created.agent_id);
                } else {
                  setName(p.title);
                  setInstallExtensions(true);
                  setSelected(p.key);
                }
              };
              return (
                <OctopCard
                  key={p.key}
                  className={styles.card}
                  clickable
                  onClick={action}
                >
                  <OctopCardHeader centered>
                    <OctopCardIcon className={styles.icon}>
                      <img
                        src={`/experts/avatars/team-${p.key}.webp`}
                        alt=""
                        loading="lazy"
                      />
                    </OctopCardIcon>
                    <OctopCardTitleBlock>
                      <OctopCardNameRow>
                        <OctopCardName title={p.title}>{p.title}</OctopCardName>
                        {p.created && (
                          <OctopCardState tone="success">
                            {t("experts.teams.alreadyCreated")}
                          </OctopCardState>
                        )}
                      </OctopCardNameRow>
                    </OctopCardTitleBlock>
                  </OctopCardHeader>
                  <OctopCardDesc title={p.description}>
                    {p.description}
                  </OctopCardDesc>
                  <OctopCardFooter>
                    <OctopCardFooterStart>
                      <div
                        className={styles.faces}
                        aria-label={t("experts.teams.membersCount", {
                          count: p.members.length,
                        })}
                      >
                        {p.members.map((m) => (
                          <Tooltip key={m.id} title={m.name}>
                            <span className={styles.face}>
                              <ExpertIcon iconUrl={m.avatar} size={24} />
                            </span>
                          </Tooltip>
                        ))}
                      </div>
                    </OctopCardFooterStart>
                    <OctopCardFooterRight>
                      <Button
                        type="primary"
                        size="small"
                        onClick={(event) => {
                          event.stopPropagation();
                          action();
                        }}
                      >
                        {t(
                          p.created
                            ? "experts.teams.openTeam"
                            : "experts.teams.preview",
                        )}
                      </Button>
                    </OctopCardFooterRight>
                  </OctopCardFooter>
                </OctopCard>
              );
            })}
          </OctopCardGrid>
        </>
      ) : null}
      <Modal
        open={Boolean(current)}
        title={t("experts.teams.addPreset")}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
        onCancel={() => setSelected(null)}
        okText={t("experts.teams.addPreset")}
        onOk={() => void create()}
        confirmLoading={busy}
        cancelButtonProps={{ disabled: busy }}
        okButtonProps={{ disabled: unavailable || taken || !name.trim() }}
        centered
        width={current?.key === "rednote" ? 540 : 480}
      >
        {current && (
          <div className={styles.setup}>
            <label>
              {t("experts.teams.name")}
              <Input
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
                status={taken ? "error" : undefined}
              />
            </label>
            {taken && (
              <span role="alert" className={styles.warn}>
                {t("experts.teams.teamNameTaken")}
              </span>
            )}
            <p>{current.description}</p>
            {current.key === "rednote" && <RednoteAccess busy={busy} />}
            <div className={styles.roster}>
              {current.members.map((m) => (
                <div key={m.id} className={styles.member}>
                  <span className={styles.memberFace}>
                    <ExpertIcon iconUrl={m.avatar} size={34} />
                  </span>
                  <span className={styles.memberName}>
                    {m.name}
                    {canInstall &&
                      !m.existing &&
                      m.template?.skill_profile?.extension && (
                        <small>
                          {m.template.skill_profile.extension.mirrored
                            ? t("experts.skillMatch.mirror")
                            : m.template.skill_profile.extension.url.startsWith(
                                "https://skillhub.cn/",
                              )
                            ? "SkillHub"
                            : "GitHub"}{" "}
                          · {m.template.skill_profile.extension.name}
                        </small>
                      )}
                    {current.key === "rednote" && (
                      <small>
                        {t("experts.teams.presets.rednote.duties." + m.id)}
                      </small>
                    )}
                  </span>
                  {m.existing ? (
                    <Tag
                      color={
                        m.existing.state === "running" ? "success" : "warning"
                      }
                    >
                      {t(
                        m.existing.state === "running"
                          ? "experts.teams.reuse"
                          : "experts.teams.notRunning",
                      )}
                    </Tag>
                  ) : (
                    <Tag>
                      {t(
                        !m.template
                          ? catalog.loading
                            ? "experts.teams.waiting"
                            : "experts.teams.unavailable"
                          : m.template.bundled
                          ? "experts.teams.newMember"
                          : "experts.teams.sourceMarket",
                      )}
                    </Tag>
                  )}
                </div>
              ))}
            </div>
            {canInstall && extensionCount > 0 && (
              <Checkbox
                checked={installExtensions}
                disabled={busy}
                onChange={(event) => setInstallExtensions(event.target.checked)}
              >
                {t("experts.skillMatch.teamInstall", { count: extensionCount })}
              </Checkbox>
            )}
            {unavailable && !catalog.loading ? (
              <div role="alert">
                {t("experts.teams.missingPortal")}
                <Button
                  size="small"
                  type="link"
                  onClick={() => void catalog.reload()}
                >
                  {t("experts.teams.retryCatalog")}
                </Button>
              </div>
            ) : null}
            <p>
              {t("experts.teams.prepareMembers", {
                reuse: reused,
                create: current.members.length - reused,
              })}
              {reused ? " " + t("experts.teams.reuseHint") : ""}
            </p>
            {current.members.some(
              (m) => m.existing && m.existing.state !== "running",
            ) && (
              <p className={styles.warn}>{t("experts.teams.stoppedHint")}</p>
            )}
            {progress !== null && (
              <span role="status">
                {t("experts.teams.creatingMember", {
                  name: current.members[progress]?.name,
                  current: progress + 1,
                  total: current.members.length,
                })}
              </span>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
