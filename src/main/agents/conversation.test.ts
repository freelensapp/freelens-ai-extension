import { describe, expect, it } from "vitest";
import {
  answerApproval,
  approvalPosition,
  approximateConversationTokens,
  closeUnfinishedCalls,
  DENIED_REASON,
  findPendingApprovals,
  INTERRUPTED_RESULT,
  NOT_RUN_REASON,
  promptMessages,
  resumeConversation,
  toHistoryMessages,
  trimHistory,
} from "./conversation";

import type { ModelMessage } from "ai";

// A turn whose tool call waits on an approval, as the AI SDK stores it.
const waiting: ModelMessage[] = [
  { role: "user", content: "delete web" },
  {
    role: "assistant",
    content: [
      { type: "text", text: "Deleting." },
      { type: "tool-call", toolCallId: "call-1", toolName: "freelens_delete_resource", input: { name: "web" } },
      { type: "tool-approval-request", approvalId: "approval-1", toolCallId: "call-1" },
    ],
  },
];

// A step with two calls that wait on their approvals.
const waitingTwice: ModelMessage[] = [
  { role: "user", content: "delete web and db" },
  {
    role: "assistant",
    content: ["1", "2"].flatMap((id) => [
      { type: "tool-call" as const, toolCallId: `call-${id}`, toolName: "freelens_delete_resource", input: { id } },
      { type: "tool-approval-request" as const, approvalId: `approval-${id}`, toolCallId: `call-${id}` },
    ]),
  },
];

const first = (messages: ModelMessage[]) => {
  const [pending] = findPendingApprovals(messages);
  if (!pending) throw new Error("no pending approval");
  return pending;
};

const outputs = (messages: ModelMessage[] | undefined) =>
  (messages ?? []).flatMap((message) =>
    message.role === "tool"
      ? message.content.flatMap((part) => (part.type === "tool-result" ? [[part.toolCallId, part.output]] : []))
      : [],
  );

describe("findPendingApprovals", () => {
  it("finds an approval request without an answer, with its tool call", () => {
    expect(findPendingApprovals(waiting)).toEqual([
      { approvalId: "approval-1", toolCallId: "call-1", toolName: "freelens_delete_resource", input: { name: "web" } },
    ]);
  });

  it("finds nothing once the approval is answered, or in a conversation without one", () => {
    expect(findPendingApprovals(answerApproval(waiting, first(waiting), true))).toEqual([]);
    expect(findPendingApprovals([{ role: "user", content: "hi" }])).toEqual([]);
    expect(findPendingApprovals([])).toEqual([]);
  });
});

describe("answerApproval", () => {
  it("appends the answer as a tool message", () => {
    const answered = answerApproval(waiting, first(waiting), false);

    expect(answered.at(-1)).toEqual({
      role: "tool",
      content: [{ type: "tool-approval-response", approvalId: "approval-1", approved: false, reason: DENIED_REASON }],
    });
  });

  it("adds the answer to the last message when it is a tool message, which the AI SDK reads alone", () => {
    const withResult: ModelMessage[] = [
      ...waiting,
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call-0",
            toolName: "freelens_cluster_version",
            output: { type: "json", value: [] },
          },
        ],
      },
    ];

    const answered = answerApproval(withResult, first(withResult), true);

    expect(answered).toHaveLength(3);
    expect(answered.at(-1)?.content).toEqual([
      expect.objectContaining({ type: "tool-result", toolCallId: "call-0" }),
      { type: "tool-approval-response", approvalId: "approval-1", approved: true },
    ]);
  });
});

describe("closeUnfinishedCalls", () => {
  it("denies a pending approval and closes its tool call with a result", () => {
    const closed = closeUnfinishedCalls(waiting);

    expect(closed.at(-1)).toEqual({
      role: "tool",
      content: [
        { type: "tool-approval-response", approvalId: "approval-1", approved: false, reason: DENIED_REASON },
        {
          type: "tool-result",
          toolCallId: "call-1",
          toolName: "freelens_delete_resource",
          output: { type: "execution-denied", reason: DENIED_REASON },
        },
      ],
    });
    expect(findPendingApprovals(closed)).toEqual([]);
  });

  it("leaves a conversation without a pending approval as it is", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "hi" }];
    expect(closeUnfinishedCalls(messages)).toEqual(messages);
  });
});

