import {
  type ChatInputActionsRowProps,
  useChatInputActions,
} from "./useChatInputActions";
import { useChatModelMenus } from "./useChatModelMenus";
import { buildChatInputMenus } from "./buildChatInputMenus";
import { ChatInputActionsBar } from "./ChatInputActionsBar";

export type { CompactPickerKey } from "./useChatInputActions";
export default function ChatInputActionsRow(props: ChatInputActionsRowProps) {
  const actions = useChatInputActions(props);
  const model = useChatModelMenus(actions);
  const menus = buildChatInputMenus(actions, model);
  return <ChatInputActionsBar actions={actions} model={model} menus={menus} />;
}
