/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The cluster session: a namespace with a Warning event
// (`integration/fixtures`). The chat page of the cluster opens with its
// composer and lists the agent's tools, "Configure agent" opens the
// preferences while no API key is set, and the row of the event carries the
// extension's "Ask AI" item. The session disconnects the kind cluster, sets
// up the objects, connects the cluster again, and leaves it disconnected; it
// does not depend on another test file having run.
//
// With a model endpoint (LLM_API_URL, LLM_API_KEY and LLM_API_MODEL, from the
// environment or a local `.env`), the session sets it in the preferences, one
// prompt gets an answer that needs a tool call, and the dialog of "Ask AI" of the
// event sends its prompt and gets an answer. Without one, the prompts are skipped
// and no API key is saved.
//
// With a key and a model of Anthropic (ANTHROPIC_API_KEY, ANTHROPIC_API_MODEL, and
// ANTHROPIC_API_URL for another endpoint with its API) or of Google Gemini
// (GEMINI_API_KEY and GEMINI_API_MODEL), a prompt goes through that API too. The
// free plan of Google has limits, and its models are overloaded at times, which
// skips the test; any other error fails it.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  anthropicEndpoint,
  appReady,
  askAgent,
  clearChat,
  clickMenuItem,
  configureAgentButton,
  connectApp,
  disconnectKindCluster,
  geminiEndpoint,
  hideTools,
  installExtension,
  isProviderLimit,
  modelEndpoint,
  openChat,
  openEventsPage,
  openExtensionPreferences,
  openKindCluster,
  openRowMenu,
  profileDirectory,
  profileFilesWith,
  savedPreferences,
  selectModel,
  sentMessage,
  setModelPreferences,
  setProviderEnabled,
  setUpCluster,
  showTools,
  tearDownCluster,
  testEventMessage,
  waitForAnswer,
  waitForExtensionPreferences,
  waitForMenuItem,
} from "./extension-helpers";

import type { Frame } from "playwright";

import type { AppSession } from "./extension-helpers";

// A prompt and an answer may take a few minutes each.
const promptTimeout = 10 * 60 * 1000;

const toolPrompt = "List the names of the namespaces of this cluster, one per line, with the freelens_resources tool.";

describe.skipIf(!(await appReady({ cluster: true })))("chat and menu items", () => {
  let session: AppSession | undefined;
  let frame: Frame;

  const app = () => {
    if (!session) {
      throw new Error("The app is not connected");
    }

    return session;
  };

  beforeAll(
    async () => {
      session = await connectApp();
      await disconnectKindCluster(session);
      setUpCluster();
      await installExtension(session);
      frame = await openKindCluster(session);
    },
    10 * 60 * 1000,
  );

  afterAll(
    async () => {
      let errors: string[] = [];

      try {
        // The errors first: the app refreshes the cluster while it disconnects,
        // and logs errors of its own when the refresh loses the race.
        errors = (await session?.stopCollecting()) ?? [];

        // The cluster then: the Events page watches the test event, which is
        // deleted next.
        if (session) {
          await disconnectKindCluster(session);
        }

        await session?.close();
      } finally {
        tearDownCluster();
      }

      expect(errors).toEqual([]);
    },
    10 * 60 * 1000,
  );

  // The first view of the cluster, so that the chat page loads its transcript,
  // its pricing and its tools itself, under React.StrictMode in Freelens dev.
  it("opens the chat page with its composer", async () => {
    await openChat(frame);
  });

  it("lists the tools of the agent", async () => {
    await openChat(frame);

    const tools = await showTools(frame);

    await tools.getByText("freelens_resources", { exact: true }).waitFor();
    await hideTools(frame);
  });

  // The preferences render in the root frame, over the cluster frame, so a
  // test that opens them shows the cluster again also when it fails.
  it('opens the preferences with "Configure agent" while no API key is set', async () => {
    try {
      await setModelPreferences(app(), undefined);
      frame = await openKindCluster(app());
      await openChat(frame);
      await configureAgentButton(frame).click();
      await waitForExtensionPreferences(app());
    } finally {
      frame = await openKindCluster(app());
    }
  });

  it.skipIf(!modelEndpoint)(
    "answers a prompt with a tool call",
    async () => {
      if (!modelEndpoint) {
        return;
      }

      try {
        await setModelPreferences(app(), modelEndpoint);
      } finally {
        frame = await openKindCluster(app());
      }

      await openChat(frame);
      await selectModel(frame, modelEndpoint);
      await clearChat(frame);

      const answer = await askAgent(frame, toolPrompt, "integration-tests");

      expect(answer).toContain("integration-tests");
    },
    promptTimeout,
  );

  // After a request, for which the frame got the token, and main the key.
  it.skipIf(!modelEndpoint || !profileDirectory)("keeps the API key and the token of the bridge off the disk", () => {
    if (!modelEndpoint || !profileDirectory) {
      return;
    }

    expect(profileFilesWith(profileDirectory, modelEndpoint.apiKey)).toEqual([]);
    expect(savedPreferences(profileDirectory)).toMatchObject({
      openAIKey: "",
      savedKeys: ["open-ai"],
      aiProxyToken: null,
    });
  });

  it('shows "Ask AI" in the menu of the row of a Warning event', async () => {
    const row = await openEventsPage(frame);
    const menu = await openRowMenu(frame, row);

    await waitForMenuItem(frame, menu, "Ask AI");
  });

  it.skipIf(!modelEndpoint)(
    'explains the event with "Ask AI"',
    async () => {
      await openChat(frame);
      await clearChat(frame);

      const row = await openEventsPage(frame);
      const menu = await openRowMenu(frame, row);

      await clickMenuItem(menu, "Ask AI");

      const dialog = frame.getByRole("dialog", { name: "Ask AI" });

      await dialog.getByRole("button", { name: "Ask AI", exact: true }).click();
      await sentMessage(frame, testEventMessage).waitFor();

      const answer = await waitForAnswer(frame);

      expect(answer.trim()).not.toBe("");
    },
    promptTimeout,
  );

  // The last ones, as each leaves the model of its provider selected and the
  // provider turned off, with which the chat asks to configure the agent.
  for (const [provider, endpoint] of [
    ["Anthropic", anthropicEndpoint],
    ["Google Gemini", geminiEndpoint],
  ] as const) {
    it.skipIf(!endpoint)(
      `answers a prompt with a tool call through the API of ${provider}`,
      async ({ skip }) => {
        if (!endpoint) {
          return;
        }

        try {
          await setModelPreferences(app(), endpoint);
          frame = await openKindCluster(app());
          await openChat(frame);
          await selectModel(frame, endpoint);
          await clearChat(frame);

          const answer = await askAgent(frame, toolPrompt, "integration-tests");

          expect(answer).toContain("integration-tests");

          if (profileDirectory) {
            expect(profileFilesWith(profileDirectory, endpoint.apiKey)).toEqual([]);
          }
        } catch (error) {
          if (provider === "Google Gemini" && isProviderLimit(error)) {
            console.warn(`Google limits the requests or is overloaded, so the test is skipped: ${error}`);
            skip("Google limits the requests or is overloaded");
          }

          throw error;
        } finally {
          await openExtensionPreferences(app());
          await setProviderEnabled(app(), provider, false);
          frame = await openKindCluster(app());
        }
      },
      promptTimeout,
    );
  }
});
