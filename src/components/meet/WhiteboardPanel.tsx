import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Hand,
  Maximize,
  Minus,
  PenLine,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BoardPoint, BoardStroke, BoardTool } from '../../hooks/useWhiteboard';
import { MEET_COPY } from './copy';

const COLORS = ['#121212', '#2563EB', '#EF4444', '#16A34A', '#8B5CF6', '#F59E0B'];
const BOARD_BACKGROUND = '#FFFFFF';

interface WhiteboardPanelProps {
  language: 'ar' | 'en';
  displayName: string;
  strokes: BoardStroke[];
  canEdit: boolean;
  canClear: boolean;
  onAddStroke: (stroke: Omit<BoardStroke, 'id' | 'at' | 'author'>) => Promise<void>;
  onUndo: () => Promise<void>;
  onClear: () => void;
  onClose: () => void;
}

type Tool = BoardTool | 'hand';

/** Zoom-style whiteboard: white canvas, pan hand, normalized shared strokes. */
export function WhiteboardPanel({
  language,
  strokes,
  canEdit,
  canClear,
  onAddStroke,
  onUndo,
  onClear,
  onClose,
}: WhiteboardPanelProps) {
  const copy = MEET_COPY[language];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<BoardPoint[]>([]);
  const activeRef = useRef(false);
  const panningRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const frameRef = useRef(0);
  const [size, setSize] = useState({ width: 800, height: 480 });
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(4);
  const [tool, setTool] = useState<Tool>('pen');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;

    // White page first, independent of pan/zoom so there are never empty gaps.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BOARD_BACKGROUND;
    ctx.fillRect(0, 0, size.width, size.height);

    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * pan.x, dpr * pan.y);
    const liveColor = tool === 'eraser' ? BOARD_BACKGROUND : color;
    const liveWidth = tool === 'eraser' ? width * 6 : width;
    const liveTool: BoardTool = tool === 'hand' ? 'pen' : tool;
    const all: Array<Pick<BoardStroke, 'color' | 'width' | 'points' | 'tool' | 'text'>> = [
      ...strokes,
      { color: liveColor, width: liveWidth, points: drawingRef.current, tool: liveTool },
    ];
    all.forEach((stroke) => {
      if (stroke.points.length === 0) return;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      const first = stroke.points[0];
      const last = stroke.points[stroke.points.length - 1];
      const startX = first.x * size.width;
      const startY = first.y * size.height;
      if (stroke.tool === 'text') {
        if (!stroke.text) return;
        ctx.save();
        ctx.fillStyle = stroke.color;
        ctx.textBaseline = 'top';
        ctx.font = `${Math.max(16, stroke.width * 4)}px system-ui, "Segoe UI", sans-serif`;
        ctx.fillText(stroke.text, startX, startY);
        ctx.restore();
        return;
      }
      if (stroke.tool === 'line' || stroke.tool === 'rect') {
        if (stroke.tool === 'line') {
          ctx.moveTo(startX, startY);
          ctx.lineTo(last.x * size.width, last.y * size.height);
        } else {
          ctx.rect(
            startX,
            startY,
            last.x * size.width - startX,
            last.y * size.height - startY
          );
        }
        ctx.stroke();
        return;
      }
      stroke.points.forEach((point, index) => {
        const x = point.x * size.width;
        const y = point.y * size.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (stroke.points.length === 1) {
        ctx.lineTo(startX + 0.01, startY);
      }
      ctx.stroke();
    });
  }, [color, pan, size, strokes, tool, width, zoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    paint();
  }, [size, paint]);

  useEffect(() => {
    const container = canvasRef.current?.parentElement;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      if (w > 0 && h > 0) setSize({ width: w, height: h });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    paint();
  }, [paint]);

  // Pointer moves arrive faster than a screen refresh. Coalesce them into one
  // paint per animation frame instead of redrawing every stored stroke on each
  // event.
  const schedulePaint = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0;
      paint();
    });
  }, [paint]);

  useEffect(
    () => () => {
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
    },
    []
  );

  /** Screen point -> board coordinate, accounting for pan and zoom. */
  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>): BoardPoint => {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return {
      x: clamp((event.clientX - rect.left - pan.x) / (rect.width * zoom)),
      y: clamp((event.clientY - rect.top - pan.y) / (rect.height * zoom)),
    };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!canEdit && tool !== 'hand') return;
    if (tool === 'hand') {
      panningRef.current = {
        x: event.clientX,
        y: event.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }
    activeRef.current = true;
    drawingRef.current = [pointFromEvent(event)];
    schedulePaint();
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'hand') {
      const start = panningRef.current;
      if (!start) return;
      setPan({ x: start.panX + event.clientX - start.x, y: start.panY + event.clientY - start.y });
      return;
    }
    if (!activeRef.current) return;
    const point = pointFromEvent(event);
    const last = drawingRef.current[drawingRef.current.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.002) return;
    drawingRef.current.push(point);
    schedulePaint();
  };

  const onPointerUp = () => {
    if (panningRef.current) {
      panningRef.current = null;
      return;
    }
    if (!activeRef.current) return;
    activeRef.current = false;
    const points = drawingRef.current;
    drawingRef.current = [];
    paint();
    if (points.length === 0 || tool === 'hand') return;
    if (tool === 'text') {
      const value = window.prompt(copy.textPrompt, '');
      const text = (value || '').trim().slice(0, 300);
      if (text) {
        setBusy(true);
        void onAddStroke({
          color,
          width: Math.max(4, width),
          points: [points[0]],
          tool: 'text',
          text,
        }).finally(() => setBusy(false));
      }
      return;
    }
    setBusy(true);
    void onAddStroke({
      color: tool === 'eraser' ? BOARD_BACKGROUND : color,
      width: tool === 'eraser' ? width * 6 : width,
      points,
      tool,
    }).finally(() => setBusy(false));
  };

  const resetView = () => {
    setPan({ x: 0, y: 0 });
    setZoom(1);
  };

  return (
    <div className="sabeel-fade-in absolute inset-0 z-20 flex flex-col bg-[var(--meet-canvas)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--meet-line)] px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--meet-accent-text)]">
          <PenLine className="h-3.5 w-3.5" />
          {copy.whiteboard}
        </span>

        {canEdit && (
          <button
            type="button"
            aria-label={copy.pen}
            title={copy.pen}
            onClick={() => setTool('pen')}
            className={`sabeel-tap grid h-7 w-7 place-items-center rounded-lg cursor-pointer ${
              tool === 'pen' ? 'bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]' : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
            }`}
          >
            <PenLine className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          aria-label={copy.handTool}
          title={copy.handTool}
          onClick={() => {
            setTool('hand');
            activeRef.current = false;
            drawingRef.current = [];
            paint();
          }}
          className={`sabeel-tap grid h-7 w-7 place-items-center rounded-lg cursor-pointer ${
            tool === 'hand' ? 'bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]' : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
          }`}
        >
          <Hand className="h-4 w-4" />
        </button>
        {canEdit && (
          <>
            <button
              type="button"
              aria-label={copy.eraser}
              title={copy.eraser}
              onClick={() => setTool('eraser')}
              className={`sabeel-tap grid h-7 w-7 place-items-center rounded-lg cursor-pointer ${
                tool === 'eraser' ? 'bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]' : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
              }`}
            >
              <Eraser className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label={copy.line}
              title={copy.line}
              onClick={() => setTool('line')}
              className={`sabeel-tap grid h-7 w-7 place-items-center rounded-lg cursor-pointer ${
                tool === 'line' ? 'bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]' : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
              }`}
            >
              <Minus className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label={copy.rect}
              title={copy.rect}
              onClick={() => setTool('rect')}
              className={`sabeel-tap grid h-7 w-7 place-items-center rounded-lg cursor-pointer ${
                tool === 'rect' ? 'bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]' : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
              }`}
            >
              <Square className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label={copy.textTool}
              title={copy.textTool}
              onClick={() => setTool('text')}
              className={`sabeel-tap grid h-7 w-7 place-items-center rounded-lg cursor-pointer ${
                tool === 'text' ? 'bg-[var(--meet-accent-wash)] text-[var(--meet-accent-text)]' : 'text-[var(--meet-muted)] hover:bg-[var(--meet-hover)]'
              }`}
            >
              <Type className="h-4 w-4" />
            </button>

            {COLORS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`${copy.color}: ${option}`}
                onClick={() => {
                  setColor(option);
                  setTool('pen');
                }}
                className={`h-6 w-6 rounded-full border-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  color === option && tool === 'pen' ? 'border-[var(--meet-accent-text)]' : 'border-transparent'
                }`}
                style={{ backgroundColor: option }}
              />
            ))}

            <input
              type="range"
              min={2}
              max={16}
              value={width}
              onChange={(event) => setWidth(Number(event.target.value))}
              aria-label={copy.penWidth}
              className="w-20 accent-[#8FD3FF]"
            />
          </>
        )}

        <button
          type="button"
          aria-label={copy.zoomOut}
          title={copy.zoomOut}
          onClick={() => setZoom((value) => Math.max(0.5, value - 0.1))}
          className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <span className="text-[10px] tabular-nums text-[var(--meet-muted)]">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          aria-label={copy.zoomIn}
          title={copy.zoomIn}
          onClick={() => setZoom((value) => Math.min(3, value + 0.1))}
          className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={copy.resetView}
          title={copy.resetView}
          onClick={resetView}
          className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
        >
          <Maximize className="h-4 w-4" />
        </button>

        {canEdit && (
          <button
            type="button"
            aria-label={copy.undo}
            title={copy.undo}
            onClick={() => void onUndo()}
            className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer"
          >
            <Undo2 className="h-4 w-4" />
          </button>
        )}
        {canClear && (
          <button
            type="button"
            aria-label={copy.clearBoard}
            title={copy.clearBoard}
            onClick={() => void onClear()}
            className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg text-red-300 hover:bg-red-500/20 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        {canClear && (
          <button
            type="button"
            aria-label={copy.closeBoard}
            title={copy.closeBoard}
            onClick={onClose}
            className="sabeel-tap grid h-7 w-7 place-items-center rounded-lg text-[var(--meet-muted)] hover:bg-[var(--meet-hover)] cursor-pointer ms-auto"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="relative min-h-0 flex-1 bg-white">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: '100%', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={`block ${tool === 'hand' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
        />
        {strokes.length === 0 && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-black/30">
            {busy ? copy.saving : canEdit ? copy.boardHint : copy.boardReadOnly}
          </p>
        )}
      </div>
    </div>
  );
}
