/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The code the integration test sessions share. The sessions attach to
// Freelens started with `pnpm dev` from a freelensapp/freelens checkout, over
// the Chrome DevTools Protocol port that script opens, and drive its renderer
// with Playwright. Its name does not match `*.tests.ts`, so Vitest does not
// collect it as a test file.

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { chromium } from "playwright";

import type { Browser, ConsoleMessage, Frame, Locator, Page } from "playwright";

export const extensionName = "@freelensapp/ai-extension";

// The root of this checkout, installed in place and read for the fixtures.
const extensionDir = path.resolve(import.meta.dirname, "..", "..");

// The test objects: a namespace, and a Warning event in it.
const fixturesDir = path.join(extensionDir, "integration", "fixtures");

// The CDP endpoint of Freelens dev: `pnpm dev` of Freelens starts Electron
// with `--remoteDebuggingPort 9223`.
const cdpUrl = process.env.FREELENS_CDP_URL || "http://127.0.0.1:9223";

// The log of the main process, which CDP does not carry: the output of
// `pnpm dev` of Freelens, or its `lens.log`. Without it only the renderer's
// errors are checked.
const mainLogFile = process.env.FREELENS_MAIN_LOG;

// The kind cluster the sessions run against.
export const kindClusterName = process.env.TEST_KIND_CLUSTER_NAME || "kind";

// The namespace of the test objects, created by the fixtures.
const testNamespace = "integration-tests";

// The message of the test event, which its row on the Events page shows.
export const testEventMessage = "The integration tests of the extension created this event.";

// The package name with `@` dropped and `/` turned into `--`
// (`sanitizeExtensionName` in Freelens's `lens-extension.ts`).
const sanitizedExtensionId = extensionName.replace("@", "").replace("/", "--");

// The route of the chat page: the `id` of its `clusterPages` registration
// (`MAIN_PAGE_ID`), after the sanitized package name.
const chatPageUrl = `/extension/${sanitizedExtensionId}/ai-extension-main-page`;

// The title and the label of the first input of the extension's
// `appPreferences` entry.
const preferencesTitle = "Freelens AI Settings";
const preferencesInputLabel = "OpenAI API key";

// The placeholders of the base URLs of the providers, which are their defaults.
const baseUrlPlaceholders = {
  OpenAI: "https://api.openai.com/v1",
  Anthropic: "https://api.anthropic.com/v1",
  "Google Gemini": "https://generativelanguage.googleapis.com/v1beta",
};

// The placeholder of the chat's composer.
const composerPlaceholder = "Write a message about this cluster...";

const viewTimeout = { timeout: 60 * 1000 };

const ansiEscapePattern = /\u001b\[[0-9;]*m/g;

// The Kubernetes proxy of Freelens logs a request that the renderer aborts as
// an error. Freelens dev renders in React.StrictMode, which mounts every view
// twice and aborts the requests of the first mount, so the line comes and goes
// with the timing of a run. It names no request, and says nothing about the
// extension.
const abortedProxyRequestPattern = /proxy_server\.go:\d+\] Error while proxying request: context canceled$/;

