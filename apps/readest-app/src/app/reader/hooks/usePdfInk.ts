import { useCallback, useEffect, useRef, useState } from 'react';

import { getInkRepository } from '@/services/inkRepository';
import { usePdfInkStore } from '@/store/pdfInkStore';
import type { AppService } from '@/types/system';
import type { FoliateView } from '@/types/view';
import type { InkHistoryEntry, InkPoint, InkStroke, InkTool } from '@/types/ink';
import { eventDispatcher } from '@/utils/event';
import { resolvePdfInkPage } from '../utils/pdfInkPage';
import { getPdfInkShortcut } from '../utils/pdfInkShortcuts';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ERASER_RADIUS_PX = 12;
const MIN_POINT_DISTANCE_PX = 1;

interface PageBinding {
  doc: Document;
  page: number;
  svg: SVGSVGElement;
  ready: boolean;
  cleanup: () => void;
}

interface ActiveGesture {
  binding: PageBinding;
  before: InkStroke[];
  strokeId?: string;
  changed: boolean;
}

interface UsePdfInkOptions {
  appService: AppService | null;
  bookKey: string;
  bookHash: string;
  viewRef: React.RefObject<FoliateView | null>;
}

const cloneStrokes = (strokes: InkStroke[]): InkStroke[] =>
  strokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map((point) => ({ ...point })),
  }));

const distanceToSegment = (
  pointX: number,
  pointY: number,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): number => {
  const segmentX = endX - startX;
  const segmentY = endY - startY;
  const lengthSquared = segmentX * segmentX + segmentY * segmentY;
  if (lengthSquared === 0) return Math.hypot(pointX - startX, pointY - startY);

  const projection = Math.max(
    0,
    Math.min(1, ((pointX - startX) * segmentX + (pointY - startY) * segmentY) / lengthSquared),
  );
  const nearestX = startX + projection * segmentX;
  const nearestY = startY + projection * segmentY;
  return Math.hypot(pointX - nearestX, pointY - nearestY);
};

