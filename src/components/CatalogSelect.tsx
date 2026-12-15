import { useState } from 'react';
import type { SwarmModelItem } from '../shared/types.ts';

interface CatalogSelectProps {
  items: SwarmModelItem[];
  value: string;
  onChange: (name: string) => void;
  emptyLabel: string;
  className?: string;
  selectClassName?: string;
}

export function CatalogSelect({
  items,
  value,
  onChange,
  emptyLabel,
  className,
  selectClassName,
}: CatalogSelectProps) {
  const [prefix, setPrefix] = useState('');
  const q = prefix.trim().toLowerCase();
  const filtered = q ? items.filter((i) => i.name.toLowerCase().startsWith(q)) : items;
  const selectedVisible = !value || filtered.some((i) => i.name === value);

  return (
    <span className={`flex items-center gap-1.5 ${className ?? ''}`}>
      <input
        type="text"
        value={prefix}
        onChange={(e) => setPrefix(e.target.value)}
        placeholder="Similar: Krea2/People"
        title="Only list entries whose path starts with this prefix"
        className="w-32 bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2 py-1 text-[11px] font-mono text-[#F3F4F6] placeholder-[#646B78] outline-none"
      />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`min-w-0 max-w-full ${selectClassName ?? ''}`}
      >
        <option value="">{emptyLabel}</option>
        {!selectedVisible && (
          <option value={value}>
            {value.length > 100 ? `${value.slice(0, 99)}…` : value}
          </option>
        )}
        {filtered.map((i) => {
          const text = `${i.title} (${i.name})`;
          return (
            <option key={i.name} value={i.name}>
              {text.length > 100 ? `${text.slice(0, 99)}…` : text}
            </option>
          );
        })}
      </select>
    </span>
  );
}