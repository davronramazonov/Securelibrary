import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export default function PdfReader({ url }: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageAreaRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setPdf(null);
    setPages(0);
    setPage(1);
    const task = getDocument({ url, rangeChunkSize: 65536 });
    task.promise.then(document => {
      if (cancelled) return;
      setPdf(document);
      setPages(document.numPages);
      setPage(1);
      setLoading(false);
    }).catch(reason => {
      if (!cancelled) {
        setError(reason instanceof Error ? reason.message : "PDF faylni ochib bo‘lmadi.");
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
      setPdf(null);
      void task.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    let renderTask: RenderTask | undefined;
    const render = async () => {
      setLoading(true);
      setError("");
      try {
        const currentPage = await pdf.getPage(page);
        if (cancelled) return;
        const baseViewport = currentPage.getViewport({ scale: 1 });
        const availableWidth = pageAreaRef.current?.clientWidth ?? baseViewport.width;
        const fitScale = Math.min(1.6, Math.max(0.45, (availableWidth - 20) / baseViewport.width));
        const viewport = currentPage.getViewport({ scale: fitScale * zoom });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) throw new Error("PDF canvas yaratilmadi.");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        renderTask = currentPage.render({ canvas, canvasContext: context, viewport });
        await renderTask.promise;
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "PDF sahifasini chizib bo‘lmadi.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void render();
    return () => { cancelled = true; renderTask?.cancel(); };
  }, [pdf, page, zoom]);

  return <div className="pdf-reader">
    <div className="pdf-toolbar">
      <button disabled={page <= 1 || loading} onClick={() => setPage(value => Math.max(1, value - 1))}>‹</button>
      <span>{page} / {pages || "—"}</span>
      <button disabled={page >= pages || loading} onClick={() => setPage(value => Math.min(pages, value + 1))}>›</button>
      <span className="pdf-toolbar-spacer"/>
      <button disabled={zoom <= 0.7} onClick={() => setZoom(value => Math.max(0.7, Number((value - 0.1).toFixed(1))))}>−</button>
      <span>{Math.round(zoom * 100)}%</span>
      <button disabled={zoom >= 2} onClick={() => setZoom(value => Math.min(2, Number((value + 0.1).toFixed(1))))}>+</button>
    </div>
    <div className="pdf-page-area" ref={pageAreaRef}>
      {loading && <div className="pdf-loading">PDF yuklanmoqda...</div>}
      {error && <div className="pdf-error">{error}</div>}
      <canvas ref={canvasRef} aria-label={`PDF sahifa ${page}`}/>
    </div>
  </div>;
}