export const usePdfInk = ({ appService, bookKey, bookHash, viewRef }: UsePdfInkOptions) => {
  const enabled = usePdfInkStore((state) => !!state.enabledBooks[bookKey]);
  const setBookEnabled = usePdfInkStore((state) => state.setEnabled);
  const [tool, setToolState] = useState<InkTool>('pen');
  const [color, setColorState] = useState('#e53935');
  const [width, setWidthState] = useState(3);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const enabledRef = useRef(enabled);
  const toolRef = useRef(tool);
  const colorRef = useRef(color);
  const widthRef = useRef(width);
  const pagesRef = useRef(new Map<number, InkStroke[]>());
  const pageLoadsRef = useRef(new Map<number, Promise<InkStroke[]>>());
  const bindingsRef = useRef(new Map<Document, PageBinding>());
  const undoStackRef = useRef<InkHistoryEntry[]>([]);
  const redoStackRef = useRef<InkHistoryEntry[]>([]);
  const persistenceQueuesRef = useRef(new Map<number, Promise<void>>());
  const activeGestureRef = useRef<ActiveGesture | null>(null);
  const currentPageRef = useRef<number | null>(null);
  const undoRef = useRef<() => void>(() => undefined);
  const redoRef = useRef<() => void>(() => undefined);

  const reportError = useCallback((message: string, error: unknown) => {
    console.error(`[Ink] ${message}`, error);
    eventDispatcher.dispatch('toast', { type: 'error', message });
  }, []);

  const refreshHistoryState = useCallback(() => {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const getBindingSize = useCallback((binding: PageBinding) => {
    const rect = binding.svg.getBoundingClientRect();
    return {
      width: Math.max(rect.width, 1),
      height: Math.max(rect.height, 1),
    };
  }, []);

  const refreshBindingGeometry = useCallback((binding: PageBinding) => {
    const canvas = binding.doc.querySelector<HTMLCanvasElement>('#canvas canvas');
    const canvasRect = canvas?.getBoundingClientRect();
    const width = Math.max(canvasRect?.width ?? binding.doc.documentElement.clientWidth, 1);
    const height = Math.max(canvasRect?.height ?? binding.doc.documentElement.clientHeight, 1);
    binding.svg.style.width = `${width}px`;
    binding.svg.style.height = `${height}px`;
    binding.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }, []);

  const renderBinding = useCallback(
    (binding: PageBinding) => {
      refreshBindingGeometry(binding);
      binding.svg.replaceChildren();
      const strokes = pagesRef.current.get(binding.page) ?? [];
      const { width: pageWidth, height: pageHeight } = getBindingSize(binding);
      const scale = Math.min(pageWidth, pageHeight);

      for (const stroke of strokes) {
        if (stroke.points.length === 0) continue;
        const path = binding.doc.createElementNS(SVG_NAMESPACE, 'path');
        const commands = stroke.points.map((point, index) => {
          const x = point.x * pageWidth;
          const y = point.y * pageHeight;
          return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
        });
        if (stroke.points.length === 1) {
          const point = stroke.points[0]!;
          commands.push(`L ${point.x * pageWidth + 0.01} ${point.y * pageHeight}`);
        }
        path.setAttribute('d', commands.join(' '));
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', stroke.color);
        path.setAttribute('stroke-width', String(stroke.width * scale));
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        path.style.pointerEvents = 'none';
        binding.svg.appendChild(path);
      }
    },
    [getBindingSize, refreshBindingGeometry],
  );

  const renderPage = useCallback(
    (page: number) => {
      for (const binding of bindingsRef.current.values()) {
        if (binding.page === page) renderBinding(binding);
      }
    },
    [renderBinding],
  );

  const persistPage = useCallback(
    (page: number) => {
      if (!appService) {
        reportError('PDF ink storage is unavailable', new Error('App service is not ready'));
        return;
      }

      const snapshot = cloneStrokes(pagesRef.current.get(page) ?? []);
      const previous = persistenceQueuesRef.current.get(page) ?? Promise.resolve();
      const next = previous
        .catch((error) => {
          reportError(`Failed to save PDF ink on page ${page + 1}`, error);
        })
        .then(async () => {
          const repository = await getInkRepository(appService);
          await repository.savePage(bookHash, page, snapshot);
        });
      persistenceQueuesRef.current.set(page, next);
      void next.catch((error) => {
        reportError(`Failed to save PDF ink on page ${page + 1}`, error);
      });
    },
    [appService, bookHash, reportError],
  );

  const pushHistory = useCallback(
    (entry: InkHistoryEntry) => {
      undoStackRef.current.push(entry);
      redoStackRef.current = [];
      refreshHistoryState();
    },
    [refreshHistoryState],
  );

  const finishGesture = useCallback(() => {
    const gesture = activeGestureRef.current;
    if (!gesture) return;
    activeGestureRef.current = null;
    if (!gesture.changed) {
      pagesRef.current.set(gesture.binding.page, gesture.before);
      renderPage(gesture.binding.page);
      return;
    }

    const after = cloneStrokes(pagesRef.current.get(gesture.binding.page) ?? []);
    pushHistory({ page: gesture.binding.page, before: gesture.before, after });
    persistPage(gesture.binding.page);
  }, [persistPage, pushHistory, renderPage]);

  const pointFromMouse = useCallback((binding: PageBinding, event: MouseEvent): InkPoint => {
    const rect = binding.svg.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(rect.width, 1))),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(rect.height, 1))),
    };
  }, []);

  const eraseAt = useCallback(
    (binding: PageBinding, point: InkPoint): boolean => {
      const strokes = pagesRef.current.get(binding.page) ?? [];
      const { width: pageWidth, height: pageHeight } = getBindingSize(binding);
      const scale = Math.min(pageWidth, pageHeight);
      const pointX = point.x * pageWidth;
      const pointY = point.y * pageHeight;

      const remaining = strokes.filter((stroke) => {
        const threshold = ERASER_RADIUS_PX + (stroke.width * scale) / 2;
        if (stroke.points.length === 1) {
          const only = stroke.points[0]!;
          return Math.hypot(pointX - only.x * pageWidth, pointY - only.y * pageHeight) > threshold;
        }
        for (let index = 1; index < stroke.points.length; index += 1) {
          const start = stroke.points[index - 1]!;
          const end = stroke.points[index]!;
          if (
            distanceToSegment(
              pointX,
              pointY,
              start.x * pageWidth,
              start.y * pageHeight,
              end.x * pageWidth,
              end.y * pageHeight,
            ) <= threshold
          ) {
            return false;
          }
        }
        return true;
      });

      if (remaining.length === strokes.length) return false;
      pagesRef.current.set(binding.page, remaining);
      return true;
    },
    [getBindingSize],
  );

  const handleMouseDown = useCallback(
    (binding: PageBinding, event: MouseEvent) => {
      if (!enabledRef.current || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (!binding.ready) {
        reportError('PDF ink is still loading', new Error(`Page ${binding.page + 1} is not ready`));
        return;
      }

      finishGesture();
      currentPageRef.current = binding.page;
      const before = cloneStrokes(pagesRef.current.get(binding.page) ?? []);
      const point = pointFromMouse(binding, event);
      if (toolRef.current === 'eraser') {
        const changed = eraseAt(binding, point);
        activeGestureRef.current = { binding, before, changed };
      } else {
        const { width: pageWidth, height: pageHeight } = getBindingSize(binding);
        const stroke: InkStroke = {
          id: crypto.randomUUID(),
          color: colorRef.current,
          width: widthRef.current / Math.min(pageWidth, pageHeight),
          points: [point],
        };
        pagesRef.current.set(binding.page, [...before, stroke]);
        activeGestureRef.current = { binding, before, strokeId: stroke.id, changed: true };
      }
      renderPage(binding.page);
    },
    [eraseAt, finishGesture, getBindingSize, pointFromMouse, renderPage, reportError],
  );

  const handleMouseMove = useCallback(
    (binding: PageBinding, event: MouseEvent) => {
      const gesture = activeGestureRef.current;
      if (!gesture || gesture.binding !== binding || !enabledRef.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const point = pointFromMouse(binding, event);

      if (gesture.strokeId) {
        const strokes = pagesRef.current.get(binding.page) ?? [];
        const strokeIndex = strokes.findIndex((stroke) => stroke.id === gesture.strokeId);
        if (strokeIndex < 0) return;
        const stroke = strokes[strokeIndex]!;
        const last = stroke.points.at(-1)!;
        const { width: pageWidth, height: pageHeight } = getBindingSize(binding);
        const distance = Math.hypot(
          (point.x - last.x) * pageWidth,
          (point.y - last.y) * pageHeight,
        );
        if (distance < MIN_POINT_DISTANCE_PX) return;
        const updated = { ...stroke, points: [...stroke.points, point] };
        const next = [...strokes];
        next[strokeIndex] = updated;
        pagesRef.current.set(binding.page, next);
      } else if (eraseAt(binding, point)) {
        gesture.changed = true;
      }
      renderPage(binding.page);
    },
    [eraseAt, getBindingSize, pointFromMouse, renderPage],
  );

  const undo = useCallback(() => {
    finishGesture();
    const entry = undoStackRef.current.pop();
    if (!entry) return;
    pagesRef.current.set(entry.page, cloneStrokes(entry.before));
    redoStackRef.current.push(entry);
    renderPage(entry.page);
    persistPage(entry.page);
    refreshHistoryState();
  }, [finishGesture, persistPage, refreshHistoryState, renderPage]);

  const redo = useCallback(() => {
    finishGesture();
    const entry = redoStackRef.current.pop();
    if (!entry) return;
    pagesRef.current.set(entry.page, cloneStrokes(entry.after));
    undoStackRef.current.push(entry);
    renderPage(entry.page);
    persistPage(entry.page);
    refreshHistoryState();
  }, [finishGesture, persistPage, refreshHistoryState, renderPage]);

  undoRef.current = undo;
  redoRef.current = redo;

  const handleShortcut = useCallback((event: KeyboardEvent) => {
    if (!enabledRef.current) return;
    const shortcut = getPdfInkShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (shortcut === 'undo') undoRef.current();
    else redoRef.current();
  }, []);

  const updateBindingInteraction = useCallback((binding: PageBinding) => {
    binding.svg.style.pointerEvents = enabledRef.current ? 'auto' : 'none';
    binding.svg.style.cursor = toolRef.current === 'eraser' ? 'cell' : 'crosshair';
  }, []);

  const attachPage = useCallback(
    (doc: Document, page: number) => {
      if (!appService) {
        reportError('PDF ink storage is unavailable', new Error('App service is not ready'));
        return;
      }

      for (const [boundDoc, binding] of bindingsRef.current) {
        const frame = boundDoc.defaultView?.frameElement;
        if (!frame?.isConnected) {
          binding.cleanup();
          bindingsRef.current.delete(boundDoc);
        }
      }

      bindingsRef.current.get(doc)?.cleanup();
      bindingsRef.current.delete(doc);

      const svg = doc.createElementNS(SVG_NAMESPACE, 'svg');
      svg.classList.add('readest-ink-layer');
      svg.setAttribute('aria-hidden', 'true');
      Object.assign(svg.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        zIndex: '20',
        userSelect: 'none',
      });
      doc.body.style.position = 'relative';
      doc.body.appendChild(svg);

      const binding = { doc, page, svg, ready: false, cleanup: () => undefined } as PageBinding;
      const onMouseDown = (event: MouseEvent) => handleMouseDown(binding, event);
      const onMouseMove = (event: MouseEvent) => handleMouseMove(binding, event);
      const onMouseUp = (event: MouseEvent) => {
        if (activeGestureRef.current?.binding !== binding) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        finishGesture();
      };
      const suppressClick = (event: MouseEvent) => {
        if (!enabledRef.current) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      const resizeObserver = new ResizeObserver(() => renderBinding(binding));
      resizeObserver.observe(doc.documentElement);
      const canvasContainer = doc.querySelector('#canvas');
      if (canvasContainer) resizeObserver.observe(canvasContainer);
      const mutationObserver = new MutationObserver(() => renderBinding(binding));
      if (canvasContainer) mutationObserver.observe(canvasContainer, { childList: true });

      svg.addEventListener('mousedown', onMouseDown);
      svg.addEventListener('click', suppressClick, true);
      svg.addEventListener('dblclick', suppressClick, true);
      doc.addEventListener('mousemove', onMouseMove, true);
      doc.addEventListener('mouseup', onMouseUp, true);
      doc.addEventListener('mouseleave', onMouseUp, true);
      doc.addEventListener('keydown', handleShortcut, true);
      binding.cleanup = () => {
        resizeObserver.disconnect();
        mutationObserver.disconnect();
        svg.removeEventListener('mousedown', onMouseDown);
        svg.removeEventListener('click', suppressClick, true);
        svg.removeEventListener('dblclick', suppressClick, true);
        doc.removeEventListener('mousemove', onMouseMove, true);
        doc.removeEventListener('mouseup', onMouseUp, true);
        doc.removeEventListener('mouseleave', onMouseUp, true);
        doc.removeEventListener('keydown', handleShortcut, true);
        svg.remove();
      };
      bindingsRef.current.set(doc, binding);
      updateBindingInteraction(binding);
      renderBinding(binding);

      let loading = pageLoadsRef.current.get(page);
      if (!loading) {
        loading = getInkRepository(appService).then((repository) =>
          repository.loadPage(bookHash, page),
        );
        pageLoadsRef.current.set(page, loading);
      }
      void loading
        .then((strokes) => {
          if (!pagesRef.current.has(page)) pagesRef.current.set(page, strokes);
          binding.ready = true;
          renderPage(page);
        })
        .catch((error) => {
          reportError(`Failed to load PDF ink on page ${page + 1}`, error);
        });
    },
    [
      appService,
      bookHash,
      finishGesture,
      handleMouseDown,
      handleMouseMove,
      handleShortcut,
      renderBinding,
      renderPage,
      reportError,
      updateBindingInteraction,
    ],
  );

  const setEnabled = useCallback(
    (value: boolean) => {
      if (!value) finishGesture();
      enabledRef.current = value;
      setBookEnabled(bookKey, value);
      for (const binding of bindingsRef.current.values()) updateBindingInteraction(binding);
    },
    [bookKey, finishGesture, setBookEnabled, updateBindingInteraction],
  );

  const setTool = useCallback(
    (value: InkTool) => {
      finishGesture();
      toolRef.current = value;
      setToolState(value);
      for (const binding of bindingsRef.current.values()) updateBindingInteraction(binding);
    },
    [finishGesture, updateBindingInteraction],
  );

  const setColor = useCallback((value: string) => {
    colorRef.current = value;
    setColorState(value);
  }, []);

  const setWidth = useCallback((value: number) => {
    widthRef.current = value;
    setWidthState(value);
  }, []);

  const setCurrentPage = useCallback((page: number) => {
    if (Number.isInteger(page) && page >= 0) currentPageRef.current = page;
  }, []);

  const clearPage = useCallback(() => {
    finishGesture();
    const renderer = viewRef.current?.renderer;
    const page = resolvePdfInkPage({
      lastKnownPage: currentPageRef.current,
      fixedLayoutIndex: renderer?.index,
      primaryIndex: renderer?.primaryIndex,
    });
    if (page == null) {
      reportError('Unable to clear PDF ink', new Error('No active PDF page'));
      return;
    }
    const before = cloneStrokes(pagesRef.current.get(page) ?? []);
    if (before.length === 0) return;
    pagesRef.current.set(page, []);
    pushHistory({ page, before, after: [] });
    renderPage(page);
    persistPage(page);
  }, [finishGesture, persistPage, pushHistory, renderPage, reportError, viewRef]);

  useEffect(() => {
    if (!enabled) finishGesture();
    enabledRef.current = enabled;
    for (const binding of bindingsRef.current.values()) updateBindingInteraction(binding);
  }, [enabled, finishGesture, updateBindingInteraction]);

  useEffect(() => {
    const onMouseUp = () => finishGesture();
    const onBlur = () => finishGesture();
    window.addEventListener('keydown', handleShortcut, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', handleShortcut, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [finishGesture, handleShortcut]);

  useEffect(() => {
    return () => {
      finishGesture();
      for (const binding of bindingsRef.current.values()) binding.cleanup();
      bindingsRef.current.clear();
    };
  }, [finishGesture]);

  return {
    enabled,
    tool,
    color,
    width,
    canUndo,
    canRedo,
    attachPage,
    setEnabled,
    setTool,
    setColor,
    setWidth,
    setCurrentPage,
    undo,
    redo,
    clearPage,
  };
};
