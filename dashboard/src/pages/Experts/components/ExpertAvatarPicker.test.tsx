import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ExpertAvatarPicker from "./ExpertAvatarPicker";
import groups from "./catExpressions.json";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../../Chat/components/ExpertAgentAvatar", () => ({
  default: ({ iconUrl }: { iconUrl: string }) => (
    <img alt="preview" src={iconUrl} />
  ),
}));

describe("Expert portraits", () => {
  it("offers every expression and can restore the original cat after switching", () => {
    const choose = vi.fn();
    const templateId = "agency-marketing-xiaohongshu-operator";
    render(
      <ExpertAvatarPicker
        templateId={templateId}
        iconUrl={"/experts/avatars/" + templateId + ".webp"}
        onPick={vi.fn()}
        onSelectPreset={choose}
      />,
    );
    const open = screen.getByRole("button", {
      name: "experts.avatarChoosePreset",
    });
    fireEvent.click(open);
    const filters = within(
      screen.getByRole("group", { name: "experts.catExpressions.label" }),
    );
    expect(filters.getAllByRole("button")).toHaveLength(
      Object.keys(groups).length + 1,
    );
    expect(
      screen.getByRole("button", { name: "experts.catExpressions.original" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(
      filters.getByRole("button", { name: "experts.catExpressions.wink" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "experts.catExpressions.wink 1" }),
    );
    expect(choose).toHaveBeenCalledWith(groups.wink[0]);
    fireEvent.click(open);
    fireEvent.click(
      screen.getByRole("button", { name: "experts.catExpressions.original" }),
    );
    expect(choose).toHaveBeenLastCalledWith(templateId);
  });
});
