import { Agent } from "@openai/agents";

import type { AgentContext } from "@/lib/agent/context";
import {
  addNoteTool,
  createCommitmentTool,
  getCommitmentTool,
  listCommitmentsTool,
  updateCommitmentTool,
} from "@/lib/agent/tools/commitments";
import { findFreeBlocksTool, listCalendarEventsTool } from "@/lib/agent/tools/calendar";
import { env } from "@/lib/env";

/**
 * One agent. No handoffs, no router, and deliberately no `outputType` — the final output
 * is plain text for Telegram. Forcing a structured reply is the fastest way to turn a
 * conversation back into a form.
 */
export function buildAgent(): Agent<AgentContext, "text"> {
  return new Agent<AgentContext, "text">({
    name: "Shiori",
    // Already resolved from Langfuse (or the in-code fallback) before the run started.
    instructions: (runContext) => runContext.context.instructions,
    model: env.model,
    modelSettings: {
      // This model family defaults to `none`, which would silently disable reasoning.
      reasoning: { effort: env.reasoningEffort },
      // Overflow insurance. Sessions roll long before this, so it should never fire;
      // if it ever does, OpenAI compacts the request rather than us slicing history.
      contextManagement: [
        { type: "compaction", compactThreshold: env.compactThresholdTokens },
      ],
    },
    tools: [
      listCommitmentsTool,
      getCommitmentTool,
      createCommitmentTool,
      updateCommitmentTool,
      addNoteTool,
      listCalendarEventsTool,
      findFreeBlocksTool,
    ],
  });
}

// Building the agent is cheap, but the tool schemas are converted on construction, so
// keep one instance per process.
const globalForAgent = globalThis as unknown as { shioriAgent?: Agent<AgentContext, "text"> };

export function agent(): Agent<AgentContext, "text"> {
  if (!globalForAgent.shioriAgent) {
    globalForAgent.shioriAgent = buildAgent();
  }
  return globalForAgent.shioriAgent;
}
