import { useState } from "react";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import cats from "./catExpressions.json";
import styles from "../index.module.less";
import {
  EXPERT_AVATAR_PRESETS,
  canonicalExpertPresetId,
  expertPresetSrc,
  ResourceAvatarPicker,
  splitExpertAvatarUrl,
  validateAvatarFile,
} from "../../../components/AvatarPicker";
import ExpertAgentAvatar from "../../Chat/components/ExpertAgentAvatar";

export { validateAvatarFile };

const categories = Object.keys(cats) as (keyof typeof cats)[];
const portraits = new Set(Object.values(cats).flat());
type Category = keyof typeof cats | "featured";

interface ExpertAvatarPickerProps {
  templateId?: string | null;
  iconUrl?: string | null;
  iconName?: string | null;
  color?: string | null;
  disabled?: boolean;
  onPick: (file: File) => void | Promise<void>;
  /** Select a bundled portrait. Null restores the general default. */
  onSelectPreset?: (presetId: string | null) => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
}

export default function ExpertAvatarPicker({
  templateId,
  iconUrl,
  iconName,
  color,
  disabled = false,
  onPick,
  onSelectPreset,
  onRemove,
}: ExpertAvatarPickerProps) {
  const { imageUrl, presetId: rawPresetId } = splitExpertAvatarUrl(iconUrl);
  const { t } = useTranslation();
  const [category, setCategory] = useState<Category>("featured");
  const presetId = canonicalExpertPresetId(rawPresetId);
  const label = (key: Category) => t("experts.catExpressions." + key);
  const original = templateId && portraits.has(templateId) ? templateId : null;
  const choices =
    category === "featured"
      ? EXPERT_AVATAR_PRESETS.slice(1)
      : cats[category].map((id, i) => ({
          id,
          src: expertPresetSrc(id),
          label: label(category) + " " + (i + 1),
        }));
  const presets = [EXPERT_AVATAR_PRESETS[0]];
  if (original)
    presets.push({
      id: original,
      src: expertPresetSrc(original),
      labelKey: "experts.catExpressions.original",
    });
  presets.push(
    ...choices.filter(
      (item) => !original || item.src !== expertPresetSrc(original),
    ),
  );
  const selected =
    presetId && presets.find((item) => item.src === expertPresetSrc(presetId));

  return (
    <ResourceAvatarPicker
      compact
      imageUrl={imageUrl}
      presetId={selected ? selected.id : presetId}
      presets={presets}
      presetToolbar={
        <div
          className={styles.portraitFilters}
          role="group"
          aria-label={t("experts.catExpressions.label")}
        >
          {(["featured", ...categories] as const).map((key) => (
            <Button
              size="small"
              key={key}
              type={category === key ? "primary" : "text"}
              aria-pressed={category === key}
              onClick={() => setCategory(key)}
            >
              {label(key)}
            </Button>
          ))}
        </div>
      }
      disabled={disabled}
      onPick={onPick}
      onSelectPreset={onSelectPreset}
      onRemove={onRemove}
      renderPreview={({ displayUrl, presetId: selectedPreset, hasPhoto }) => {
        const previewUrl = hasPhoto
          ? displayUrl
          : expertPresetSrc(selectedPreset || "default");
        return (
          <ExpertAgentAvatar
            iconUrl={previewUrl}
            iconName={iconName}
            color={color}
            size={56}
          />
        );
      }}
    />
  );
}
