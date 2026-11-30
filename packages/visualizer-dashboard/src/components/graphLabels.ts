import type { GraphNodeData } from "./graphLayout.js";

/** Produces the user-facing node text without changing its stored status. */
export function getNodeLabel(node: GraphNodeData): string {
  const status =
    node.status === "unverified" ? "NEEDS TESTING" :
    node.status === "neutral" ? "NOT RATED" : node.status.toUpperCase();
  const reason = node.failureReason
    ? `\n${node.status === "unverified" ? "Testing note: " : "❌ "}${node.failureReason}`
    : "";
  // Neutral page nodes identify caller files; they are not file-wide ratings.
  if (node.status === "neutral" && node.type === "page") {
    return `${node.label}\nCaller file${reason}`;
  }
  return `${node.label}\nStatus: ${status}${reason}`;
}

