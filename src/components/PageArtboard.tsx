import React, { useEffect, useRef, useState } from 'react';
import type { GeneratedAsset, PageData, PanelData, TextElement } from '../shared/types.ts';
import { assetSrc } from '../store/studioApi.ts';
import { StudioImage } from './StudioImage.tsx';

interface PageArtboardProps {
  page: PageData;
  assetsById: Map<string, GeneratedAsset>;
  interactive?: boolean;
  selectedPanelId?: string | null;
  selectedTextId?: string | null;
  onSelectPanel?: (panelId: string | null) => void;
  onSelectText?: (textId: string | null) => void;
  onUpdatePanel?: (panelId: string, patch: Partial<PanelData>) => void;
  onUpdateText?: (textId: string, patch: Partial<TextElement>) => void;
  onDropAssetOnPanel?: (panelId: string, assetId: string) => void;
  onDeletePanel?: (panelId: string) => void;
  onDeleteText?: (textId: string) => void;
}

type DragState =
  | {
      kind: 'panel-move' | 'panel-resize';
      id: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'text-move' | 'text-resize';
      id: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    };

export function PageArtboard({
  page,
  assetsById,
  interactive = false,
  selectedPanelId = null,
  selectedTextId = null,
  onSelectPanel,
  onSelectText,
  onUpdatePanel,
  onUpdateText,
  onDropAssetOnPanel,
  onDeletePanel,
  onDeleteText,
}: PageArtboardProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [dropTargetPanelId, setDropTargetPanelId] = useState<string | null>(null);

  const isSpread = page.mode === 'storybook';

  // Pointer moves only coalesce into one React commit per animation frame; the
  // exact clamped position is committed on pointerup, not the last frame's value.
  const pendingDragRef = useRef<{
    kind: DragState['kind'];
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);

  const commitDrag = (exact: boolean) => {
    dragRafRef.current = null;
    const p = pendingDragRef.current;
    if (!p) return;
    pendingDragRef.current = null;
    const q = (v: number) => Math.round(v * (exact ? 100 : 2)) / (exact ? 100 : 2);
    if (p.kind === 'panel-move') onUpdatePanel?.(p.id, { x: q(p.x), y: q(p.y) });
    else if (p.kind === 'panel-resize') onUpdatePanel?.(p.id, { width: q(p.w), height: q(p.h) });
    else if (p.kind === 'text-move') onUpdateText?.(p.id, { x: q(p.x), y: q(p.y) });
    else onUpdateText?.(p.id, { width: q(p.w), height: q(p.h) });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || !boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dxPct = ((e.clientX - dragState.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - dragState.startClientY) / rect.height) * 100;
    const { kind, id, origX, origY, origW, origH } = dragState;

    if (kind === 'panel-move' || kind === 'text-move') {
      pendingDragRef.current = {
        kind,
        id,
        x: Math.max(0, Math.min(100 - origW, origX + dxPct)),
        y: Math.max(0, Math.min(100 - origH, origY + dyPct)),
        w: origW,
        h: origH,
      };
    } else if (kind === 'panel-resize') {
      pendingDragRef.current = {
        kind,
        id,
        x: origX,
        y: origY,
        w: Math.max(12, Math.min(100 - origX, origW + dxPct)),
        h: Math.max(12, Math.min(100 - origY, origH + dyPct)),
      };
    } else {
      pendingDragRef.current = {
        kind,
        id,
        x: origX,
        y: origY,
        w: Math.max(12, Math.min(100 - origX, origW + dxPct)),
        h: Math.max(8, Math.min(100 - origY, origH + dyPct)),
      };
    }
    if (dragRafRef.current == null) {
      dragRafRef.current = requestAnimationFrame(() => commitDrag(false));
    }
  };

  const handlePointerUp = () => {
    if (!dragState) return;
    if (dragRafRef.current != null) cancelAnimationFrame(dragRafRef.current);
    commitDrag(true);
    setDragState(null);
  };

  useEffect(
    () => () => {
      if (dragRafRef.current != null) cancelAnimationFrame(dragRafRef.current);
    },
    [],
  );

  // Keyboard placement for focused panels/bubbles: arrows nudge by 0.25% of the
  // board (Shift = 1%), Delete removes, Escape deselects. Inline textarea editing
  // keeps its keys.
  const handleElementKey = (
    e: React.KeyboardEvent<HTMLDivElement>,
    kind: 'panel' | 'text',
    geom: { id: string; x: number; y: number; width: number; height: number },
  ) => {
    if (!interactive || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (kind === 'panel') onDeletePanel?.(geom.id);
      else onDeleteText?.(geom.id);
      return;
    }
    if (e.key === 'Escape') {
      onSelectPanel?.(null);
      onSelectText?.(null);
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (kind === 'panel') onSelectPanel?.(geom.id);
      else onSelectText?.(geom.id);
      return;
    }
    const step = e.shiftKey ? 1 : 0.25;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    const x = Math.round(Math.max(0, Math.min(100 - geom.width, geom.x + dx)) * 100) / 100;
    const y = Math.round(Math.max(0, Math.min(100 - geom.height, geom.y + dy)) * 100) / 100;
    if (kind === 'panel') onUpdatePanel?.(geom.id, { x, y });
    else onUpdateText?.(geom.id, { x, y });
  };

  return (
    <div
      ref={boardRef}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onClick={() => {
        if (!interactive) return;
        onSelectPanel?.(null);
        onSelectText?.(null);
        setEditingTextId(null);
      }}
      className="relative w-full select-none shadow-2xl border border-[#262A33] overflow-hidden"
      style={{
        aspectRatio: isSpread ? '3 / 2' : '8 / 11',
        backgroundColor: page.backgroundColor || '#F6F3EC',
      }}
    >
      {/* Storybook center spine crease */}
      {isSpread && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-8 z-10"
          style={{
            background:
              'linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.09) 50%, rgba(0,0,0,0) 100%)',
          }}
        />
      )}

      {/* Panels */}
      {[...page.panels]
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((panel) => {
          const asset = panel.assetId ? assetsById.get(panel.assetId) : undefined;
          const isSelected = interactive && selectedPanelId === panel.id;
          const isDropTarget = dropTargetPanelId === panel.id;

          return (
            <div
              key={panel.id}
              tabIndex={interactive ? 0 : -1}
              role="button"
              aria-label={`Panel ${panel.label}`}
              onFocus={() => {
                if (!interactive) return;
                onSelectText?.(null);
                onSelectPanel?.(panel.id);
              }}
              onKeyDown={(e) => handleElementKey(e, 'panel', panel)}
              onClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onSelectText?.(null);
                onSelectPanel?.(panel.id);
              }}
              onPointerDown={(e) => {
                if (!interactive || e.button !== 0) return;
                e.stopPropagation();
                onSelectText?.(null);
                onSelectPanel?.(panel.id);
                setDragState({
                  kind: 'panel-move',
                  id: panel.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: panel.x,
                  origY: panel.y,
                  origW: panel.width,
                  origH: panel.height,
                });
              }}
              onDragOver={(e) => {
                if (!interactive) return;
                e.preventDefault();
                setDropTargetPanelId(panel.id);
              }}
              onDragLeave={() => {
                if (dropTargetPanelId === panel.id) setDropTargetPanelId(null);
              }}
              onDrop={(e) => {
                if (!interactive) return;
                e.preventDefault();
                setDropTargetPanelId(null);
                const droppedAssetId = e.dataTransfer.getData('text/inkframe-asset-id');
                if (droppedAssetId && onDropAssetOnPanel) {
                  onDropAssetOnPanel(panel.id, droppedAssetId);
                }
              }}
              className={`absolute overflow-hidden transition-shadow ${
                interactive ? 'cursor-grab active:cursor-grabbing' : ''
              } ${isSelected ? 'ring-2 ring-[#E5A93B] ring-offset-1 ring-offset-[#0E0F12]' : ''} ${
                isDropTarget ? 'ring-2 ring-[#E5A93B] brightness-110' : ''
              }`}
              style={{
                left: `${panel.x}%`,
                top: `${panel.y}%`,
                width: `${panel.width}%`,
                height: `${panel.height}%`,
                zIndex: panel.zIndex,
                border: panel.borderWidth > 0 ? `${panel.borderWidth}px solid #111318` : 'none',
                backgroundColor: '#181A20',
              }}
            >
              {asset ? (
                <StudioImage
                  src={assetSrc(asset)}
                  alt={asset.title}
                  eager
                  className="w-full h-full object-cover pointer-events-none"
                  style={{
                    transform: `translate(${panel.imageTransform.offsetX}%, ${panel.imageTransform.offsetY}%) scale(${panel.imageTransform.scale})`,
                    transformOrigin: 'center center',
                  }}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-[#181B22] text-[#949BA8]">
                  <span className="text-[11px] font-medium text-[#D1D5DB]">{panel.label}</span>
                  <span className="mt-1 text-[10px] text-[#7D8594]">
                    {interactive ? 'Drop artwork or ask Director' : 'Empty panel'}
                  </span>
                </div>
              )}

              {/* Subtle panel label tag while editing */}
              {interactive && isSelected && (
                <div className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-mono bg-[#0E0F12]/85 text-[#E5A93B] rounded">
                  {panel.label}
                </div>
              )}

              {/* Corner resize handle */}
              {interactive && isSelected && (
                <div
                  role="presentation"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({
                      kind: 'panel-resize',
                      id: panel.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: panel.x,
                      origY: panel.y,
                      origW: panel.width,
                      origH: panel.height,
                    });
                  }}
                  className="absolute bottom-0 right-0 w-4 h-4 bg-[#E5A93B] cursor-nwse-resize"
                  title="Drag to resize panel"
                />
              )}
            </div>
          );
        })}

      {/* Speech Bubbles, Captions & Storybook Prose */}
      {page.textElements.map((el) => {
        const isSelected = interactive && selectedTextId === el.id;
        const isEditing = interactive && editingTextId === el.id;

        const baseStyle: React.CSSProperties = {
          left: `${el.x}%`,
          top: `${el.y}%`,
          width: `${el.width}%`,
          height: `${el.height}%`,
          zIndex: 30,
        };

        const textColor = el.textColor ?? 'black';
        const letterStyle: React.CSSProperties = {
          color:
            textColor === 'white' || textColor === 'outline'
              ? '#FFFFFF'
              : textColor === 'gray'
                ? '#6B7280'
                : '#111318',
        };
        if (textColor === 'outline') {
          letterStyle.WebkitTextStroke = `${Math.max(1, el.fontSize * 0.1)}px #111318`;
          letterStyle.paintOrder = 'stroke';
        }
        if (el.textShadow) {
          letterStyle.textShadow = '1px 1.5px 3px rgba(0,0,0,0.7)';
        }

        let boxClasses =
          'w-full h-full flex items-center justify-center p-2.5 leading-snug overflow-hidden ';
        if (el.kind === 'prose') {
          boxClasses =
            'w-full h-full p-2 font-serif leading-relaxed overflow-auto whitespace-pre-wrap ';
        } else if (el.kind === 'caption') {
          boxClasses += 'bg-[#FBF5DC] border-2 border-[#111318] font-semibold tracking-wide ';
        } else if (el.kind === 'shout') {
          boxClasses += 'bg-[#FFF6CC] border-2 border-[#111318] rounded-md font-bold uppercase ';
        } else if (el.kind === 'thought') {
          boxClasses += 'bg-white border-2 border-dashed border-[#111318] rounded-3xl italic font-medium ';
        } else {
          boxClasses += 'bg-white border-2 border-[#111318] rounded-2xl font-medium ';
        }

        return (
          <div
            key={el.id}
            tabIndex={interactive ? 0 : -1}
            role="button"
            aria-label={`${el.kind}: ${el.text.slice(0, 60)}`}
            onFocus={() => {
              if (!interactive) return;
              onSelectPanel?.(null);
              onSelectText?.(el.id);
            }}
            onKeyDown={(e) => handleElementKey(e, 'text', el)}
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectPanel?.(null);
              onSelectText?.(el.id);
            }}
            onDoubleClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectText?.(el.id);
              setEditingTextId(el.id);
            }}
            onPointerDown={(e) => {
              if (!interactive || isEditing || e.button !== 0) return;
              e.stopPropagation();
              onSelectPanel?.(null);
              onSelectText?.(el.id);
              setDragState({
                kind: 'text-move',
                id: el.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: el.x,
                origY: el.y,
                origW: el.width,
                origH: el.height,
              });
            }}
            className={`absolute ${interactive && !isEditing ? 'cursor-move' : ''} ${
              isSelected ? 'ring-2 ring-[#E5A93B] ring-offset-1 ring-offset-transparent rounded' : ''
            }`}
            style={baseStyle}
          >
            <div
              className={boxClasses}
              style={{
                fontSize: `${Math.max(10, el.fontSize * (interactive ? 0.92 : 0.72))}px`,
                textAlign: el.align,
                ...letterStyle,
                ...(el.kind === 'prose' && el.proseBackdrop
                  ? { backgroundColor: `rgba(255,255,255,${el.proseBackdropOpacity ?? 0.85})` }
                  : {}),
              }}
            >
              {isEditing ? (
                <textarea
                  autoFocus
                  value={el.text}
                  onChange={(e) => onUpdateText?.(el.id, { text: e.target.value })}
                  onBlur={() => setEditingTextId(null)}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full h-full bg-transparent outline-none resize-none text-inherit font-inherit leading-inherit"
                />
              ) : (
                <span className="break-words w-full">{el.text}</span>
              )}
            </div>

            {/* Speech / Thought Tail */}
            {el.tailDirection !== 'none' && el.kind !== 'caption' && el.kind !== 'prose' && (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 18"
                className={`pointer-events-none absolute w-5 h-4 ${
                  el.tailDirection === 'bottom-left'
                    ? 'left-4 -bottom-3.5'
                    : el.tailDirection === 'bottom-right'
                      ? 'right-4 -bottom-3.5 -scale-x-100'
                      : el.tailDirection === 'top-left'
                        ? 'left-4 -top-3.5 -scale-y-100'
                        : 'right-4 -top-3.5 -scale-x-100 -scale-y-100'
                }`}
              >
                {el.kind === 'thought' ? (
                  <>
                    <circle cx="14" cy="4" r="3.5" fill="#FFFFFF" stroke="#111318" strokeWidth="1.8" />
                    <circle cx="8" cy="12" r="2.2" fill="#FFFFFF" stroke="#111318" strokeWidth="1.6" />
                  </>
                ) : (
                  <path
                    d="M 4 0 L 2 16 L 18 0 Z"
                    fill={el.kind === 'shout' ? '#FFF6CC' : '#FFFFFF'}
                    stroke="#111318"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            )}

            {interactive && isSelected && !isEditing && (
              <div
                role="presentation"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragState({
                    kind: 'text-resize',
                    id: el.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: el.x,
                    origY: el.y,
                    origW: el.width,
                    origH: el.height,
                  });
                }}
                className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-[#E5A93B] cursor-nwse-resize"
                title="Drag to resize text box"
              />
            )}
          </div>
        );
      })}

      {/* Folio page number */}
      <div className="pointer-events-none absolute bottom-2 right-3 text-[10px] font-mono tabular-nums text-[#18181B]/45">
        {String(page.pageNumber).padStart(2, '0')}
      </div>
    </div>
  );
}
