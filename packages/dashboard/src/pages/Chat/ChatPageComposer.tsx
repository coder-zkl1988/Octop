import ChatInput from "./components/ChatInput";
import WorkspaceChip from "./components/WorkspaceChip";
import ProjectChip from "./projects/ProjectChip";
import { isDraftExecutionThread } from "./localExecution";

export function ChatPageComposer({ outer }: { outer: Record<string, any> }) {
  return (
    <ChatInput
      ref={outer.chatInputRef}
      workspaceChip={
        !outer.resolvedAgentId ||
        outer.isManagedChat ? null : outer.enterpriseShell &&
          !outer.activeAgent?.bridge ? (
          // Tabby files conversations into groups (WorkBuddy "分组").
          <ProjectChip
            agentId={outer.resolvedAgentId}
            threadId={
              isDraftExecutionThread(outer.activeThreadId)
                ? null
                : outer.activeThreadId
            }
            projectId={outer.composerSession?.projectId ?? null}
            owned={outer.composerSession?.owned !== false}
          />
        ) : !outer.isTeamChat ? (
          <WorkspaceChip
            agentId={outer.resolvedAgentId}
            threadId={outer.activeThreadId}
            bridge={Boolean(outer.activeAgent?.bridge)}
            hitlPolicy={outer.hitlPolicy ?? { mode: "ask" }}
            // Tabby shows approval as its own chip beside this one.
            onHitlPolicyChange={
              outer.hitlEnabled && !outer.enterpriseShell
                ? outer.handleComposerHitlPolicyChange
                : undefined
            }
            hitlDisabled={outer.composerSession?.owned === false}
          />
        ) : null
      }
      onSend={outer.wrappedHandleSend}
      onQueue={outer.enqueueUnlessSharedBusy}
      queuedItems={outer.displayQueuedItems}
      onRemoveQueued={outer.removeQueued}
      onReclaimQueued={outer.reclaimQueued}
      onSteerQueued={outer.handleSteerQueued}
      onCancel={outer.cancelStream}
      onNewChat={outer.handleNewChat}
      isStreaming={outer.isStreaming}
      holdSend={outer.membersStillTalking}
      isTeam={outer.isTeamChat}
      disabled={
        !outer.agentChatReady ||
        outer.noAgents ||
        outer.memoryMaintBlocking ||
        outer.scheduledLocksInput ||
        (!outer.isManagedChat &&
          (!outer.modelsReady || outer.availableModels.length === 0))
      }
      initialText={outer.prefillInputRef.current}
      onComposerCleared={() => {
        outer.prefillInputRef.current = "";
      }}
      availableModels={outer.availableModels}
      selectedModel={outer.selectedModel}
      onModelChange={outer.setSelectedModel}
      reasoningMode={outer.reasoningMode}
      reasoningEffort={outer.reasoningEffort}
      modelReasoning={outer.modelReasoning}
      onModelReasoningChange={outer.setModelReasoning}
      onReasoningChange={outer.handleReasoningChange}
      conversationMode={outer.conversationMode}
      onConversationModeChange={outer.handleConversationModeChange}
      sessionModes={outer.sessionModes}
      sessionMode={outer.sessionMode}
      onSessionModeChange={outer.handleSessionModeChange}
      hitlPolicy={outer.hitlPolicy}
      onHitlPolicyChange={
        outer.hitlEnabled || outer.isManagedChat
          ? outer.handleComposerHitlPolicyChange
          : undefined
      }
      lockThreadSettings={outer.composerSession?.owned === false}
      availableConnectors={outer.isTeamChat ? undefined : outer.chatConnectors}
      selectedConnectors={outer.isTeamChat ? [] : outer.selectedConnectors}
      onConnectorsChange={
        outer.isTeamChat ? undefined : outer.handleConnectorsChange
      }
      availableKnowledgeBases={
        outer.isTeamChat ? undefined : outer.chatKnowledgeBases
      }
      selectedKnowledgeBaseIds={
        outer.isTeamChat ? [] : outer.selectedKnowledgeBaseIds
      }
      onKnowledgeBaseIdsChange={
        outer.isTeamChat ? undefined : outer.handleKnowledgeBaseIdsChange
      }
      availableSkills={outer.isTeamChat ? undefined : outer.chatSkills}
      availableAgents={outer.chatAgentOptions}
      availableExperts={
        outer.isTeamChat
          ? outer.teamExpertOptions
          : outer.chatAgentOptionsPickable
      }
      availableSubagents={outer.isTeamChat ? undefined : outer.chatSubagents}
      agentId={outer.resolvedAgentId}
      threadId={outer.activeThreadId}
      managed={outer.isManagedChat}
      defaultModel={outer.activeAgent?.default_model ?? null}
      contextUsedTokens={outer.contextUsedTokens}
      contextMaxTokens={outer.contextMaxTokens}
      decisionSaved={outer.decisionSaved}
      showPeekingMascot={
        outer.enterpriseShell &&
        outer.showWelcome &&
        !outer.isStreaming &&
        outer.liveSpeakers.length === 0
      }
    />
  );
}
