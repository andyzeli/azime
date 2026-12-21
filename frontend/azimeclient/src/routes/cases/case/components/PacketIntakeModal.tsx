import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FileStack,
  Loader2,
  RefreshCw,
  RotateCw,
  Scissors,
  SkipForward,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  caseProvidersQueryOptions,
  completeRecordUpload,
  createRecordUpload,
} from "../../queries";
import {
  buildAutoRecordName,
  buildCompleteUploadPayload,
  buildContiguousRange,
  buildSliceFileName,
  clampPage,
  documentTypeOptions,
  emptyFormFields,
  eventDateLabel,
  findNextUnhandledPage,
  formatPageSelectionLabel,
  isContiguousSelection,
  metadataIsComplete,
  resolveDocumentTypeShortcut,
  togglePageInSelection,
  type PacketPageStatus,
  type UploadDocumentType,
  type UploadFormFields,
} from "./packetIntakeLogic";
import {
  loadPacketPdf,
  renderPdfPageToCanvas,
  slicePacketPages,
  type LoadedPacketPdf,
} from "./packetPdf";
import { ChooseOrCreateProviderForm, inputClassName } from "./UploadButton";

import type { CaseProviderDto } from "@azime/contracts";

const MAX_SLICE_BYTES = 8 * 1024 * 1024;
const EMPTY_PROVIDERS: CaseProviderDto[] = [];

type UploadJob = {
  id: string;
  pages: number[];
  rotations: Record<number, number>;
  recordName: string;
  fileName: string;
  eventDate: string;
  documentType: UploadDocumentType;
  fields: UploadFormFields;
  status: "uploading" | "done" | "error";
  errorMessage?: string;
};

function PacketThumbnail({
  pdfjsDoc,
  pageNumber,
  rotation,
  status,
  uploadedLabel,
  selectionRole,
  isFocused,
  onClick,
}: {
  pdfjsDoc: PDFDocumentProxy;
  pageNumber: number;
  rotation: number;
  status: PacketPageStatus;
  uploadedLabel?: string;
  selectionRole: "single" | "start" | "end" | "middle" | null;
  isFocused: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const containerRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible || !canvasRef.current) return;
    const controller = new AbortController();
    void renderPdfPageToCanvas({
      pdfjsDoc,
      pageNumber,
      canvas: canvasRef.current,
      targetWidth: 112,
      rotation,
      signal: controller.signal,
    }).catch((error) => {
      console.error(`Thumbnail render failed for page ${pageNumber}:`, error);
    });
    return () => controller.abort();
  }, [isVisible, pdfjsDoc, pageNumber, rotation]);

  useEffect(() => {
    if (isFocused) {
      containerRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [isFocused]);

  const isSelected = selectionRole !== null;

  let badge: React.ReactNode = null;
  if (selectionRole === "single") {
    badge = (
      <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
        1 pg
      </span>
    );
  } else if (selectionRole === "start") {
    badge = (
      <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
        Start
      </span>
    );
  } else if (selectionRole === "end") {
    badge = (
      <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
        End
      </span>
    );
  } else if (selectionRole === "middle") {
    badge = (
      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
        •••
      </span>
    );
  } else if (status === "uploaded") {
    badge = (
      <span className="inline-flex items-center rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">
        <Check className="h-3 w-3" strokeWidth={3} />
      </span>
    );
  } else if (status === "skipped") {
    badge = (
      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
        Skip
      </span>
    );
  }

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={onClick}
      title={
        uploadedLabel
          ? `Page ${pageNumber} — Uploaded: ${uploadedLabel}`
          : `Page ${pageNumber}`
      }
      className={[
        "group flex w-full flex-col items-center rounded-lg border-2 p-1.5 text-left transition-colors",
        isSelected
          ? "border-blue-600 bg-blue-50/80"
          : status === "uploaded"
            ? "border-green-300 bg-green-50/40 opacity-80 hover:opacity-100"
            : status === "skipped"
              ? "border-dashed border-slate-300 bg-slate-100/80 opacity-55 hover:opacity-90"
              : "border-slate-200 bg-white hover:border-slate-400",
        isFocused ? "ring-2 ring-blue-500/40" : "",
      ].join(" ")}
    >
      <div className="flex min-h-[138px] w-full items-center justify-center overflow-hidden rounded border border-slate-200 bg-white">
        {isVisible ? (
          <canvas ref={canvasRef} className="block max-w-full" />
        ) : (
          <span className="text-[11px] text-slate-400">p. {pageNumber}</span>
        )}
      </div>
      <div className="mt-1.5 flex w-full items-center justify-between gap-1 px-0.5">
        <span className="text-[11px] font-semibold tabular-nums text-slate-700">
          p. {pageNumber}
        </span>
        {badge}
      </div>
    </button>
  );
}

