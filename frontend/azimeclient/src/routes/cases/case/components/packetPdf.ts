import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument, degrees } from "pdf-lib";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type LoadedPacketPdf = {
  fileName: string;
  pageCount: number;
  sourceBytes: Uint8Array;
  pdfjsDoc: pdfjsLib.PDFDocumentProxy;
  destroy: () => Promise<void>;
};

export const loadPacketPdf = async (file: File): Promise<LoadedPacketPdf> => {
  const arrayBuffer = await file.arrayBuffer();
  const sourceBytes = new Uint8Array(arrayBuffer);
  // Pass a copy because pdf.js transfers the buffer to its worker thread.
  const loadingTask = pdfjsLib.getDocument({ data: sourceBytes.slice() });
  const pdfjsDoc = await loadingTask.promise;

  return {
    fileName: file.name,
    pageCount: pdfjsDoc.numPages,
    sourceBytes,
    pdfjsDoc,
    destroy: () => loadingTask.destroy(),
  };
};

export const renderPdfPageToCanvas = async ({
  pdfjsDoc,
  pageNumber,
  canvas,
  targetWidth,
  rotation = 0,
  signal,
}: {
  pdfjsDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  canvas: HTMLCanvasElement;
  targetWidth: number;
  rotation?: number;
  signal?: AbortSignal;
}): Promise<void> => {
  const page = await pdfjsDoc.getPage(pageNumber);
  if (signal?.aborted) return;

  const baseViewport = page.getViewport({ scale: 1, rotation });
  const cssScale = targetWidth / baseViewport.width;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const renderViewport = page.getViewport({
    scale: cssScale * dpr,
    rotation,
  });

  canvas.width = Math.max(1, Math.floor(renderViewport.width));
  canvas.height = Math.max(1, Math.floor(renderViewport.height));
  canvas.style.width = `${Math.floor(baseViewport.width * cssScale)}px`;
  canvas.style.height = `${Math.floor(baseViewport.height * cssScale)}px`;

  const renderTask = page.render({
    canvas,
    viewport: renderViewport,
  });

  const onAbort = () => {
    renderTask.cancel();
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    await renderTask.promise;
  } catch (error) {
    if (
      signal?.aborted ||
      (error instanceof Error && error.name === "RenderingCancelledException")
    ) {
      return;
    }
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
};

export const slicePacketPages = async ({
  sourceBytes,
  pageNumbers,
  rotations,
  fileName,
}: {
  sourceBytes: Uint8Array;
  pageNumbers: number[];
  rotations: Record<number, number>;
  fileName: string;
}): Promise<File> => {
  const sourcePdf = await PDFDocument.load(sourceBytes, {
    ignoreEncryption: true,
  });
  const outputPdf = await PDFDocument.create();
  const zeroBasedIndices = pageNumbers.map((page) => page - 1);
  const copiedPages = await outputPdf.copyPages(sourcePdf, zeroBasedIndices);

  copiedPages.forEach((copiedPage, idx) => {
    const pageNumber = pageNumbers[idx];
    const extraRotation = rotations[pageNumber] ?? 0;
    if (extraRotation !== 0) {
      const currentAngle = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((currentAngle + extraRotation) % 360));
    }
    outputPdf.addPage(copiedPage);
  });

  const outputBytes = await outputPdf.save();
  const safeCopy = new Uint8Array(outputBytes.byteLength);
  safeCopy.set(outputBytes);
  return new File([safeCopy], fileName, { type: "application/pdf" });
};
