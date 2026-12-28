import { forwardRef } from "react";
import {
  type ChatInputHandle,
  type ChatInputProps,
  useChatInput,
} from "./useChatInput";
import { useChatInputSubmit } from "./useChatInputSubmit";
import { ChatInputBody } from "./ChatInputBody";

export type { ChatInputHandle } from "./useChatInput";
const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(
  function ChatInput(props, ref) {
    const state = useChatInput(props, ref);
    const submit = useChatInputSubmit(state);
    return <ChatInputBody state={state} submit={submit} />;
  },
);
export default ChatInput;