export function PacketIntakeModal({
  caseId,
  open,
  onOpenChange,
}: {
  caseId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const providersQuery = useQuery(caseProvidersQueryOptions(caseId));
  const providers = providersQuery.data ?? EMPTY_PROVIDERS;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewerContainerRef = useRef<HTMLDivElement>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const docTypeSelectRef = useRef<HTMLSelectElement>(null);

  const [packet, setPacket] = useState<LoadedPacketPdf | null>(null);
  const packetRef = useRef<LoadedPacketPdf | null>(null);
  const [isLoadingPacket, setIsLoadingPacket] = useState(false);
  const [packetError, setPacketError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [focusedPage, setFocusedPage] = useState(1);
  const [anchorPage, setAnchorPage] = useState(1);
  const [selectedPages, setSelectedPages] = useState<number[]>([1]);
  const [pageStatuses, setPageStatuses] = useState<
    Record<number, PacketPageStatus>
  >({});
  const [uploadedLabels, setUploadedLabels] = useState<Record<number, string>>(
    {},
  );
  const [rotations, setRotations] = useState<Record<number, number>>({});
  const [zoom, setZoom] = useState(1);
  const [viewerWidth, setViewerWidth] = useState(640);
  const [isRenderingMain, setIsRenderingMain] = useState(false);

  const [documentType, setDocumentType] = useState<UploadDocumentType | "">("");
  const [eventDate, setEventDate] = useState("");
  const [fields, setFields] = useState<UploadFormFields>(emptyFormFields);
  const [customName, setCustomName] = useState<string | null>(null);
  const [keepTypeAndProvider, setKeepTypeAndProvider] = useState(false);
  const [recentProviderIds, setRecentProviderIds] = useState<string[]>([]);
  const [uploadJobs, setUploadJobs] = useState<UploadJob[]>([]);

  const replacePacket = useCallback((next: LoadedPacketPdf | null) => {
    const previous = packetRef.current;
    packetRef.current = next;
    setPacket(next);
    if (previous && previous !== next) {
      void previous.destroy();
    }
  }, []);

  const focusViewer = useCallback(() => {
    viewerContainerRef.current?.focus({ preventScroll: true });
  }, []);

  const focusDocumentType = useCallback(() => {
    docTypeSelectRef.current?.focus();
  }, []);

  const resetSession = useCallback(() => {
    replacePacket(null);
    setPacketError(null);
    setFocusedPage(1);
    setAnchorPage(1);
    setSelectedPages([1]);
    setPageStatuses({});
    setUploadedLabels({});
    setRotations({});
    setZoom(1);
    setDocumentType("");
    setEventDate("");
    setFields(emptyFormFields);
    setCustomName(null);
    setUploadJobs([]);
  }, [replacePacket]);

  // Clean up PDF.js worker resources on unmount.
  useEffect(() => {
    return () => {
      const current = packetRef.current;
      packetRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, []);

  // Track center viewer width so "Fit" zoom fills the available pane cleanly.
  useEffect(() => {
    const el = viewerContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const nextWidth = Math.max(320, el.clientWidth - 48);
      setViewerWidth(nextWidth);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [packet]);

  // Render active page in center canvas.
  useEffect(() => {
    if (!packet || !mainCanvasRef.current) return;
    const controller = new AbortController();
    const targetWidth = Math.min(1100, Math.max(320, viewerWidth)) * zoom;
    const rotation = rotations[focusedPage] ?? 0;

    setIsRenderingMain(true);
    void renderPdfPageToCanvas({
      pdfjsDoc: packet.pdfjsDoc,
      pageNumber: focusedPage,
      canvas: mainCanvasRef.current,
      targetWidth,
      rotation,
      signal: controller.signal,
    })
      .catch((error) => {
        console.error(`Page render failed for page ${focusedPage}:`, error);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsRenderingMain(false);
        }
      });

    return () => controller.abort();
  }, [packet, focusedPage, zoom, viewerWidth, rotations]);

  const handleLoadFile = async (file: File) => {
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setPacketError("Please choose a PDF file.");
      return;
    }

    setIsLoadingPacket(true);
    setPacketError(null);

    try {
      const loaded = await loadPacketPdf(file);
      replacePacket(loaded);
      setFocusedPage(1);
      setAnchorPage(1);
      setSelectedPages([1]);
      setPageStatuses({});
      setUploadedLabels({});
      setRotations({});
      setZoom(1);
      setUploadJobs([]);
      } catch (error) {
      console.error("Failed to open packet PDF:", error);
      setPacketError(
        error instanceof Error
          ? `Could not open PDF: ${error.message}`
          : "Could not open PDF.",
      );
    } finally {
      setIsLoadingPacket(false);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleLoadFile(file);
    }
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleLoadFile(file);
    }
  };

  const updateField = <Key extends keyof UploadFormFields>(
    key: Key,
    value: UploadFormFields[Key],
  ) => {
    setFields((current) => ({ ...current, [key]: value }));
  };

  const autoRecordName = useMemo(
    () =>
      buildAutoRecordName({
        documentType,
        eventDate,
        fields,
        providers,
        pages: selectedPages,
      }),
    [documentType, eventDate, fields, providers, selectedPages],
  );

  const effectiveRecordName = customName !== null ? customName : autoRecordName;

  const formIsComplete = Boolean(
    packet &&
      selectedPages.length > 0 &&
      eventDate &&
      effectiveRecordName.trim() &&
      metadataIsComplete(documentType, fields),
  );

  const inFlightCount = uploadJobs.filter(
    (job) => job.status === "uploading",
  ).length;
  const completedJobCount = uploadJobs.filter(
    (job) => job.status === "done",
  ).length;
  const failedJobCount = uploadJobs.filter(
    (job) => job.status === "error",
  ).length;

  const { uploadedPageCount, skippedPageCount } = useMemo(() => {
    let uploaded = 0;
    let skipped = 0;
    Object.values(pageStatuses).forEach((status) => {
      if (status === "uploaded") uploaded += 1;
      else if (status === "skipped") skipped += 1;
    });
    return { uploadedPageCount: uploaded, skippedPageCount: skipped };
  }, [pageStatuses]);

  const handledPageCount = uploadedPageCount + skippedPageCount;

  const selectionIsContiguous = isContiguousSelection(selectedPages);
  const selectionStart = selectedPages[0] ?? 1;
  const selectionEnd = selectedPages[selectedPages.length - 1] ?? 1;

  const hasAlreadyUploadedInSelection = selectedPages.some(
    (page) => pageStatuses[page] === "uploaded",
  );

  const recentProviders = useMemo(() => {
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    const ordered = recentProviderIds
      .map((id) => byId.get(id))
      .filter((provider): provider is NonNullable<typeof provider> =>
        Boolean(provider),
      );
    for (const provider of providers) {
      if (ordered.length >= 4) break;
      if (!ordered.some((item) => item.id === provider.id)) {
        ordered.push(provider);
      }
    }
    return ordered;
  }, [providers, recentProviderIds]);

  const runUploadJob = useCallback(
    async (job: UploadJob, sourceBytes: Uint8Array) => {
      try {
        const slicedFile = await slicePacketPages({
          sourceBytes,
          pageNumbers: job.pages,
          rotations: job.rotations,
          fileName: job.fileName,
        });

        if (slicedFile.size > MAX_SLICE_BYTES) {
          throw new Error(
            `Sliced PDF is ${(slicedFile.size / (1024 * 1024)).toFixed(1)} MB (8 MB max). Split into smaller slices.`,
          );
        }

        const { objectKey, uploadUrl } = await createRecordUpload({
          caseId,
          fileName: slicedFile.name,
          contentType: "application/pdf",
        });

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          body: slicedFile,
        });

        if (!uploadResponse.ok) {
          throw new Error("Upload to storage failed");
        }

        await completeRecordUpload(
          buildCompleteUploadPayload({
            caseId,
            objectKey,
            name: job.recordName,
            eventDate: job.eventDate,
            documentType: job.documentType,
            fields: job.fields,
          }),
        );

        setUploadJobs((current) =>
          current.map((item) =>
            item.id === job.id ? { ...item, status: "done" } : item,
          ),
        );

        void queryClient.invalidateQueries({
          queryKey: ["records", { caseId: String(caseId) }],
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Upload failed";
        setUploadJobs((current) =>
          current.map((item) =>
            item.id === job.id
              ? { ...item, status: "error", errorMessage: message }
              : item,
          ),
        );
        // Release page status so failed pages aren't falsely marked done.
        setPageStatuses((current) => {
          const next = { ...current };
          for (const page of job.pages) {
            if (next[page] === "uploaded") {
              next[page] = "unassigned";
            }
          }
          return next;
        });
      }
    },
    [caseId, queryClient],
  );

  const handleSliceAndUpload = useCallback(() => {
    if (!packet || !documentType || !formIsComplete) return;

    const pagesToUpload = [...selectedPages].sort((a, b) => a - b);
    const recordName = effectiveRecordName.trim();
    const fileName = buildSliceFileName({
      documentType,
      eventDate,
      fields,
      providers,
      pages: pagesToUpload,
    });

    const job: UploadJob = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      pages: pagesToUpload,
      rotations: { ...rotations },
      recordName,
      fileName,
      eventDate,
      documentType,
      fields: { ...fields },
      status: "uploading",
    };

    setUploadJobs((current) => [job, ...current]);

    if (fields.providerId) {
      setRecentProviderIds((current) => [
        fields.providerId,
        ...current.filter((id) => id !== fields.providerId),
      ]);
    }

    const nextStatuses: Record<number, PacketPageStatus> = { ...pageStatuses };
    const nextLabels: Record<number, string> = { ...uploadedLabels };
    for (const page of pagesToUpload) {
      nextStatuses[page] = "uploaded";
      nextLabels[page] = recordName;
    }
    setPageStatuses(nextStatuses);
    setUploadedLabels(nextLabels);

    // Advance immediately to the next unhandled page while uploading in background.
    const maxUploaded = pagesToUpload[pagesToUpload.length - 1];
    const nextPage = findNextUnhandledPage(
      nextStatuses,
      maxUploaded,
      packet.pageCount,
    );
    if (nextPage !== null) {
      setFocusedPage(nextPage);
      setAnchorPage(nextPage);
      setSelectedPages([nextPage]);
    }

    // Clear date & custom name so the next doc never inherits stale dates.
    setEventDate("");
    setCustomName(null);
    if (!keepTypeAndProvider) {
      setDocumentType("");
      setFields(emptyFormFields);
    } else if (
      documentType === "imaging_report" ||
      documentType === "legal_summary"
    ) {
      setFields(emptyFormFields);
    }

    focusViewer();
    void runUploadJob(job, packet.sourceBytes);
  }, [
    packet,
    documentType,
    formIsComplete,
    selectedPages,
    effectiveRecordName,
    eventDate,
    fields,
    providers,
    rotations,
    pageStatuses,
    uploadedLabels,
    keepTypeAndProvider,
    focusViewer,
    runUploadJob,
  ]);

  const handleRetryJob = (job: UploadJob) => {
    if (!packet) return;
    const retrying: UploadJob = {
      ...job,
      status: "uploading",
      errorMessage: undefined,
    };
    setUploadJobs((current) =>
      current.map((item) => (item.id === job.id ? retrying : item)),
    );
    setPageStatuses((current) => {
      const next = { ...current };
      for (const page of job.pages) {
        next[page] = "uploaded";
      }
      return next;
    });
    void runUploadJob(retrying, packet.sourceBytes);
  };

  const handleSetStartHere = useCallback(() => {
    if (!packet) return;
    setAnchorPage(focusedPage);
    const currentEnd = selectedPages[selectedPages.length - 1] ?? focusedPage;
    if (currentEnd >= focusedPage) {
      setSelectedPages(
        buildContiguousRange(focusedPage, currentEnd, packet.pageCount),
      );
    } else {
      setSelectedPages([focusedPage]);
    }
  }, [packet, focusedPage, selectedPages]);

  const handleSetEndHere = useCallback(() => {
    if (!packet) return;
    const start = Math.min(anchorPage, focusedPage);
    const end = Math.max(anchorPage, focusedPage);
    setSelectedPages(buildContiguousRange(start, end, packet.pageCount));
  }, [packet, anchorPage, focusedPage]);

  const handleTogglePageInSlice = useCallback(() => {
    if (!packet) return;
    setSelectedPages((current) =>
      togglePageInSelection(current, focusedPage, packet.pageCount),
    );
  }, [packet, focusedPage]);

  const handleToggleSkipPage = useCallback(() => {
    if (!packet) return;
    const currentStatus = pageStatuses[focusedPage] ?? "unassigned";
    const nextStatus: PacketPageStatus =
      currentStatus === "skipped" ? "unassigned" : "skipped";
    const nextStatuses: Record<number, PacketPageStatus> = {
      ...pageStatuses,
      [focusedPage]: nextStatus,
    };
    setPageStatuses(nextStatuses);

    if (nextStatus === "skipped") {
      const remainingSelection = selectedPages.filter(
        (page) => page !== focusedPage,
      );
      const nextPage = findNextUnhandledPage(
        nextStatuses,
        focusedPage,
        packet.pageCount,
      );
      if (remainingSelection.length > 0) {
        setSelectedPages(remainingSelection);
        if (nextPage !== null) {
          setFocusedPage(nextPage);
        }
      } else if (nextPage !== null) {
        setFocusedPage(nextPage);
        setAnchorPage(nextPage);
        setSelectedPages([nextPage]);
      }
    }
  }, [packet, pageStatuses, focusedPage, selectedPages]);

  const handleRotatePage = useCallback(() => {
    setRotations((current) => ({
      ...current,
      [focusedPage]: ((current[focusedPage] ?? 0) + 90) % 360,
    }));
  }, [focusedPage]);

  const handleStartNumberChange = (raw: string) => {
    if (!packet) return;
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) return;
    const nextStart = clampPage(parsed, packet.pageCount);
    const nextEnd = Math.max(nextStart, selectionEnd);
    setAnchorPage(nextStart);
    setFocusedPage(nextStart);
    setSelectedPages(buildContiguousRange(nextStart, nextEnd, packet.pageCount));
  };

  const handleEndNumberChange = (raw: string) => {
    if (!packet) return;
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) return;
    const nextEnd = clampPage(parsed, packet.pageCount);
    const nextStart = Math.min(selectionStart, nextEnd);
    setFocusedPage(nextEnd);
    setSelectedPages(buildContiguousRange(nextStart, nextEnd, packet.pageCount));
  };

  // Keyboard shortcuts when the workbench is open with a loaded packet.
  useEffect(() => {
    if (!open || !packet) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditingField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        if (formIsComplete) {
          event.preventDefault();
          handleSliceAndUpload();
        }
        return;
      }

      if (isEditingField || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        setFocusedPage((page) => clampPage(page - 1, packet.pageCount));
        focusViewer();
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        setFocusedPage((page) => clampPage(page + 1, packet.pageCount));
        focusViewer();
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        handleSetStartHere();
        focusViewer();
      } else if (event.key.toLowerCase() === "e") {
        event.preventDefault();
        handleSetEndHere();
        focusViewer();
      } else if (event.key.toLowerCase() === "a") {
        event.preventDefault();
        handleTogglePageInSlice();
        focusViewer();
      } else if (event.key.toLowerCase() === "d") {
        event.preventDefault();
        focusDocumentType();
      } else if (event.key === "Enter" && !(target instanceof HTMLButtonElement)) {
        event.preventDefault();
        focusDocumentType();
      } else if (event.key.toLowerCase() === "x") {
        event.preventDefault();
        handleToggleSkipPage();
        focusViewer();
      } else if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        handleRotatePage();
        focusViewer();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    open,
    packet,
    formIsComplete,
    handleSliceAndUpload,
    handleSetStartHere,
    handleSetEndHere,
    handleTogglePageInSlice,
    handleToggleSkipPage,
    handleRotatePage,
    focusViewer,
    focusDocumentType,
  ]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && inFlightCount > 0) {
      const confirmed = window.confirm(
        `${inFlightCount} slice upload${inFlightCount === 1 ? " is" : "s are"} still in progress. Close anyway?`,
      );
      if (!confirmed) return;
    }
    if (!nextOpen) {
      resetSession();
    }
    onOpenChange(nextOpen);
  };

  const isFocusedInSelection = selectedPages.includes(focusedPage);

  const needsProvider =
    documentType === "encounter" ||
    documentType === "therapy_note" ||
    documentType === "surgery_report" ||
    documentType === "intervention_report";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(event) => {
            const active = document.activeElement;
            const isEditingField =
              active instanceof HTMLInputElement ||
              active instanceof HTMLSelectElement ||
              active instanceof HTMLTextAreaElement;
            if (packet && isEditingField) {
              event.preventDefault();
              focusViewer();
            }
          }}
          className="fixed inset-3 z-50 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl outline-none sm:inset-5"
        >
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex items-center gap-2 text-slate-900">
                <Scissors className="h-4 w-4 text-blue-600" />
                <DialogPrimitive.Title className="text-sm font-semibold">
                  Packet Intake Workbench
                </DialogPrimitive.Title>
              </div>
              <DialogPrimitive.Description className="sr-only">
                Split a multi-document PDF packet into individual case records
                and upload them with metadata.
              </DialogPrimitive.Description>
              {packet ? (
                <>
                  <span className="max-w-[260px] truncate rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700">
                    {packet.fileName}
                  </span>
                  <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800 tabular-nums">
                    {handledPageCount} / {packet.pageCount} pages done
                  </span>
                  <div className="hidden h-2 w-28 overflow-hidden rounded-full bg-slate-200 sm:flex">
                    <div
                      className="h-full bg-green-500 transition-all"
                      style={{
                        width: `${(uploadedPageCount / packet.pageCount) * 100}%`,
                      }}
                    />
                    <div
                      className="h-full bg-slate-400 transition-all"
                      style={{
                        width: `${(skippedPageCount / packet.pageCount) * 100}%`,
                      }}
                    />
                  </div>
                </>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {inFlightCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Uploading {inFlightCount}…
                </span>
              ) : null}
              {completedJobCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">
                  <Check className="h-3.5 w-3.5" />
                  {completedJobCount} uploaded
                </span>
              ) : null}
              {failedJobCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {failedJobCount} failed
                </span>
              ) : null}
              {packet ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Open another PDF
                </button>
              ) : null}
              <DialogPrimitive.Close
                aria-label="Close packet workbench"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={handleFileInputChange}
          />

          {/* Body */}
          {!packet ? (
            <div className="flex flex-1 items-center justify-center bg-slate-50 p-6">
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={handleDrop}
                className={[
                  "flex w-full max-w-xl flex-col items-center rounded-xl border-2 border-dashed bg-white p-10 text-center transition-colors",
                  isDraggingFile
                    ? "border-blue-500 bg-blue-50/40"
                    : "border-slate-300",
                ].join(" ")}
              >
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                  {isLoadingPacket ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    <FileStack className="h-6 w-6" />
                  )}
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  {isLoadingPacket
                    ? "Opening packet PDF…"
                    : "Drop a medical-records packet PDF here"}
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-600">
                  Browse thumbnails, mark page ranges, tag date/provider/type,
                  and slice directly into this case without leaving the browser.
                </p>

                <button
                  type="button"
                  disabled={isLoadingPacket}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-5 inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-blue-300"
                >
                  <Upload className="h-4 w-4" />
                  Choose packet PDF
                </button>

                {packetError ? (
                  <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {packetError}
                  </p>
                ) : null}

                <div className="mt-6 grid w-full grid-cols-3 gap-2 border-t border-slate-100 pt-5 text-left text-xs text-slate-600">
                  <div className="rounded-md bg-slate-50 p-2.5">
                    <div className="font-semibold text-slate-800">
                      ←/→ · S/E · D
                    </div>
                    <div className="mt-0.5">
                      Flip pages, E to end slice, D to jump to Document type.
                    </div>
                  </div>
                  <div className="rounded-md bg-slate-50 p-2.5">
                    <div className="font-semibold text-slate-800">
                      A toggle · Shift+Click
                    </div>
                    <div className="mt-0.5">
                      Press A (or Ctrl/⌘+Click) to add/drop non-sequential pages.
                    </div>
                  </div>
                  <div className="rounded-md bg-slate-50 p-2.5">
                    <div className="font-semibold text-slate-800">
                      X skip · R rotate
                    </div>
                    <div className="mt-0.5">
                      Skip fax covers, rotate sideways scans, ⌘↵ uploads.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-[152px_minmax(0,1fr)_340px]">
              {/* Left Thumbnail Rail */}
              <aside className="flex min-h-0 flex-col border-r border-slate-200 bg-slate-100/80">
                <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <span>Pages</span>
                  <span className="tabular-nums">1–{packet.pageCount}</span>
                </div>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
                  {Array.from(
                    { length: packet.pageCount },
                    (_, index) => index + 1,
                  ).map((pageNumber) => {
                    const isSelected = selectedPages.includes(pageNumber);
                    let selectionRole:
                      | "single"
                      | "start"
                      | "end"
                      | "middle"
                      | null = null;
                    if (isSelected) {
                      if (selectedPages.length === 1) {
                        selectionRole = "single";
                      } else if (pageNumber === selectionStart) {
                        selectionRole = "start";
                      } else if (pageNumber === selectionEnd) {
                        selectionRole = "end";
                      } else {
                        selectionRole = "middle";
                      }
                    }

                    return (
                      <PacketThumbnail
                        key={pageNumber}
                        pdfjsDoc={packet.pdfjsDoc}
                        pageNumber={pageNumber}
                        rotation={rotations[pageNumber] ?? 0}
                        status={pageStatuses[pageNumber] ?? "unassigned"}
                        uploadedLabel={uploadedLabels[pageNumber]}
                        selectionRole={selectionRole}
                        isFocused={focusedPage === pageNumber}
                        onClick={(event) => {
                          setFocusedPage(pageNumber);
                          if (event.shiftKey) {
                            setSelectedPages(
                              buildContiguousRange(
                                anchorPage,
                                pageNumber,
                                packet.pageCount,
                              ),
                            );
                          } else if (event.metaKey || event.ctrlKey) {
                            setSelectedPages((current) =>
                              togglePageInSelection(
                                current,
                                pageNumber,
                                packet.pageCount,
                              ),
                            );
                          } else {
                            setAnchorPage(pageNumber);
                            setSelectedPages([pageNumber]);
                          }
                        }}
                      />
                    );
                  })}
                </div>
              </aside>

              {/* Center Page Viewer */}
              <div className="flex min-h-0 min-w-0 flex-col bg-slate-200/70">
                <div
                  ref={viewerContainerRef}
                  tabIndex={-1}
                  className="relative flex min-h-0 flex-1 items-start justify-center overflow-auto p-6 outline-none"
                >
                  <div className="relative rounded bg-white shadow-md">
                    <canvas ref={mainCanvasRef} className="block" />
                    {isRenderingMain ? (
                      <div className="pointer-events-none absolute right-2 top-2 rounded-full bg-slate-900/70 p-1.5 text-white">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Bottom Viewer Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={focusedPage <= 1}
                      onClick={() =>
                        setFocusedPage((p) => clampPage(p - 1, packet.pageCount))
                      }
                      className="rounded border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      title="Previous page (←)"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="min-w-[88px] text-center text-xs font-semibold tabular-nums text-slate-700">
                      Page {focusedPage} / {packet.pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={focusedPage >= packet.pageCount}
                      onClick={() =>
                        setFocusedPage((p) => clampPage(p + 1, packet.pageCount))
                      }
                      className="rounded border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      title="Next page (→)"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSetStartHere}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Set current page as start of slice (S)"
                    >
                      Start
                      <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">
                        S
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={handleSetEndHere}
                      className="inline-flex items-center gap-1 rounded border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      title="Extend slice to current page (E)"
                    >
                      End here
                      <kbd className="rounded bg-blue-100 px-1 font-mono text-[10px] text-blue-700">
                        E
                      </kbd>
                    </button>
                    <button
                      type="button"
                      disabled={
                        isFocusedInSelection && selectedPages.length === 1
                      }
                      onClick={handleTogglePageInSlice}
                      className={[
                        "inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium disabled:opacity-40",
                        isFocusedInSelection
                          ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                      ].join(" ")}
                      title="Add or remove current page from slice (A) — equivalent to Ctrl/⌘+Click"
                    >
                      {isFocusedInSelection ? "Drop page" : "Add page"}
                      <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">
                        A
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={focusDocumentType}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Focus Document type selector (D or Enter) — Esc returns to viewer"
                    >
                      Tag doc
                      <ArrowRight className="h-3 w-3 text-slate-400" />
                      <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">
                        D
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleSkipPage}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Mark current page as skipped junk/fax cover (X)"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      {(pageStatuses[focusedPage] ?? "unassigned") === "skipped"
                        ? "Unskip"
                        : "Skip"}
                      <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">
                        X
                      </kbd>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))
                      }
                      className="rounded border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
                      title="Zoom out"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoom(1)}
                      className="min-w-[44px] rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-medium tabular-nums text-slate-700 hover:bg-slate-50"
                      title="Reset zoom to fit"
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))
                      }
                      className="rounded border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
                      title="Zoom in"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRotatePage}
                      className="ml-1 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Rotate page 90° clockwise (R) — saved into sliced PDF"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <kbd className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">
                        R
                      </kbd>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Metadata & Upload Form */}
              <aside className="flex min-h-0 flex-col border-l border-slate-200 bg-white">
                <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4">
                  {/* Selected Slice Box */}
                  <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-blue-900">
                        Selected slice
                      </span>
                      <span className="text-xs font-medium text-blue-700 tabular-nums">
                        {selectedPages.length} page
                        {selectedPages.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    {selectionIsContiguous ? (
                      <div className="flex items-center gap-2">
                        <label className="flex flex-1 items-center gap-1.5 text-xs font-medium text-slate-700">
                          From
                          <input
                            type="number"
                            min={1}
                            max={packet.pageCount}
                            value={selectionStart}
                            onChange={(event) =>
                              handleStartNumberChange(event.target.value)
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-center text-sm font-semibold tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                          />
                        </label>
                        <label className="flex flex-1 items-center gap-1.5 text-xs font-medium text-slate-700">
                          To
                          <input
                            type="number"
                            min={1}
                            max={packet.pageCount}
                            value={selectionEnd}
                            onChange={(event) =>
                              handleEndNumberChange(event.target.value)
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-center text-sm font-semibold tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                          />
                        </label>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          {formatPageSelectionLabel(selectedPages)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPages(
                              buildContiguousRange(
                                selectionStart,
                                selectionEnd,
                                packet.pageCount,
                              ),
                            )
                          }
                          className="text-xs font-medium text-blue-700 hover:underline"
                        >
                          Fill range
                        </button>
                      </div>
                    )}

                    {hasAlreadyUploadedInSelection ? (
                      <p className="mt-2 text-[11px] font-medium text-amber-700">
                        Includes a page already uploaded in this session.
                      </p>
                    ) : null}
                  </div>

                  {/* Document Type */}
                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    <span className="flex items-center justify-between gap-2">
                      <span>Document type</span>
                      <span className="font-normal text-[10px] text-slate-400">
                        <kbd className="rounded bg-slate-100 px-1 font-mono text-slate-500">
                          D
                        </kbd>{" "}
                        focus ·{" "}
                        <kbd className="rounded bg-slate-100 px-1 font-mono text-slate-500">
                          Esc
                        </kbd>{" "}
                        viewer
                      </span>
                    </span>
                    <select
                      ref={docTypeSelectRef}
                      value={documentType}
                      onKeyDown={(event) => {
                        if (event.metaKey || event.ctrlKey || event.altKey) {
                          return;
                        }
                        const matched = resolveDocumentTypeShortcut(
                          event.key,
                          documentType,
                        );
                        if (matched) {
                          event.preventDefault();
                          if (matched !== documentType) {
                            setDocumentType(matched);
                            setFields(emptyFormFields);
                          }
                        }
                      }}
                      onChange={(event) => {
                        setDocumentType(
                          event.target.value as UploadDocumentType | "",
                        );
                        setFields(emptyFormFields);
                      }}
                      className={`${inputClassName} bg-white`}
                    >
                      <option value="">Select a document type</option>
                      {documentTypeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <span className="font-normal text-[10.5px] text-slate-400">
                      Keys: e Enc · t Therapy · i Img/Int/Inc · s Surg · w Work · l Legal · o Other
                    </span>
                  </label>

                  {/* Event Date */}
                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    {documentType ? eventDateLabel[documentType] : "Event date"}
                    <input
                      type="date"
                      value={eventDate}
                      onChange={(event) => setEventDate(event.target.value)}
                      className={inputClassName}
                    />
                  </label>

                  {/* Provider + Quick Chips */}
                  {needsProvider ? (
                    <div className="space-y-2">
                      <ChooseOrCreateProviderForm
                        caseId={caseId}
                        value={fields.providerId}
                        onChange={(providerId) =>
                          updateField("providerId", providerId)
                        }
                      />
                      {recentProviders.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {recentProviders.map((provider) => {
                            const active = fields.providerId === provider.id;
                            return (
                              <button
                                key={provider.id}
                                type="button"
                                tabIndex={-1}
                                onClick={() =>
                                  updateField("providerId", provider.id)
                                }
                                className={[
                                  "max-w-full truncate rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                                  active
                                    ? "border-blue-600 bg-blue-50 text-blue-700"
                                    : "border-slate-300 bg-slate-50 text-slate-700 hover:border-blue-400",
                                ].join(" ")}
                              >
                                {provider.name}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Imaging Report fields */}
                  {documentType === "imaging_report" ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                        Modality
                        <input
                          value={fields.modality}
                          onChange={(event) =>
                            updateField("modality", event.target.value)
                          }
                          placeholder="e.g. MRI, CT"
                          className={inputClassName}
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                        Region
                        <input
                          value={fields.region}
                          onChange={(event) =>
                            updateField("region", event.target.value)
                          }
                          placeholder="e.g. Lumbar spine"
                          className={inputClassName}
                        />
                      </label>
                    </div>
                  ) : null}

                  {/* Legal Summary fields */}
                  {documentType === "legal_summary" ? (
                    <div className="space-y-2.5">
                      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                        Author
                        <input
                          value={fields.author}
                          onChange={(event) =>
                            updateField("author", event.target.value)
                          }
                          placeholder="Optional if law firm entered"
                          className={inputClassName}
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                        Law firm
                        <input
                          value={fields.lawFirm}
                          onChange={(event) =>
                            updateField("lawFirm", event.target.value)
                          }
                          placeholder="Optional if author entered"
                          className={inputClassName}
                        />
                      </label>
                    </div>
                  ) : null}

                  {/* Record Name (Auto-generated + editable) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="packet-record-name"
                        className="text-xs font-semibold text-slate-700"
                      >
                        Record name
                      </label>
                      {customName !== null ? (
                        <button
                          type="button"
                          onClick={() => setCustomName(null)}
                          className="text-[11px] font-medium text-blue-600 hover:underline"
                        >
                          Reset to auto
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          Auto-named
                        </span>
                      )}
                    </div>
                    <input
                      id="packet-record-name"
                      value={effectiveRecordName}
                      onChange={(event) => setCustomName(event.target.value)}
                      className={inputClassName}
                    />
                  </div>

                  {/* Keep type & provider toggle */}
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={keepTypeAndProvider}
                      onChange={(event) =>
                        setKeepTypeAndProvider(event.target.checked)
                      }
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Keep document type &amp; provider for next slice
                  </label>

                  {/* Primary Action */}
                  <button
                    type="button"
                    disabled={!formIsComplete}
                    onClick={handleSliceAndUpload}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-3.5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:bg-blue-300"
                  >
                    <Scissors className="h-4 w-4" />
                    Slice &amp; Upload {formatPageSelectionLabel(selectedPages)}
                    <kbd className="rounded bg-blue-700/70 px-1.5 py-0.5 font-mono text-[10px] text-blue-100">
                      ⌘↵
                    </kbd>
                  </button>

                  {/* Upload Queue */}
                  {uploadJobs.length > 0 ? (
                    <div className="border-t border-slate-200 pt-3">
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Session uploads ({uploadJobs.length})
                      </div>
                      <div className="space-y-1.5">
                        {uploadJobs.map((job) => (
                          <div
                            key={job.id}
                            className="flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-800">
                                {job.recordName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatPageSelectionLabel(job.pages)}
                              </div>
                              {job.status === "error" && job.errorMessage ? (
                                <div className="mt-0.5 text-[11px] text-red-600">
                                  {job.errorMessage}
                                </div>
                              ) : null}
                            </div>
                            <div className="shrink-0 pt-0.5">
                              {job.status === "uploading" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                              ) : job.status === "done" ? (
                                <Check className="h-3.5 w-3.5 text-green-600" />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRetryJob(job)}
                                  className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Retry
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </aside>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
