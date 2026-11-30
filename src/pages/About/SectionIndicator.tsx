import React, { useRef, useState, useCallback } from 'react';

interface SectionIndicatorProps {
  activeSection: number;
  scrollProgress: number;
  onSelectSection: (index: number) => void;
  onScrubProgress: (ratio: number) => void;
}

const SECTIONS = [
  { index: 0, title: '' },
  { index: 1, title: 'FOUNDATIONS & RHYTHM' },
  { index: 2, title: 'INTERFACE ARCHITECTURE' },
  { index: 3, title: 'DISCIPLINES ORBIT' },
  { index: 4, title: 'OUTREACH & CONNECT' }
];

const ITEM_HEIGHT = 64;

export const SectionIndicator: React.FC<SectionIndicatorProps> = ({
  activeSection,
  scrollProgress,
  onSelectSection,
  onScrubProgress
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const dragStartYRef = useRef(0);
  const didDragRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);

  const scrubFromClientY = useCallback((clientY: number) => {
    const el = wrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const usableTop = rect.top + ITEM_HEIGHT * 0.5;
    const usableSpan = Math.max(1, rect.height - ITEM_HEIGHT);
    const ratio = Math.max(0, Math.min(1, (clientY - usableTop) / usableSpan));
    onScrubProgress(ratio);
  }, [onScrubProgress]);

  const clampedProgress = Math.max(0, Math.min(SECTIONS.length - 1, scrollProgress));

  return (
    <aside
      className={`o-about-section-indicator ${isDragging ? 'is-dragging' : ''}`}
      aria-label="Page Sections Navigation"
    >
      <div
        ref={wrapperRef}
        className="line-wrapper"
        onPointerDown={(e) => {
          isDraggingRef.current = true;
          didDragRef.current = false;
          dragStartYRef.current = e.clientY;
          setIsDragging(true);
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        }}
        onPointerMove={(e) => {
          if (!isDraggingRef.current) return;
          if (Math.abs(e.clientY - dragStartYRef.current) > 4) {
            didDragRef.current = true;
            scrubFromClientY(e.clientY);
          }
        }}
        onPointerUp={(e) => {
          if (!isDraggingRef.current) return;
          isDraggingRef.current = false;
          setIsDragging(false);
          try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
          if (didDragRef.current) {
            scrubFromClientY(e.clientY);
          }
        }}
        onPointerCancel={() => {
          isDraggingRef.current = false;
          setIsDragging(false);
        }}
      >
        {SECTIONS.map((sec) => (
          <div
            key={sec.index}
            className={`o-about-section-indicator-item ${activeSection === sec.index ? 'is-active' : ''}`}
            data-sec-idx={sec.index}
            role="button"
            tabIndex={0}
            onClick={() => {
              if (!didDragRef.current) onSelectSection(sec.index);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectSection(sec.index);
              }
            }}
          >
            <span className="item-indicator" />
            {sec.title && <span className="item-title">{sec.title}</span>}
          </div>
        ))}
        <div
          className="current-section-indicator"
          style={{
            transform: `translate3d(0, ${(clampedProgress * ITEM_HEIGHT).toFixed(2)}px, 0)`
          }}
        />
      </div>
    </aside>
  );
};