describe("trimHistory", () => {
  const turns = (count: number): ModelMessage[] =>
    Array.from({ length: count }, (_, index): ModelMessage[] => [
      { role: "user", content: `turn ${index + 1}` },
      { role: "assistant", content: `answer ${index + 1}` },
    ]).flat();

  it("keeps the last turns from their user message, so a tool call keeps its result", () => {
    expect(trimHistory(turns(4), 2)).toEqual(turns(4).slice(4));
    expect(trimHistory([...waiting, ...turns(1)], 2)).toEqual([...waiting, ...turns(1)]);
  });

  it("keeps a shorter conversation as it is", () => {
    expect(trimHistory(turns(2), 5)).toEqual(turns(2));
  });
});

describe("promptMessages", () => {
  it("is the prompt, after the summary of a compacted session", () => {
    expect(promptMessages({ kind: "message", text: "hi" })).toEqual([{ role: "user", content: "hi" }]);
    expect(promptMessages({ kind: "message", text: "hi", summary: "earlier" })).toEqual([
      { role: "user", content: "Summary of the earlier (compacted) conversation:\nearlier" },
      { role: "user", content: "hi" },
    ]);
  });
});

describe("the text of a conversation", () => {
  const conversation: ModelMessage[] = [
    ...waiting,
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-1",
          toolName: "freelens_delete_resource",
          output: { type: "text", value: "deleted" },
        },
      ],
    },
  ];

  it("counts the text, the tool inputs and the tool outputs the next request re-sends", () => {
    // Per message: "delete web" (10 characters), "Deleting." with '{"name":"web"}'
    // (9 + 14) and "deleted" (7), at four characters per token, rounded up.
    expect(approximateConversationTokens(conversation)).toBe(3 + 6 + 2);
  });

  it("is a turn per message for the summary of a compaction", () => {
    expect(toHistoryMessages(conversation)).toEqual([
      { role: "user", content: "delete web" },
      { role: "assistant", content: 'Deleting.{"name":"web"}' },
      { role: "tool", content: "deleted" },
    ]);
  });
});

describe("approvalPosition", () => {
  it("counts the approvals of the step, answered ones included", () => {
    expect(approvalPosition(waiting)).toEqual({ index: 1, total: 1 });
    expect(approvalPosition(waitingTwice)).toEqual({ index: 1, total: 2 });
    expect(approvalPosition(answerApproval(waitingTwice, first(waitingTwice), true))).toEqual({ index: 2, total: 2 });
  });
});

describe("closeUnfinishedCalls, for a step with several calls", () => {
  it("reports an approved call that never ran as not run, and denies the open one", () => {
    const closed = closeUnfinishedCalls(answerApproval(waitingTwice, first(waitingTwice), true));

    expect(outputs(closed)).toEqual([
      ["call-1", { type: "execution-denied", reason: NOT_RUN_REASON }],
      ["call-2", { type: "execution-denied", reason: DENIED_REASON }],
    ]);
  });

  it("reports an approved call that was cut off as interrupted, not as done or denied", () => {
    expect(outputs(closeUnfinishedCalls(answerApproval(waiting, first(waiting), true)))).toEqual([
      ["call-1", { type: "error-text", value: INTERRUPTED_RESULT }],
    ]);
  });
});

describe("resumeConversation", () => {
  it("answers the approval it names", () => {
    expect(resumeConversation(waiting, "approval-1", true)).toEqual(answerApproval(waiting, first(waiting), true));
  });

  it("does not give a repeated answer to the next approval", () => {
    const answered = answerApproval(waitingTwice, first(waitingTwice), true);

    const resumed = resumeConversation(answered, "approval-1", true);

    expect(resumed).toEqual(answered);
    expect(findPendingApprovals(resumed ?? [])).toMatchObject([{ approvalId: "approval-2" }]);
  });

  it("closes a call that was cut off, so that a repeated answer cannot run it again", () => {
    const resumed = resumeConversation(answerApproval(waiting, first(waiting), true), "approval-1", true);

    expect(outputs(resumed)).toEqual([["call-1", { type: "error-text", value: INTERRUPTED_RESULT }]]);
  });

  it("has nothing to answer after a clear, for another approval, or once the turn is complete", () => {
    const complete: ModelMessage[] = [
      ...closeUnfinishedCalls(answerApproval(waiting, first(waiting), true)),
      { role: "assistant", content: "Done." },
    ];

    expect(resumeConversation([], "approval-1", true)).toBeUndefined();
    expect(resumeConversation(waiting, "approval-9", true)).toBeUndefined();
    expect(resumeConversation(complete, "approval-1", true)).toBeUndefined();
  });
});
