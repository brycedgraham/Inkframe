import React, { useState } from 'react';
import { ImageOff } from 'lucide-react';

interface StudioImageProps {
  src?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  fallbackTitle?: string;
  onRetry?: () => void;
  /** Render immediately instead of deferring until near-viewport (active artboards). */
  eager?: boolean;
}

export function StudioImage({ src, alt, className = '', style, fallbackTitle, onRetry, eager = false }: StudioImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-2 bg-[#16181D] text-[#949BA8] p-4 text-center ${className}`}
        style={style}
      >
        <ImageOff className="w-5 h-5 text-[#646B78]" />
        <span className="text-xs font-medium text-[#949BA8] line-clamp-2">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => {
        setFailed(true);
        onRetry?.();
      }}
      className={className}
      style={style}
      draggable={false}
    />
  );
}
