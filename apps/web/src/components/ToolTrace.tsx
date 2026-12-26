"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, ShieldAlert, Wrench } from "lucide-react";

interface ToolInvocationLike {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  state: string;
  result?: unknown;
}

function parseResultPayload(result: unknown): { isError: boolean; pretty: string } {
  if (!result) return { isError: false, pretty: "" };
  try {
    if (typeof result === "object" && result !== null && "content" in result) {
      const r = result as { isError?: boolean; content?: Array<{ text?: string }> };
      const text = r.content?.[0]?.text ?? JSON.stringify(result, null, 2);
      const isError =
        Boolean(r.isError) ||
        text.includes("ALLERGEN_VIOLATION") ||
        text.includes("DIET_VIOLATION") ||
        text.includes("RESTAURANT_CLOSED") ||
        text.includes("HIGH_VALUE_CONFIRMATION_REQUIRED");
      return { isError, pretty: text };
    }
    const str = typeof result === "string" ? result : JSON.stringify(result, null, 2);
    return { isError: str.includes("VIOLATION"), pretty: str };
  } catch {
    return { isError: false, pretty: String(result) };
  }
}

export function ToolTrace({ invocations }: { invocations: ToolInvocationLike[] }) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  if (!invocations || invocations.length === 0) return null;

  return (
    <div className="mt-2 space-y-1.5">
      {invocations.map((inv) => {
        const expanded = Boolean(openIds[inv.toolCallId]);
        const done = inv.state === "result";
        const parsed = done ? parseResultPayload(inv.result) : { isError: false, pretty: "" };

        return (
          <div
            key={inv.toolCallId}
            className={`rounded-lg border text-xs ${
              parsed.isError
                ? "border-amber-300 bg-amber-50/70"
                : "border-zinc-200 bg-zinc-50"
            }`}
          >
            <button
              type="button"
              onClick={() =>
                setOpenIds((prev) => ({ ...prev, [inv.toolCallId]: !prev[inv.toolCallId] }))
              }
              className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-zinc-700 truncate">
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                )}
                <Wrench className="w-3 h-3 shrink-0 text-[#fc8019]" />
                <span>{inv.toolName}</span>
                {Object.keys(inv.args || {}).length > 0 && (
                  <span className="text-zinc-400 truncate max-w-[200px]">
                    ({JSON.stringify(inv.args)})
                  </span>
                )}
              </span>

              <span className="shrink-0 flex items-center gap-1">
                {!done ? (
                  <span className="text-[10px] text-zinc-500 animate-pulse">running...</span>
                ) : parsed.isError ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                    <ShieldAlert className="w-3 h-3" />
                    GUARDRAIL
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                    <CheckCircle2 className="w-3 h-3" />
                    OK
                  </span>
                )}
              </span>
            </button>

            {expanded && (
              <div className="px-3 pb-2.5 pt-1 border-t border-zinc-200/70 space-y-1.5">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                    Input Args
                  </div>
                  <pre className="text-[11px] font-mono text-zinc-700 overflow-x-auto max-h-32 bg-white p-1.5 rounded border border-zinc-100">
                    {JSON.stringify(inv.args, null, 2)}
                  </pre>
                </div>
                {done && (
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                      MCP Response
                    </div>
                    <pre className="text-[11px] font-mono text-zinc-700 overflow-x-auto max-h-48 bg-white p-1.5 rounded border border-zinc-100 whitespace-pre-wrap">
                      {parsed.pretty.slice(0, 2500)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
