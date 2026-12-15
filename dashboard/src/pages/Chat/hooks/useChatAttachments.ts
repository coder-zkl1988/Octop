import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { uploadFile } from "../../../api/modules/upload";
import { agentAttachmentAccessUrl } from "../../../utils/toolMediaBlocks";
import type { ChatAttachment } from "./useChat";
import { message as antMessage } from "@/utils/antdMessage";
import { apiErrorMessage } from "../../../utils/apiError";

import { inferAttachmentKind } from "../utils/chatAttachments";
import {
  DESKTOP_FILE_DROP_EVENT,
  filesFromDesktopDrop,
  type DesktopFileDropDetail,
} from "../../../utils/desktopFileDrop";
import {
  dragHasFiles,
  filesFromSnapshot,
  MAX_CHAT_UPLOAD_FILES,
  snapshotDroppedEntries,
  type CollectedDrop,
} from "../utils/droppedFiles";
import { useServerUploadLimit } from "../../../hooks/useServerUploadLimit";

export function useChatAttachments(agentId: string | null | undefined) {
  const { t } = useTranslation();
  const { maxUploadBytes, maxUploadMb } = useServerUploadLimit();
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  // A drop can still be enumerating files when another upload starts.
  // Replacing the draft invalidates both stages, including results still in flight.
  const pending = useRef({ batches: 0, total: 0, done: 0 });
  const [progress, setProgress] = useState({ ...pending.current });
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const processFiles = useCallback(
    async (files: FileList | File[] | Promise<CollectedDrop>) => {
      const batch = pending.current;
      const update = () => {
        if (pending.current === batch) setProgress({ ...batch });
      };
      batch.batches++;
      update();
      try {
        let incoming: File[];
        let truncated = false;
        if (files instanceof Promise) {
          const collected = await files;
          if (batch !== pending.current) return;
          incoming = collected.files;
          truncated = collected.truncated;
          if (!incoming.length) {
            antMessage.warning(t("upload.emptyDrop", "No files to upload"));
            return;
          }
        } else {
          incoming = Array.from(files);
        }
        const capped =
          incoming.length > MAX_CHAT_UPLOAD_FILES
            ? incoming.slice(0, MAX_CHAT_UPLOAD_FILES)
            : incoming;
        if (truncated || incoming.length > MAX_CHAT_UPLOAD_FILES) {
          antMessage.warning(
            t(
              "upload.tooMany",
              "Only the first {{max}} files can be uploaded at once",
              { max: MAX_CHAT_UPLOAD_FILES },
            ),
          );
        }
        const fileArr = capped.filter((f) => {
          if (f.size > maxUploadBytes) {
            antMessage.error(
              t(
                "upload.tooLarge",
                "File too large (max {{maxMb}}MB): {{name}}",
                {
                  name: f.name,
                  maxMb: maxUploadMb,
                },
              ),
            );
            return false;
          }
          return true;
        });

        if (fileArr.length === 0) return;

        if (!agentId) {
          antMessage.error(t("upload.failed", "Upload failed"));
          return;
        }

        batch.total += fileArr.length;
        update();
        const results = await Promise.allSettled(
          fileArr.map(async (file) => {
            const res = await uploadFile(agentId, file).finally(() => {
              batch.done++;
              update();
            });
            const workspacePath = res.path || res.workspace_path;
            const previewUrl =
              res.access_url ||
              res.url ||
              (workspacePath
                ? agentAttachmentAccessUrl(
                    agentId,
                    workspacePath,
                    res.media_type,
                  )
                : "");
            return {
              url: previewUrl,
              filename: res.filename,
              mediaType: res.media_type,
              workspacePath,
              kind: inferAttachmentKind(file, res.media_type),
            } satisfies ChatAttachment;
          }),
        );
        if (pending.current !== batch) return;
        const completed = results.flatMap((result) =>
          result.status === "fulfilled" ? [result.value] : [],
        );
        if (completed.length) setAttachments((prev) => [...prev, ...completed]);
        const failed = results.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
      } catch (err: unknown) {
        if (batch !== pending.current) return;
        antMessage.error(
          apiErrorMessage(err, t("upload.failed", "Upload failed"), t),
        );
      } finally {
        batch.batches--;
        if (!batch.batches) {
          batch.total = 0;
          batch.done = 0;
        }
        update();
      }
    },
    [agentId, maxUploadBytes, maxUploadMb, t],
  );

  const handleFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFolderSelect = useCallback(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute("webkitdirectory", "");
    input.click();
  }, []);

  const handleFileChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        void processFiles(e.target.files);
      }
      e.target.value = "";
    },
    [processFiles],
  );

  const removeAttachment = useCallback((index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const restoreAttachments = useCallback((next: ChatAttachment[]) => {
    pending.current = { batches: 0, total: 0, done: 0 };
    setProgress({ ...pending.current });
    setAttachments(next.map((a) => ({ ...a })));
  }, []);
  const clearAttachments = useCallback(
    () => restoreAttachments([]),
    [restoreAttachments],
  );

  const handlePaste = useCallback(
    (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === "file") {
          const file = item.getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void processFiles(pastedFiles);
      }
    },
    [processFiles],
  );

  const handleDragEnter = useCallback((e: DragEvent) => {
    if (!dragHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  }, []);

  const handleDragOver = useCallback((e: DragEvent) => {
    if (!dragHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    setDragOver(true);
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent) => {
      const snapshot = snapshotDroppedEntries(e.dataTransfer);
      if (!snapshot.hadFileItems) return;
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      return processFiles(filesFromSnapshot(snapshot));
    },
    [processFiles],
  );

  useEffect(() => {
    const onDesktopDrop = (event: Event) => {
      const detail = (event as CustomEvent<DesktopFileDropDetail>).detail;
      setDragOver(false);
      void processFiles(
        filesFromDesktopDrop(detail).then((files) => ({
          files,
          truncated: Boolean(detail?.truncated),
        })),
      );
    };
    window.addEventListener(DESKTOP_FILE_DROP_EVENT, onDesktopDrop);
    return () =>
      window.removeEventListener(DESKTOP_FILE_DROP_EVENT, onDesktopDrop);
  }, [processFiles]);

  return {
    attachments,
    uploading: progress.batches > 0,
    uploadProgress: progress,
    dragOver,
    fileInputRef,
    folderInputRef,
    processFiles,
    handleFileSelect,
    handleFolderSelect,
    handleFileChange,
    removeAttachment,
    clearAttachments,
    restoreAttachments,
    handlePaste,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  };
}
