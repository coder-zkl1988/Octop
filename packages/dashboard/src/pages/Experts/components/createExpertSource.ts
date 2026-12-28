import { message } from "@/utils/message";
import { type MarketExpert } from "@/api/modules/expertMarket";
import { type PublishedExpert } from "@/api/modules/publishedExperts";
import { pickLocale } from "@/utils/localizedText";
import type { ExpertSummary } from "./ExpertCard";
import { type NamedFileContent } from "./expertFileGroups";
import { normalizeQuickPrompts, type QuickPrompt } from "./welcomeManifest";

export type FileContent = NamedFileContent;

export interface ExpertDetail {
  file_contents?: FileContent[];
  welcome_message?: { zh?: string; en?: string };
  quick_prompts?: QuickPrompt[];
}

export type CreateFromTemplateSource =
  | { kind: "builtin"; expert: ExpertSummary }
  | { kind: "published"; expert: PublishedExpert }
  | { kind: "market"; expert: MarketExpert };

export interface CreateFromExpertDrawerProps {
  open: boolean;
  source: CreateFromTemplateSource | null;
  lang: "zh" | "en";
  onClose: () => void;
  onCreated: (agentId: string, agentName: string) => void;
}

export function sourceTitle(
  source: CreateFromTemplateSource,
  lang: "zh" | "en",
): string {
  if (source.kind === "builtin") {
    return pickLocale(source.expert.label, lang) || source.expert.id;
  }
  if (source.kind === "published") {
    return source.expert.name;
  }
  return pickLocale(source.expert.label, lang) || source.expert.slug;
}

export function sourceDefaults(
  source: CreateFromTemplateSource,
  lang: "zh" | "en",
): {
  name: string;
  description: string;
  color: string | null;
  welcome_message: string;
} {
  if (source.kind === "builtin") {
    return {
      name: pickLocale(source.expert.label, lang) || source.expert.id,
      description: pickLocale(source.expert.description, lang),
      color: source.expert.color ?? null,
      welcome_message: pickLocale(source.expert.welcome_message, lang),
    };
  }
  if (source.kind === "published") {
    return {
      name: source.expert.name,
      description: source.expert.description,
      color: source.expert.color ?? null,
      welcome_message: pickLocale(source.expert.welcome_message, lang),
    };
  }
  return {
    name: pickLocale(source.expert.label, lang) || source.expert.slug,
    description: pickLocale(source.expert.description, lang),
    color: source.expert.color ?? null,
    welcome_message: "",
  };
}

export function warnComposerPartial(
  body: { hub_skill_errors?: string[]; copy_skill_errors?: string[] },
  t: (key: string, opts?: Record<string, string>) => string,
) {
  if (body.hub_skill_errors?.length) {
    message.warning(
      t("experts.hubSkillsPartial", {
        names: body.hub_skill_errors.join(", "),
      }),
    );
  }
  if (body.copy_skill_errors?.length) {
    message.warning(
      t("experts.copySkillsPartial", {
        names: body.copy_skill_errors.join(", "),
      }),
    );
  }
}

export function sourceQuickPrompts(
  source: CreateFromTemplateSource,
): QuickPrompt[] {
  return normalizeQuickPrompts(source.expert.quick_prompts);
}

export function sourceIcon(source: CreateFromTemplateSource | null): {
  iconUrl: string | null;
  iconName: string | null;
} {
  if (!source) return { iconUrl: null, iconName: null };
  if (source.kind === "builtin") {
    return {
      iconUrl: source.expert.icon_url ?? null,
      iconName: source.expert.icon_name ?? null,
    };
  }
  if (source.kind === "published") {
    return {
      iconUrl: source.expert.icon_url ?? null,
      iconName: source.expert.icon_name,
    };
  }
  return {
    iconUrl: source.expert.icon_url ?? null,
    iconName: source.expert.icon_name ?? null,
  };
}
