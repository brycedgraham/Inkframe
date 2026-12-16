import type { DirectorTurnEvent } from '../shared/types.ts';

/**
* Agent activity rows (thoughts, tool calls, tool results) rendered inline in
* the main chat thread so live director work is visible where the conversation
* is. The verbose toggle in the composer filters these rows.
*/
export function AgentActivityFeed({ events }: { events: DirectorTurnEvent[] }) {
  return (
    <div className="space-y-1 font-mono text-[11px] leading-relaxed">
      {events.map((ev, i) => {
        if (ev.type === 'thought') {
          return (
            <div key={i} className="text-[#949BA8] italic break-words">
              ✳ {ev.text}
            </div>
          );
        }
        if (ev.type === 'tool_start') {
          return (
            <div key={i} className="text-[#E5A93B] break-words">
              ▸ {ev.name} <span className="text-[#6E7685]">({JSON.stringify(ev.args).slice(0, 120)})</span>
            </div>
          );
        }
        if (ev.type === 'tool_end') {
          return (
            <div
              key={i}
              className={`break-words ${ev.status === 'ok' ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}
            >
              {ev.status === 'ok' ? '✓' : '✗'} {ev.name} · {ev.summary} · {ev.durationMs}ms
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}