// A cluster frame opens on the host's Cluster Overview, which asks for the
// metrics of the nodes, as the Pods and Nodes pages ask for theirs. kind serves
// no `metrics.k8s.io`, and Chromium logs the 404, or a 503 while the cluster
// connects, as a console error, depending on how long the Overview stays open.
// It says nothing about the extension.
const missingMetricsPattern =
  /^Failed to load resource: the server responded with a status of (?:404|503) \(\) \(https:\/\/[^/]+\/api-kube\/apis\/metrics\.k8s\.io\//;

// Freelens dev serves the renderer's modules from the Vite dev server through
// a route of its main process, which logs a request that fails as a warning:
// its keep-alive agent at times reuses a socket that the dev server is closing,
// and the request fails with ECONNRESET. The route answers it with a 502, which
// Chromium logs as "Failed to load resource"; such an error is left out when
// the main log has the failed request for its URL. When the module belongs to
// Monaco's editor worker, which a YAML view starts, the worker does not load,
// and Monaco rethrows its `error` event, an `Event` without a stack. Such a
// page error is left out when the main log has a failed request. When the
// module belongs to the cluster frame, the frame does not render, and
// `openKindCluster` loads it again. None of it says anything about the
// extension.
const devFileRouteFailurePattern = /\[DEV-FILE-ROUTE\]: request for (\S+) failed: /;

const badGatewayPattern = /^Failed to load resource: the server responded with a status of 502\b/;

// What the chat says when the provider of the model limits the requests of the key
// or is overloaded (`describe-error.ts`; the second one is the text of Google).
const providerLimitPattern = /is overloaded or limits your requests|exceeded your current quota/i;

/** Whether a prompt failed because of a limit or the load of the provider, and not of the extension. */
export const isProviderLimit = (error: unknown) => error instanceof Error && providerLimitPattern.test(error.message);

/** The path of a URL, without its query, as the dev file route logs it. */
const urlPath = (url: string) => (URL.canParse(url) ? new URL(url).pathname : url.replace(/[?#].*$/, ""));

/**
 * A connection to Freelens dev, with the errors that either process logs.
 */
export interface AppSession {
  browser: Browser;
  /** The root frame's page, where the catalog, the extensions and the preferences render. */
  window: Page;
  /** The errors logged so far. */
  errors(): string[];
  /** The paths of the requests that the dev file route failed so far, in order, one entry per failure. */
  devFileRouteFailures(): string[];
  /** Stops collecting errors; returns every error logged until then. */
  stopCollecting(): Promise<string[]>;
  /** Stops collecting errors, unless stopped already, and closes the connection; returns every error collected. */
  close(): Promise<string[]>;
}

/**
 * Whether Freelens dev answers on its CDP endpoint and the kind cluster is
 * reachable. Outside CI a session skips with a warning otherwise; in CI the
 * run fails, so that a mistake in the workflow does not turn into a silent
 * skip.
 */
export async function appReady({ cluster }: { cluster: boolean }): Promise<boolean> {
  let reason: string | undefined;

  try {
    const response = await fetch(new URL("/json/version", cdpUrl), { signal: AbortSignal.timeout(5000) });

    if (!response.ok) {
      reason = `${cdpUrl} answered ${response.status}`;
    }
  } catch (error) {
    reason = `Freelens dev does not answer on ${cdpUrl}: ${error instanceof Error ? error.message : error}`;
  }

  if (!reason && cluster) {
    if (spawnSync("kubectl", ["--context", `kind-${kindClusterName}`, "get", "--raw", "/readyz"]).status !== 0) {
      reason = `the kind cluster ${kindClusterName} is not reachable`;
    }
  }

  if (!reason) {
    return true;
  }

  if (process.env.CI) {
    throw new Error(`Cannot run the integration tests: ${reason}`);
  }

  console.warn(`Skipping the integration tests: ${reason}`);

  return false;
}

/**
 * Describes the arguments of a console message, read in the page: an `Error`
 * by its stack, an `ErrorEvent` by its message, location and error, another
 * `Event` by its type and target, anything else as JSON.
 */
async function describeConsoleArgs(msg: ConsoleMessage): Promise<string> {
  const descriptions = await Promise.all(
    msg.args().map((arg) =>
      arg
        .evaluate((value) => {
          if (value instanceof Error) {
            return value.stack ?? `${value.name}: ${value.message}`;
          }

          if (value instanceof ErrorEvent) {
            const stack = value.error instanceof Error ? ` ${value.error.stack}` : "";

            return `${value.type} event: ${value.message} (${value.filename}:${value.lineno}:${value.colno})${stack}`;
          }

          if (value instanceof Event) {
            return `${value.type} event of ${value.target?.constructor.name ?? "no target"}`;
          }

          try {
            return JSON.stringify(value) ?? String(value);
          } catch {
            return String(value);
          }
        })
        .catch((error) => `<argument not readable: ${error instanceof Error ? error.message : error}>`),
    ),
  );

  // A message of the browser itself, such as a resource or a worker that
  // failed to load, has no arguments; its time ties it to the main log.
  return descriptions.length
    ? descriptions.join(" ")
    : `<empty message without arguments, at ${new Date(msg.timestamp()).toISOString()}>`;
}

/**
 * Collects the errors of the renderer's console, of every frame, and the
 * lines of the main log written after the session started.
 */
function collectErrors(window: Page) {
  const errorLogs: string[] = [];
  const pendingDescriptions: Promise<void>[] = [];
  // The thrown `Event`s, kept apart until the main log tells whether the dev
  // file route failed a request.
  const workerLoadErrors: string[] = [];
  // The 502s, kept apart until the main log tells whether the dev file route
  // failed the request for their URL.
  const badGatewayErrors: { path: string; text: string }[] = [];
  // The paths of the requests that the dev file route failed.
  const devFileRouteFailures: string[] = [];
  let mainLogOffset = mainLogFile && fs.existsSync(mainLogFile) ? fs.statSync(mainLogFile).size : 0;

  // Chromium logs every response that is not a success as "Failed to load
  // resource", whose text has no URL, so the location of the message is added.
  // The text of a message is the preview of its arguments: the class name of
  // an object, such as `ErrorEvent`, or nothing at all. Such a message is
  // described from its arguments, read from the page after the event, and
  // `settle()` waits for that. A message of a worker names the worker.
  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() === "error") {
      const { url, lineNumber, columnNumber } = msg.location();
      const worker = msg.worker();
      const location = `${url ? ` (${url}:${lineNumber}:${columnNumber})` : ""}${worker ? ` (worker ${worker.url()})` : ""}`;
      const text = msg.text().replaceAll(ansiEscapePattern, "");

      if (missingMetricsPattern.test(`${text}${location}`)) {
        return;
      }

      // The chat shows the same error, which fails the test of the prompt, or
      // skips it where a limit is expected.
      if (providerLimitPattern.test(text)) {
        return;
      }

      if (url && badGatewayPattern.test(text)) {
        badGatewayErrors.push({ path: urlPath(url), text: `[renderer] ${text}${location}` });

        return;
      }

      const index = errorLogs.push(`[renderer] ${text}${location}`) - 1;

      if (!text.trim() || /^[A-Z]\w*$/.test(text)) {
        pendingDescriptions.push(
          describeConsoleArgs(msg).then((description) => {
            errorLogs[index] = `[renderer] ${description}${location}`;
          }),
        );
      }
    }
  };

  // Playwright gives an uncaught value that is not an `Error`, such as an
  // `Event`, an empty stack and its description as the message, so such an
  // error is described by its name and message, and its time ties it to the
  // main log.
  const onPageError = (error: Error) => {
    if (error.stack) {
      errorLogs.push(`[renderer] ${error.stack}`);

      return;
    }

    const description = [error.name, error.message].filter(Boolean).join(": ") || "<empty>";
    const text = `[renderer] uncaught ${description} without a stack, at ${new Date().toISOString()}`;

    if (error.message === "Event" && !error.name) {
      workerLoadErrors.push(text);
    } else {
      errorLogs.push(text);
    }
  };

  // A line of the main log starts with its level, in the file and on the
  // console alike, after the task prefix that turbo adds to the output of
  // `pnpm dev` when it streams it (`freelens:dev: `). Electron writes a message
  // that IPC cannot send to stderr, outside the logger, as `Error sending from
  // webContents:` or `webFrameMain:`; it is on the console only.
  const readMainLog = () => {
    if (!mainLogFile || !fs.existsSync(mainLogFile)) {
      return;
    }

    const size = fs.statSync(mainLogFile).size;

    // A rotated log starts again from the beginning.
    if (size < mainLogOffset) {
      mainLogOffset = 0;
    }

    if (size === mainLogOffset) {
      return;
    }

    const fd = fs.openSync(mainLogFile, "r");

    try {
      const buffer = Buffer.alloc(size - mainLogOffset);

      fs.readSync(fd, buffer, 0, buffer.length, mainLogOffset);
      mainLogOffset = size;

      for (const line of buffer.toString("utf8").split("\n")) {
        const text = line.replaceAll(ansiEscapePattern, "");

        const devFileRouteFailure = devFileRouteFailurePattern.exec(text);

        if (devFileRouteFailure?.[1]) {
          devFileRouteFailures.push(urlPath(devFileRouteFailure[1]));
        }

        if (
          /^(?:[\w@/.-]+:[\w:-]+: )?\s*(?:error:|Error sending from \w+:)/.test(text) &&
          !abortedProxyRequestPattern.test(text.trim())
        ) {
          errorLogs.push(`[main] ${text.trim()}`);
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  };

  window.on("console", onConsole);
  window.on("pageerror", onPageError);

  return {
    errors: () => {
      readMainLog();

      const failedPaths = new Set(devFileRouteFailures);
      const unexplainedBadGateways = badGatewayErrors
        .filter(({ path }) => !failedPaths.has(path))
        .map(({ text }) => text);

      return [...errorLogs, ...unexplainedBadGateways, ...(failedPaths.size ? [] : workerLoadErrors)];
    },
    devFileRouteFailures: () => {
      readMainLog();

      return [...devFileRouteFailures];
    },
    settle: async () => {
      await Promise.all(pendingDescriptions);
    },
    stop: () => {
      window.off("console", onConsole);
      window.off("pageerror", onPageError);
    },
  };
}

/**
 * Connects to Freelens dev and collects the errors either process logs until
 * the session stops collecting or is closed. Closing a browser connected over
 * CDP closes only the connection; the app keeps running.
 */
export async function connectApp(): Promise<AppSession> {
  const browser = await chromium.connectOverCDP(cdpUrl);

  try {
    const window = await rootPage(browser);
    const collector = collectErrors(window);
    let collected: Promise<string[]> | undefined;

    const stopCollecting = () => {
      collected ??= (async () => {
        await collector.settle();

        const errors = collector.errors();

        collector.stop();

        return errors;
      })();

      return collected;
    };

    return {
      browser,
      window,
      errors: collector.errors,
      devFileRouteFailures: collector.devFileRouteFailures,
      stopCollecting,
      close: async () => {
        const errors = await stopCollecting();

        await browser.close();

        return errors;
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/**
 * The page of the root frame: `https://renderer.freelens.app`, on the port of
 * the app's proxy. A cluster renders in an iframe of it, on
 * `<clusterId>.renderer.freelens.app`.
 */
async function rootPage(browser: Browser): Promise<Page> {
  const deadline = Date.now() + viewTimeout.timeout;

  while (Date.now() < deadline) {
    const page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((page) => URL.canParse(page.url()) && new URL(page.url()).hostname === "renderer.freelens.app");

    if (page) {
      await page.waitForFunction(() => globalThis.FreelensExtensionApi?.Renderer !== undefined, null, viewTimeout);

      return page;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`No Freelens window on ${cdpUrl}`);
}

/**
 * Navigates the root frame with `Renderer.Navigation.navigate` of the
 * extension API: the application menu, which the packaged-app tests click,
 * belongs to the main process, which CDP does not reach.
 */
async function navigate(window: Page, url: string) {
  console.log(`navigate to ${url}`);
  await window.evaluate((url) => {
    const renderer = globalThis.FreelensExtensionApi.Renderer;

    if (!renderer) {
      throw new Error("The page has no Renderer API");
    }

    renderer.Navigation.navigate(url);
  }, url);
}

/**
 * Dismisses the notifications, so that one still in its enter animation does
 * not intercept pointer events on the elements behind it.
 *
 * The selector matches only the close buttons inside the notifications area,
 * and any notification id: one created with an id of its own does not start
 * with `notification_`. The `CloseButton` component of Freelens is not one of
 * them; it closes the Extensions and Preferences pages (`SettingLayout`), and
 * clicking it there would leave the page.
 */
async function dismissNotifications(window: Page) {
  const notificationCloseSelector = '.Notifications [data-testid^="close-notification-for-"]';

  for (let attempt = 0; attempt < 10; attempt++) {
    const closeButtons = await window.$$(notificationCloseSelector);

    if (closeButtons.length === 0) break;

    for (const closeButton of closeButtons) {
      await closeButton.click({ force: true }).catch(() => {});
    }

    await window.waitForTimeout(200);
  }
}

/**
 * The installed extension on the Extensions page, which Freelens shows as a
 * card.
 */
interface InstalledEntry {
  /** The card of the extension, whether or not it is installed. */
  entry: Locator;
  /** Its status reads "Enabled"; "Incompatible" if the host refuses `engines.freelens`. */
  enabled: Locator;
  /** It is installed in place from this checkout. */
  inPlace: Locator;
  /** Opens the menu of the entry, with its Uninstall item. */
  openMenu: () => Promise<void>;
}

/**
 * Waits until the Extensions page has discovered the extensions, and returns
 * the entry of the extension.
 */
async function installedEntry(window: Page): Promise<InstalledEntry> {
  const cards = window.getByTestId("installed-extensions");
  const none = window.getByText("There are no extensions installed.", { exact: true });

  // Once the extensions are discovered, the page shows them, or a notice in
  // their place when no extension is installed, as in a fresh profile. The
  // card of the extension matches nothing until it is installed.
  await cards.or(none).first().waitFor(viewTimeout);

  // The title is the package name, or the name of the marketplace entry with
  // the package name in its `title` attribute.
  const title = window.getByTitle(extensionName, { exact: true }).or(window.getByText(extensionName, { exact: true }));
  const entry = cards.getByTestId("installed-extension-card").filter({ has: title });

  return {
    entry,
    enabled: entry.getByTestId("extension-status").getByText("Enabled", { exact: true }),
    // The source in the collapsed details names the directory, which is in the
    // DOM while the details are collapsed.
    inPlace: entry.getByTestId("extension-source").getByText(extensionDir, { exact: true }),
    openMenu: () => entry.getByTestId("icon-for-extension-card-menu").click(),
  };
}

/**
 * Uninstalls the extension from the Extensions page, from wherever it was
 * installed. An extension installed in place is forgotten, its directory
 * stays.
 */
async function uninstallExtension(window: Page, { entry, openMenu }: InstalledEntry) {
  console.log(`uninstall ${extensionName}`);
  await openMenu();
  await window.locator(".MenuActions .MenuItem").getByText("Uninstall", { exact: true }).click();
  await window.getByTestId("confirmation-dialog").getByTestId("confirm").click();
  await entry.waitFor({ state: "detached", ...viewTimeout });
}

/**
 * Installs this checkout in place from the Extensions page and waits until it
 * is enabled. An installation of the checkout that is already enabled is
 * kept, unless `reinstall` is set; any other installation of the extension is
 * uninstalled first.
 */
export async function installExtension({ window }: AppSession, { reinstall = false } = {}) {
  await navigate(window, "/extensions");

  const installed = await installedEntry(window);

  if (await installed.entry.count()) {
    if (!reinstall && (await installed.inPlace.count()) && (await installed.enabled.count())) {
      console.log(`${extensionName} is installed from ${extensionDir}`);

      return;
    }

    await uninstallExtension(window, installed);
  }

  // A notification left by the uninstall or by a rebuild can cover the
  // Install button.
  await dismissNotifications(window);

  console.log(`install ${extensionDir}`);
  await window.getByPlaceholder("Name, URL, or path to a package or directory").fill(extensionDir);
  await window.getByRole("button", { name: "Install", exact: true }).click();

  // A directory is loaded in place only after a confirmation.
  await window.getByTestId("confirmation-dialog").getByTestId("confirm").click(viewTimeout);

  await installed.enabled.waitFor(viewTimeout);
  await dismissNotifications(window);
}

/**
 * Opens the extension's tab in the "Extensions" tab group of the preferences,
 * and waits for the title and the input label of the extension's block. The
 * entry sets no `showInPreferencesTab`, so it is on the page of that tab
 * (`registrator-for-preference-items.injectable.tsx` in Freelens). It does not
 * change the preference.
 */
export async function openExtensionPreferences({ window }: AppSession) {
  await navigate(window, `/preferences/extension/${sanitizedExtensionId}`);

  const page = window.locator(
    `[data-preference-page-test="preference-item-for-extension-${sanitizedExtensionId}-page"]`,
  );

  await page.getByText(preferencesTitle, { exact: true }).waitFor(viewTimeout);
  await page.getByRole("group", { name: preferencesInputLabel, exact: true }).waitFor(viewTimeout);
}

/**
 * The catalog id of the kind cluster, looked up by its name.
 */
async function kindClusterId(window: Page): Promise<string> {
  const id = await window.waitForFunction(
    (name) =>
      globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities
        .getItemsForApiKind("entity.k8slens.dev/v1alpha1", "KubernetesCluster")
        .find((entity) => entity.getName() === name)
        ?.getId(),
    `kind-${kindClusterName}`,
    viewTimeout,
  );

  return id.jsonValue() as Promise<string>;
}

/**
 * The phase of the kind cluster in the catalog: `connected`, `connecting`,
 * `disconnected`.
 */
async function kindClusterPhase(window: Page, id: string): Promise<string | undefined> {
  return window.evaluate(
    (id) => globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities.getById(id)?.status.phase,
    id,
  );
}

/**
 * Disconnects the kind cluster if it is connected, and waits until it is
 * disconnected. A session starts with a disconnected cluster, so that its
 * frame, and the chat page in it, load anew, and ends with one, so that no
 * view watches the test objects while they are deleted. Only the kind cluster
 * is touched; the app may have others.
 */
export async function disconnectKindCluster({ window }: AppSession) {
  const id = await kindClusterId(window);

  if ((await kindClusterPhase(window, id)) === "disconnected") {
    return;
  }

  console.log(`disconnect kind-${kindClusterName}`);
  await navigate(window, "/catalog");
  await window.evaluate(async (id) => {
    const entity = globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities.getById(id);

    if (!entity || !("disconnect" in entity) || typeof entity.disconnect !== "function") {
      throw new Error(`The catalog has no cluster ${id}`);
    }

    await entity.disconnect();
  }, id);
  await window.waitForFunction(
    (id) =>
      globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities.getById(id)?.status.phase === "disconnected",
    id,
    viewTimeout,
  );
}

/**
 * Connects the kind cluster and returns the cluster's frame, where the chat
 * page and the menus render. It opens no page of the cluster, so that the chat
 * page, which loads its own data, can be the first view.
 *
 * When the frame does not render and the dev file route of Freelens dev has
 * failed a request since the cluster was opened, a module of the frame did not
 * load (see `devFileRouteFailurePattern`), and the frame is loaded once more.
 * A frame that does not render for any other reason fails on the timeout.
 */
export async function openKindCluster(session: AppSession): Promise<Frame> {
  const { window } = session;
  const id = await kindClusterId(window);
  const failuresBefore = session.devFileRouteFailures().length;

  await navigate(window, `/cluster/${id}`);

  const element = await window.waitForSelector(`#cluster-frame-${id}`, viewTimeout);
  const frame = await element.contentFrame();

  if (!frame) {
    throw new Error(`No iframe for kind-${kindClusterName}`);
  }

  const sidebarSelector = "[data-testid=cluster-sidebar]";

  try {
    await frame.waitForSelector(sidebarSelector, viewTimeout);
  } catch (error) {
    const failures = session.devFileRouteFailures().slice(failuresBefore);

    if (failures.length === 0) {
      throw error;
    }

    console.log(`reload the frame of kind-${kindClusterName}: the dev file route failed ${failures.join(", ")}`);
    await frame.goto(frame.url(), viewTimeout);
    await frame.waitForSelector(sidebarSelector, viewTimeout);
  }

  return frame;
}

/**
 * Navigates the cluster frame with `Renderer.Navigation.navigate` of the
 * extension API, to a page of the host or of the extension. The sidebar
 * entries of the host's kinds are nested under groups that the sidebar renders
 * collapsed.
 */
async function navigateFrame(frame: Frame, url: string) {
  console.log(`navigate the cluster frame to ${url}`);
  await frame.evaluate((url) => {
    const renderer = globalThis.FreelensExtensionApi.Renderer;

    if (!renderer) {
      throw new Error("The cluster frame has no Renderer API");
    }

    renderer.Navigation.navigate(url);
  }, url);
}

/**
 * Selects the namespace of the test objects in the namespace filter of a list
 * page of the host. The selection holds for every namespaced list of the
 * cluster, and the app keeps it, so it is made only when the filter shows
 * another one.
 */
async function selectTestNamespace(frame: Frame) {
  const label = frame.locator(".NamespaceSelect").getByText(`Namespace: ${testNamespace}`, { exact: true });
  const namespaceSelect = await frame.waitForSelector(".NamespaceSelect", viewTimeout);

  if (await label.count()) {
    return;
  }

  console.log(`select namespace ${testNamespace}`);
  await namespaceSelect.click();
  await namespaceSelect.type(testNamespace);
  await namespaceSelect.press("Enter");
  await namespaceSelect.click();
  await label.waitFor(viewTimeout);
}

/**
 * Runs kubectl against the kind cluster, never the current context, and fails
 * with its stderr when it exits non-zero.
 */
function kubectl(...args: string[]): string {
  const argv = ["--context", `kind-${kindClusterName}`, ...args];
  const command = `kubectl ${argv.join(" ")}`;

  console.log(command);

  const { error, status, signal, stdout, stderr } = spawnSync("kubectl", argv, {
    encoding: "utf8",
    timeout: 5 * 60 * 1000,
  });

  if (error) {
    throw new Error(`${command} failed: ${error.message}`);
  }

  if (status !== 0) {
    throw new Error(`${command} exited with ${status ?? signal}: ${stderr.trim()}`);
  }

  if (stdout.trim()) {
    console.log(stdout.trim());
  }

  return stdout;
}

/**
 * Removes what an earlier run left, then applies the test objects.
 */
export function setUpCluster() {
  kubectl("delete", "namespace", testNamespace, "--ignore-not-found", "--wait");
  kubectl("apply", "-k", fixturesDir);
}

/**
 * Deletes the test objects.
 */
export function tearDownCluster() {
  kubectl("delete", "-k", fixturesDir, "--ignore-not-found", "--wait");
}

/**
 * Opens the host's Events page, selects the namespace of the test objects,
 * and returns the row of the test event. The page does not show the name of
 * an event, so the row is found by its message.
 */
export async function openEventsPage(frame: Frame): Promise<Locator> {
  await navigateFrame(frame, "/events");
  await selectTestNamespace(frame);

  const row = frame.locator(".TableRow").filter({ hasText: testEventMessage }).first();

  await row.waitFor(viewTimeout);

  return row;
}

/**
 * Opens the context menu of the row and returns the menu, which the host
 * renders outside the row.
 */
export async function openRowMenu(frame: Frame, row: Locator): Promise<Locator> {
  const trigger = row.locator('.TableCell.menu [data-testid^="icon-for-menu-actions-for-kube-object-menu-for-"]');
  const triggerTestId = await trigger.getAttribute("data-testid", viewTimeout);

  if (!triggerTestId) {
    throw new Error("The row has no menu");
  }

  await trigger.click();

  const menu = frame.getByTestId(triggerTestId.replace(/^icon-for-/, ""));

  await menu.waitFor(viewTimeout);

  return menu;
}

/**
 * Waits for the item of the menu with the title, and closes the menu without
 * clicking the item.
 */
export async function waitForMenuItem(frame: Frame, menu: Locator, title: string) {
  await menu.locator(".MenuItem .title").getByText(title, { exact: true }).waitFor(viewTimeout);
  await frame.locator("body").press("Escape");
  await menu.waitFor({ state: "hidden", ...viewTimeout });
}

/**
 * Clicks the item of the menu with the title.
 */
export async function clickMenuItem(menu: Locator, title: string) {
  console.log(`click ${title}`);
  await menu.locator(".MenuItem").filter({ hasText: title }).click(viewTimeout);
}

/**
 * The model endpoint of the prompts: an OpenAI-compatible API, its key and
 * the name of a model. They come from LLM_API_URL, LLM_API_KEY and
 * LLM_API_MODEL; without any of them there is no endpoint, and the prompts are
 * skipped.
 */
export interface ModelEndpoint {
  /** The label of the provider in the preferences. */
  provider: keyof typeof baseUrlPlaceholders;
  /** Without one, the base URL of the preferences is left as it is. */
  baseUrl?: string;
  apiKey: string;
  model: string;
}

export const modelEndpoint: ModelEndpoint | undefined =
  process.env.LLM_API_URL && process.env.LLM_API_KEY && process.env.LLM_API_MODEL
    ? {
        provider: "OpenAI",
        baseUrl: process.env.LLM_API_URL,
        apiKey: process.env.LLM_API_KEY,
        model: process.env.LLM_API_MODEL,
      }
    : undefined;

export const anthropicEndpoint: ModelEndpoint | undefined =
  process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_MODEL
    ? {
        provider: "Anthropic",
        baseUrl: process.env.ANTHROPIC_API_URL,
        apiKey: process.env.ANTHROPIC_API_KEY,
        model: process.env.ANTHROPIC_API_MODEL,
      }
    : undefined;

export const geminiEndpoint: ModelEndpoint | undefined =
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_MODEL
    ? { provider: "Google Gemini", apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_API_MODEL }
    : undefined;

/**
 * Turns a provider on or off with its switch in the extension's preferences,
 * which have to be open. Its fields show only while it is on.
 */
export async function setProviderEnabled(
  { window }: AppSession,
  provider: ModelEndpoint["provider"],
  enabled: boolean,
) {
  // The checkbox itself is hidden behind the look of the switch.
  await window
    .getByRole("switch", { name: `Use ${provider}`, exact: true })
    .setChecked(enabled, { force: true, ...viewTimeout });
}

/**
 * Adds the model to the list of the extension's preferences, which have to be
 * open, unless it is there. The provider has to be turned on.
 */
export async function addModel({ window }: AppSession, { provider, model }: ModelEndpoint) {
  // The list of models is a row per model, before the picker of a new one. The
  // stylesheet of the preferences names its classes in camel case.
  const modelRow = window
    .locator('[class*="_modelRow_"]')
    .filter({ has: window.getByText(model, { exact: true }) })
    .filter({ has: window.getByText(provider, { exact: true }) });

  if (await modelRow.count()) {
    return;
  }

  const newModel = window.locator('[class*="_addModelRow_"]');

  await newModel.locator(".Select__control").first().click();
  await window.locator(".Select__option").getByText(provider, { exact: true }).click();
  await newModel.getByRole("combobox", { name: "Model to add", exact: true }).fill(model);

  // The provider lists the model, or else the picker offers to add the typed name.
  const listed = window.locator(".Select__option").getByText(model, { exact: true });
  const typed = window.locator(".Select__option").getByText(`Add "${model}"`, { exact: true });

  await listed.or(typed).click();
  await modelRow.waitFor(viewTimeout);
}

/**
 * Opens the extension's preferences, turns on the provider of the endpoint and
 * sets its API key, its base URL and the model, which is added to the list of
 * models unless it is there. Without an endpoint, the saved key of OpenAI is
 * removed. The key is never logged. The other preferences are left as they are.
 *
 * The key is saved encrypted, so the system needs a secret store: the Keychain
 * on macOS, and on Linux a Secret Service, which the workflow starts.
 */
export async function setModelPreferences(session: AppSession, endpoint: ModelEndpoint | undefined) {
  await openExtensionPreferences(session);

  const { window } = session;
  const provider = endpoint?.provider ?? "OpenAI";

  await setProviderEnabled(session, provider, true);

  const keyField = window.getByRole("group", { name: `${provider} API key`, exact: true });
  const noKeySaved = keyField.getByText(/^No API key is saved\./);
  const keySaved = keyField.getByText(/^An API key is saved, encrypted\./);

  console.log(
    endpoint
      ? `set the endpoint ${endpoint.baseUrl ?? `of ${provider}`} and the model ${endpoint.model}`
      : "remove the API key",
  );
  await noKeySaved.or(keySaved).waitFor(viewTimeout);

  if (!endpoint) {
    if (await keySaved.isVisible()) {
      await keyField.getByRole("button", { name: "Remove API key", exact: true }).click();
      await noKeySaved.waitFor(viewTimeout);
    }

    return;
  }

  await keyField.getByPlaceholder(`Put here your ${provider} API key`, { exact: true }).fill(endpoint.apiKey);
  await keyField.getByRole("button", { name: "Save API key", exact: true }).click();
  await keySaved.waitFor(viewTimeout);

  if (endpoint.baseUrl) {
    await window.getByPlaceholder(baseUrlPlaceholders[provider], { exact: true }).fill(endpoint.baseUrl);
  }

  await addModel(session, endpoint);
}

/**
 * The profile of Freelens dev, when it was started with a fresh one in
 * `FREELENS_INTEGRATION_TESTING_DIR`.
 */
export const profileDirectory = process.env.FREELENS_INTEGRATION_TESTING_DIR
  ? path.join(process.env.FREELENS_INTEGRATION_TESTING_DIR, "FreelensDev")
  : undefined;

/**
 * The JSON files of the profile that hold the text, as paths, so that a
 * failure never shows the text itself.
 */
export function profileFilesWith(directory: string, text: string): string[] {
  return profileJsonFiles(directory).filter((file) => fs.readFileSync(file, "utf-8").includes(text));
}

/**
 * The saved preferences of the extension.
 */
export function savedPreferences(directory: string): Record<string, unknown> {
  const file = profileJsonFiles(directory).find((name) => path.basename(name) === "freelens-ai-preferences-store.json");

  if (!file) {
    throw new Error(`The profile ${directory} has no preferences of the extension`);
  }

  return JSON.parse(fs.readFileSync(file, "utf-8"));
}

function profileJsonFiles(directory: string): string[] {
  return fs
    .readdirSync(directory, { recursive: true, encoding: "utf-8" })
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(directory, name));
}

// How long a run of the agent may take, from the prompt to the end of its
// answer.
const runTimeout = { timeout: 3 * 60 * 1000 };

// The elements of the chat page, by the class names that CSS modules give
// them in the bundle.
// The host's error view, which takes the place of a page that threw.
const errorViewSelector = ".ErrorBoundary";
const transcriptSelector = '[class*="_transcript-content_"]';
const sentMessageSelector = `${transcriptSelector} > [class*="_user-bubble_"]`;
const answerSelector = `${transcriptSelector} > [class*="_answer_"]`;
const chatErrorSelector = `${transcriptSelector} > [class*="_error-item_"]`;

/**
 * Opens the chat page of the extension in the cluster frame, and waits for its
 * composer. Without it, fails with the error view that the host's error
 * boundary shows in its place.
 */
export async function openChat(frame: Frame): Promise<Locator> {
  await navigateFrame(frame, chatPageUrl);

  const composer = frame.getByPlaceholder(composerPlaceholder, { exact: true });

  try {
    await composer.waitFor(viewTimeout);
  } catch (error) {
    const shown = await frame.locator(errorViewSelector).allInnerTexts();

    throw new Error(`The chat page shows no composer: ${shown.join("; ").replaceAll("\n", " ") || "nothing"}`, {
      cause: error,
    });
  }

  return composer;
}

/**
 * Runs a slash command of the chat.
 */
async function runCommand(frame: Frame, name: string) {
  const composer = frame.getByPlaceholder(composerPlaceholder, { exact: true });

  await composer.fill(`/${name}`);
  await composer.press("Enter");
}

/**
 * Opens the dialog with the agent's tools, and returns it once it lists them.
 * The list comes from main, over the bridge.
 */
export async function showTools(frame: Frame): Promise<Locator> {
  await runCommand(frame, "tools");

  const dialog = frame.getByRole("dialog", { name: "Tools", exact: true });

  await dialog.waitFor(viewTimeout);

  return dialog;
}

/**
 * Closes the dialog with the agent's tools.
 */
export async function hideTools(frame: Frame) {
  const dialog = frame.getByRole("dialog", { name: "Tools", exact: true });

  await dialog.press("Escape");
  await dialog.waitFor({ state: "detached", ...viewTimeout });
}

/**
 * The "Configure agent" button, which the composer shows in place of the model
 * selection when no model or no API key is set.
 */
export function configureAgentButton(frame: Frame): Locator {
  return frame.getByRole("button", { name: "Configure agent", exact: true });
}

/**
 * Waits until the preferences of the extension are shown in the root frame,
 * where "Configure agent" of a cluster frame leads.
 */
export async function waitForExtensionPreferences({ window }: AppSession) {
  const page = window.locator(
    `[data-preference-page-test="preference-item-for-extension-${sanitizedExtensionId}-page"]`,
  );

  await page.getByText(preferencesTitle, { exact: true }).waitFor(viewTimeout);
}

/**
 * Selects the model of the endpoint in the composer, unless one of its name is
 * selected already.
 */
export async function selectModel(frame: Frame, { provider, model }: Pick<ModelEndpoint, "provider" | "model">) {
  const badge = frame.getByRole("button", { name: /^Model: / });
  const selected = frame.getByRole("button", { name: `Model: ${model}`, exact: true });

  await badge.waitFor(viewTimeout);

  if (await selected.count()) {
    return;
  }

  console.log(`select the model ${model}`);
  await badge.click();
  await frame
    .getByRole("dialog", { name: "Switch model", exact: true })
    .getByRole("option")
    .filter({ has: frame.getByText(model, { exact: true }) })
    .filter({ has: frame.getByText(provider, { exact: true }) })
    .click(viewTimeout);
  await selected.waitFor(viewTimeout);
}

/**
 * Clears the chat, which also clears the conversation of the agents in main,
 * and waits until the transcript is empty.
 */
export async function clearChat(frame: Frame) {
  console.log("clear the chat");
  await runCommand(frame, "clear");
  await frame
    .locator(`${transcriptSelector} > *`)
    .first()
    .waitFor({ state: "detached", ...viewTimeout });
}

/**
 * Waits for the end of a run: for an answer of the agent that contains the
 * expected text, or for any answer without it, and then for "Send" to come back.
 * Fails with the text of the chat's error, if the run ends with one. Returns
 * the text of the last answer.
 */
export async function waitForAnswer(frame: Frame, expected?: string): Promise<string> {
  const answers = frame.locator(answerSelector);
  const answer = (expected ? answers.filter({ hasText: expected }) : answers).last();
  const failure = frame.locator(chatErrorSelector);

  await answer.or(failure).first().waitFor(runTimeout);
  // The button that sends a prompt stops the run while there is one.
  await frame.getByRole("button", { name: "Send", exact: true }).waitFor(runTimeout);

  if (await failure.count()) {
    throw new Error(`The chat shows an error: ${(await failure.allInnerTexts()).join("; ")}`);
  }

  return answer.innerText();
}

/**
 * Sends the prompt and returns the answer of the agent that contains the
 * expected text, once the run ends.
 */
export async function askAgent(frame: Frame, prompt: string, expected: string): Promise<string> {
  console.log(`ask the agent: ${prompt}`);
  await frame.getByPlaceholder(composerPlaceholder, { exact: true }).fill(prompt);
  await frame.getByRole("button", { name: "Send", exact: true }).click();

  return waitForAnswer(frame, expected);
}

/**
 * The message of the user that the chat shows for a prompt that contains the
 * text, such as the one "Explain" sends.
 */
export function sentMessage(frame: Frame, text: string): Locator {
  return frame.locator(sentMessageSelector).filter({ hasText: text });
}
