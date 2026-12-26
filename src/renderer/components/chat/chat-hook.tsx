import { useEffect, useRef, useState } from "react";
import useChatService from "../../business/service/chat-service";
import { useApplicationStatusStore } from "../../context/application-context";

// How far from the end, in pixels, the transcript still counts as read to it.
const END_DISTANCE = 80;

export const useChatHook = () => {
  const { sendMessageToAgent } = useChatService();
  const { chatMessages, isLoading, pendingApproval, takeExplainEvent } = useApplicationStatusStore();
  const transcriptRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastScrollTop = useRef(0);
  const [atEnd, setAtEnd] = useState(true);
  const atEndRef = useRef(atEnd);
  atEndRef.current = atEnd;

  const scrollToEnd = () => {
    const element = transcriptRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    lastScrollTop.current = element.scrollTop;
  };

  // The transcript follows an answer only while the user has not scrolled up.
  useEffect(() => {
    if (atEnd) scrollToEnd();
  }, [chatMessages, atEnd]);

  // Whoever sends a prompt wants to see what comes of it, an approval above all.
  const lastSentId = chatMessages.findLast(({ sent }) => sent)?.messageId;
  useEffect(() => {
    if (lastSentId) jumpToEnd();
  }, [lastSentId]);

  // An editor of a code block gets its height after the render that adds it, and
  // the prompt field takes its height from the transcript.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (atEndRef.current) scrollToEnd();
    });
    for (const { current } of [transcriptRef, contentRef]) {
      if (current) observer.observe(current);
    }
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const element = transcriptRef.current;
    if (!element) return;
    // A transcript that grew is away from its end too; only a move up is the user's.
    if (element.scrollHeight - element.scrollTop - element.clientHeight < END_DISTANCE) setAtEnd(true);
    else if (element.scrollTop < lastScrollTop.current) setAtEnd(false);
    lastScrollTop.current = element.scrollTop;
  };

  const jumpToEnd = () => {
    scrollToEnd();
    setAtEnd(true);
  };

  // "Explain" of an event opens this page; one picked during a run, or while an
  // approval waits, waits for its end. It is taken from the store, once: StrictMode runs the effect twice.
  useEffect(() => {
    const message = isLoading || pendingApproval ? undefined : takeExplainEvent();
    if (message) {
      sendMessageToAgent(message);
    }
  }, [isLoading, pendingApproval]);

  return { transcriptRef, contentRef, atEnd, onScroll, jumpToEnd };
};
