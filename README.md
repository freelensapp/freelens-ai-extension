# @freelensapp/ai-extension

[![Home](https://img.shields.io/badge/%F0%9F%8F%A0-freelens.app-02a7a0)](https://freelens.app)
[![GitHub](https://img.shields.io/github/stars/freelensapp/freelens-ai-extension?style=flat&label=GitHub%20%E2%AD%90)](https://github.com/freelensapp/freelens-ai-extension)
[![Release](https://img.shields.io/github/v/release/freelensapp/freelens-ai-extension?display_name=tag&sort=semver)](https://github.com/freelensapp/freelens-ai-extension/releases)
[![npm](https://img.shields.io/npm/v/@freelensapp/ai-extension.svg)](https://www.npmjs.com/package/@freelensapp/ai-extension)
[![Unit tests](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/unit-tests.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/unit-tests.yaml)
[![Integration tests](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/integration-tests.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/integration-tests.yaml)
[![Trunk Check](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/trunk-check.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/trunk-check.yaml)

Freelens AI is an extension for [Freelens](https://freelens.app) that brings
AI capabilities directly into your workflow.

With Freelens AI, you can harness the power of artificial intelligence to
automate complex tasks and enhance productivity.

## Video Demo

[Video Demo](https://github.com/user-attachments/assets/1307de5c-5bd3-431d-a5b4-c9ea46be2e66)

---

## Index

- [@freelensapp/ai-extension](#freelensappai-extension)
  - [Video Demo](#video-demo)
  - [Index](#index)
  - [Requirements](#requirements)
  - [Install](#install)
    - [From the registry](#from-the-registry)
    - [From a release tarball](#from-a-release-tarball)
    - [From a directory](#from-a-directory)
  - [How it works](#how-it-works)
    - [What the extension cannot use](#what-the-extension-cannot-use)
  - [Available Models](#available-models)
    - [Using other providers through an OpenAI-compatible gateway](#using-other-providers-through-an-openai-compatible-gateway)
    - [DeepSeek and other "thinking" models](#deepseek-and-other-thinking-models)
    - [Ollama](#ollama)
    - [Connecting a model](#connecting-a-model)
    - [Key Features](#key-features)
    - [Base Agent](#base-agent)
    - [MCP Agent](#mcp-agent)
      - [When an MCP server does not start](#when-an-mcp-server-does-not-start)
  - [Build from the source](#build-from-the-source)
    - [Prerequisites](#prerequisites)
    - [Build the extension](#build-the-extension)
    - [Development loop](#development-loop)
    - [Check the code](#check-the-code)
    - [Integration tests](#integration-tests)
  - [Additional Resources](#additional-resources)

---

## Requirements

- Freelens >= 2.2.0
- An API key of OpenAI, Anthropic or Google Gemini, or of an endpoint that
  implements the OpenAI Chat Completions API (see [How it works](#how-it-works))

## Install

Open Freelens and go to Extensions (`ctrl`+`shift`+`E` or
`cmd`+`shift`+`E`). The field at the top takes a package name, the URL of a
tarball, or the path to a tarball or a directory.

### From the registry

Enter `@freelensapp/ai-extension` and press Install.

Alternatively, open the following URL in the browser to install directly:

[freelens://app/extensions/install/%40freelensapp%2Fai-extension](freelens://app/extensions/install/%40freelensapp%2Fai-extension)

### From a release tarball

Each [release](https://github.com/freelensapp/freelens-ai-extension/releases)
has the extension as `freelensapp-ai-extension-<version>.tgz`, with its
checksum in `freelensapp-ai-extension-<version>.tgz.sha256`. Use a release
whose major version matches your Freelens version: the 1.x releases are for
Freelens 2, the 0.x releases for Freelens 1.

- Enter the URL of the `.tgz` asset and press Install. Freelens downloads the
  `.tgz.sha256` next to it and checks the tarball against it.
- Or download both files into one directory and enter the path to the `.tgz`,
  or drop the `.tgz` on the Freelens window. Freelens checks it against the
  `.tgz.sha256` next to it.

### From a directory

[Build the extension](#build-the-extension), then enter the path to your
checkout, the directory with `package.json`, and press Install. Freelens runs
the extension from that directory, from the files in `dist/`, and lists it as
unverified. This is how you work on the extension: see
[Development loop](#development-loop).

Once installed, set the API key in the extension's preferences, as described
in [Connecting a model](#connecting-a-model).

## How it works

Freelens AI is a **client of a large language model API**. It does not run a
model itself; instead it sends your prompts and the cluster context to a model
provider and renders the response. The agent logic (one agent on the Vercel AI
SDK, the cluster tools, and human-in-the-loop approvals) runs
inside the extension, in the main process of Freelens, and only the model
inference is delegated to the provider.

- **Talks the APIs of OpenAI, Anthropic and Google Gemini**, each with its own API
  key, and any endpoint that implements the OpenAI Chat Completions API, either
  natively or through a gateway such as
  [LiteLLM](https://github.com/BerriAI/litellm) (see [Using other providers
through an OpenAI-compatible
gateway](#using-other-providers-through-an-openai-compatible-gateway)).
- **Pay-as-you-go billing.** You bring your own API key, and the provider bills
  you per token for the requests the extension makes. There is no bundled
  subscription or hosted backend; usage cost depends entirely on the model and
  provider you configure.
- **Requires standard API access.** Because the extension drives the model
  through one of these APIs, with tools of its own, it can only use providers that
  expose such an API with a standard API key.

### What the extension cannot use

Some providers do **not** offer a general-purpose, pay-as-you-go API key.
Instead they grant access **only** through their own native tooling and a
custom, proprietary SDK — for example **Claude Code**, which authenticates with
a subscription token obtained via `claude login` / `claude setup-token` and is
designed to be driven exclusively by Anthropic's own runtime and Agent SDK.

These providers are **not compatible** with this extension:

- The access is tied to a **subscription/native client**, not a standard
  pay-as-you-go API key, and reusing those tokens in a third-party app is
  outside the provider's terms.
- They expose their own **agent loop, tools, and SDK** rather than a model API
  that the extension can call with its own tools.

If you want to use such a provider, run it through its own dedicated client. To
use its models with Freelens AI you need a standard API key, for example one of
the Claude Console for the models of Anthropic.

## Available Models

The list of models is fully editable in the extension preferences. To add a model,
choose its provider, then the model from the list that the provider offers to your
key; type a part of the name to filter it. With a gateway such as LiteLLM, or with
Ollama, the list has the models that it serves. A model that is not in the list can
be added too: type its full name, such as `claude-opus-5-6` or `gemini-4-carbon`,
which is sent to the provider as it is. You can switch to another model, also of another provider,
in the middle of a chat.

The list comes seeded with the flagship models of the OpenAI API, which you can
change at any time:

- _**gpt-6.1-sol**_, selected at first: near GPT-6 Astra at a fifth of its cost
- _**gpt-6-astra**_, the most capable, for complex reasoning and coding
- _**gpt-6.1-terra**_, fast and efficient
- _**gpt-6-luna**_, the cheapest, for high-volume tasks

A list saved by an earlier version is kept as it is; **Reset to defaults** in
the preferences replaces it with the list above. Older models, such as
_**gpt-5.5**_, can be added back by name.

Model-specific behavior (for example, sending a reasoning effort instead of a
temperature) is decided by heuristics on the model name, so adding a new model
needs no code changes.

The OpenAI API gets every request through its **Responses API** (`/responses`),
and so does a gateway for the models that call tools only there: GPT-6, GPT-5.6,
the GPT-5.x Pro models and the Codex models. As with Chat Completions, the conversation is kept by the extension and sent with every
request: the requests set `store: false`, so OpenAI keeps no copy of them, and
the model's reasoning is carried from one tool call to the next in its
encrypted form. A gateway in front of these models has to implement
`/v1/responses` too.

### Using other providers through an OpenAI-compatible gateway

Besides the built-in providers, the extension talks to any endpoint that
implements the OpenAI Chat Completions API (and, for the models
that need it, the Responses API). That means you can put
a gateway such as [LiteLLM](https://github.com/BerriAI/litellm) in front of the
extension and reach providers like DeepSeek, Qwen, and many others through a
single OpenAI-compatible API.

To do this, set the **Base URL** in the OpenAI section of the preferences to your
gateway (for example `http://localhost:4000/v1`) and use the model names exposed
by that gateway, with OpenAI as their provider. The requests are sent by the main process of Freelens, so the
proxy and certificate settings of the Freelens preferences apply to them.

### DeepSeek and other "thinking" models

Some models reached through a gateway need extra handling, which the extension
applies automatically based on the model name:

- **DSML tool-call markup**: DeepSeek models emit native tool calls in their
  "DSML" markup. OpenAI-compatible endpoints without a server-side tool-call
  parser leak this markup into the assistant text instead of returning
  structured tool calls. For these models the extension uses a client that
  recovers the tool calls from the markup so tools still run.
- **Temperature**: current Claude models refuse a request that sets one, so the
  extension leaves it out for them.

Two preferences are yours to set:

- **Reasoning effort** goes to the models of Anthropic and Google, and to the
  reasoning models of OpenAI, DeepSeek and Qwen. A gateway gets it as you chose it
  and may refuse the highest ones.
- **Disable thinking mode**, in the OpenAI section, asks the model to answer without thinking first, which
  is faster on local hardware. It works with DeepSeek and LiteLLM, and with a
  recent Ollama; a few models think anyway.

### Ollama

[Ollama](https://ollama.com) exposes a natively OpenAI-compatible endpoint, so
no gateway is needed to reach a model running on your own machine.

To connect it:

- Set the **Base URL** in the OpenAI section of the preferences to
  `http://localhost:11434/v1`.
- Set any non-empty **API key**. Ollama ignores its value, but a key must be set
  for the models to appear in the chat.
- Add the exact model name, **including its tag** (for example `llama3.2:3b`, as
  shown by `ollama list`), to the editable model list.

The model must support **tool calling**: the agent drives every cluster
operation through tools, so a model without tool support cannot be used. Models
with a "thinking" mode may need the handling described in [DeepSeek and other
"thinking" models](#deepseek-and-other-thinking-models).

No pricing data is available for local models, so the cost estimate stays hidden;
the token counts are in **Usage** of the "/" menu.

On networks with TLS inspection, the first `ollama pull` may need the corporate
root certificate to be trusted by Ollama's environment.

### Connecting a model

Open the preferences page, turn on the provider, OpenAI, Anthropic or Google Gemini,
and save your API key of it. Only OpenAI is on at first. Then choose the models
that you want to use; the list starts with those of OpenAI only. A provider that you
turn off keeps its key, and the chat does not offer its models.

You can also provide a key through an environment variable of the Freelens process
instead, which takes precedence over the key of the preferences. The provider has to
be turned on for it too:

| Provider      | Environment variable                                                 |
| ------------- | -------------------------------------------------------------------- |
| OpenAI        | `OPENAI_API_KEY`                                                     |
| Anthropic     | `ANTHROPIC_API_KEY`                                                  |
| Google Gemini | `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` or `GOOGLE_API_KEY` |

The key is saved encrypted, with the secret store of your system: the Keychain
on macOS, DPAPI on Windows, GNOME Keyring, KeePassXC or KWallet on Linux.
Without one the key cannot be saved, and the environment variable is the way to
set it. On a Linux desktop where Freelens does not find the secret store, start
it with `--password-store=gnome-libsecret` or `--password-store=kwallet6`.

A key saved by an earlier version, in clear text, is encrypted when the
extension starts. On a system without a secret store it is removed, so set
`OPENAI_API_KEY` there. Backups of the earlier preferences file may still hold
the key.

While the provider of the selected model has no key, the chat shows a button that
takes you to the preferences page.

The **Base URL** of a provider is where all of its models are requested from, with
the version in its path, such as `https://api.anthropic.com/v1`. Change it only for
a gateway. To alternate between OpenAI and an endpoint of your own, put a gateway
such as [LiteLLM](https://github.com/BerriAI/litellm) in front of both, with the
models routed by name, since they share the Base URL of the OpenAI section.

---

### Key Features

Talk to your cluster in natural language. The agent reads, explains, and (with
your approval) changes Kubernetes resources, while the chat keeps the full
context of the conversation.

**Cluster operations through tools**

- **Any resource kind**: list, get, create, update, patch, and delete any
  Kubernetes resource — built-in kinds and CRDs alike — instead of a fixed set
  of Pod/Deployment/Service operations.
- **Pod logs**: read a snapshot of container logs, including the previous
  (terminated) instance for `CrashLoopBackOff`, with a regular-expression filter
  to narrow chatty logs to only the matching lines.
- **ConfigMaps and Secrets**: the agent sees whole objects, but of a Secret only
  the names of its keys. It reads a value only with your approval.
- **kubectl and helm**: for what the other tools do not cover, such as Helm
  releases, the agent runs the `kubectl` and `helm` of the cluster's terminal in
  Freelens.
- **What you are looking at**: the agent can tell the namespaces selected in
  Freelens, its version and the enabled extensions.
- **Smaller, focused output**: `metadata.managedFields` is stripped by default,
  and JSONPath-style field selectors (the `kubectl -o jsonpath` subset) let the
  agent fetch only the fields it needs.
- **In-place pod resize and scaling**: patch the `resize` subresource to change a
  running Pod's CPU/memory without recreating it (Kubernetes 1.33+), or `scale`
  to change replicas.
- **Delete and restart variants**: graceful pod eviction that honors
  PodDisruptionBudgets, force delete with a zero grace period, finalizer
  clearing for objects stuck in `Terminating`, and `rollout restart` for
  workloads.
- **Cluster insight**: query the Kubernetes server version and analyze warning
  events in a namespace with explanations and remedies.

**Safe, human-in-the-loop changes**

- **Approval gate**: every change is shown for review — as YAML, or as a diff
  when it replaces a whole resource — and applied only after you approve it. When the agent wants several changes at
  once, you approve each one. A `kubectl` or `helm` command that is not known to
  only read counts as a change.
- **Reads that ask too**: reading the values of Secrets and pod logs needs your
  approval, unless you turn that off in the preferences.
- **Permission modes**: chosen next to the prompt, for each cluster:
  - **Manual**: the agent asks before every change. This is the default.
  - **Accept edits**: it creates, updates and patches resources and reads pod
    logs without asking, and asks before everything else.
  - **Auto**: it asks only before a deletion, a `kubectl` or `helm` command not
    known to be safe, and the values of Secrets.
  - **YOLO**: it never asks. The chat offers this mode only when you turn it on
    in the preferences.

  Auto and YOLO are not remembered after a restart of Freelens.
- **Backups**: the current state of a resource is presented before it is
  changed, so a modification can be reverted.

**Chat experience**

- **Persistent sessions**: the chat transcript and agent state are stored by the
  host and survive application restarts; an unsent prompt draft is kept across
  view switches.
- **Per-cluster context**: each cluster keeps its own separate conversation.
- **Tool calls**: each one is a line in the chat with what it is about and how it
  ended. Click it to see its input and result; a long result is cut, and the
  values of Secrets are not shown.
- **Stop**: ends an answer at any time. The agent remembers what it had already
  done and written.
- **Commands**: the "/" button, or a "/" typed into the prompt, lists the actions
  of the chat, such as switching the model, listing the tools, compacting and
  clearing the conversation.
- **Ready questions**: buttons above the prompt put a common question into it, such
  as "Why are pods failing?". Add your own in the preferences.
- **Namespace filter**: the filter of Freelens is next to the prompt, and the agent
  knows what you selected.
- **Context and cost rings**: show how full the context of the model is, and the
  estimated cost of the chat against a limit from the preferences. The limit only
  warns. Click a ring for the token counts.
- **Automatic compaction**: long sessions are compacted before they reach the
  model's input-token limit so the conversation can continue.
- **Rich rendering**: code blocks use the host Monaco editor, GitHub-flavored
  Markdown tables are supported, and model reasoning is shown in a collapsible
  block.
- **Retry on errors**: failed messages can be retried with one click.
- **Explain an event**: the menu of a warning Event has an "Explain" item,
  which opens the chat with an analysis of the event.

**Models and providers**

- **OpenAI, Anthropic and Google Gemini**, each with its own API key.
- **Editable model list** seeded with OpenAI models, with model-specific
  behavior chosen by name heuristics (see [Available
Models](#available-models)).
- **OpenAI-compatible gateways** for reaching other providers, with built-in
  handling for DeepSeek and other "thinking" models.
- **Custom agent rules** can be added from the preferences to steer the agent.
- **Base prompt**: turn on "Change the base prompt" in the preferences to replace
  the instructions of the agent itself. A changed one is not updated with the
  extension, so the custom agent rules are the better place for your own
  instructions.

**Security**

- The API keys are saved encrypted, never in clear text (see [Connecting a
model](#connecting-a-model)).
- The MCP configuration is saved in clear text, tokens in `env` and `headers`
  included.
- The agents and the model client run in the main process of Freelens, which
  sends an API key to the endpoint of its provider only. The chat talks to them over a local bridge on
  `127.0.0.1`, which refuses every request without its per-launch token.
- Each cluster's chat acts on that cluster only, through Freelens.
- What the agent reads is sent to the provider of the model. That goes for the
  values of Secrets too, once you approve a read. The chat hides them in the
  approvals, but the stored conversation of the agent keeps them on your computer
  until you clear the chat. A value can also reach the agent in other ways, such
  as a pod log, `helm get values` or `kubectl exec`.

### Base Agent

The base agent processes user prompts with the Kubernetes tools of the
extension, described in [Key Features](#key-features).

### MCP Agent

With **Enable MCP** in the preferences, the chat uses the tools of your MCP
servers instead of the Kubernetes tools of the extension, and every call of a
tool needs your approval. The **MCP JSON Configuration** lists the servers. It
comes with
[mcp-server-kubernetes](https://github.com/Flux159/mcp-server-kubernetes),
which needs Node.js with `npx` on the `PATH` of your login shell:

```json
{
  "mcpServers": {
    "kubernetes": {
      "command": "npx",
      "args": ["mcp-server-kubernetes"]
    }
  }
}
```

A server is started with a `command`, with optional `args`, `env` and `cwd`, or
reached at a `url`, with optional `headers`, and `"type": "sse"` for a server that
uses SSE. The configuration is saved in clear text, tokens included.

The servers run on your computer, one set per cluster, from the first message of
the cluster's chat, which takes longer for that reason. The cluster has to be
connected. A server started with a command gets the environment of the cluster's
terminal in Freelens, so its `KUBECONFIG` points at the cluster the chat is open
for.

#### When an MCP server does not start

If the chat shows an error such as `Connection closed`, run the command of the
server, such as `npx mcp-server-kubernetes`, in the cluster's terminal in
Freelens, to see why it ends. A server that works prints little and waits for
input; stop it with `ctrl`+`C`.

- **`ERR_MODULE_NOT_FOUND` in `_npx/<hash>`**: the first download was
  interrupted. Delete that directory, in `~/.npm/_npx` on macOS and Linux or in
  `%LOCALAPPDATA%\npm-cache\_npx` on Windows, and run the command again.
- **Certificate errors on a network with TLS inspection**: set `cafile` of npm
  and the environment variable `NODE_EXTRA_CA_CERTS` to the root certificate of
  the network.
- **`npx` does not start on Windows, though it works in the terminal**: use
  `cmd` as the `command`, with `["/c", "npx", "mcp-server-kubernetes"]` as the
  `args`.

To download nothing when a server starts, install it once with
`npm install -g mcp-server-kubernetes` and use `mcp-server-kubernetes` as the
`command`.

---

## Build from the source

### Prerequisites

Use [NVM](https://github.com/nvm-sh/nvm),
[mise-en-place](https://mise.jdx.dev/), or
[windows-nvm](https://github.com/coreybutler/nvm-windows) to install the
Node.js version in `.nvmrc`.

From the root of this repository:

```sh
nvm install
# or
mise install
# or
winget install CoreyButler.NVMforWindows
nvm install "$(cat .nvmrc)"
nvm use "$(cat .nvmrc)"
```

Install pnpm. `mise install` above already did, otherwise use any other
installer:

```sh
curl -fsSL https://get.pnpm.io/install.sh | sh -
# or
brew install pnpm
# or
winget install pnpm.pnpm
# or
npm install -g pnpm
```

Any recent pnpm works: in this repository it switches itself to the version
of `packageManager` in `package.json`.

### Build the extension

```sh
pnpm install
pnpm build
```

The extension is built into `dist/`. To pack it into a tarball:

```sh
pnpm pack
```

One script to bump the prerelease version, build and pack the extension for
testing:

```sh
pnpm pack:dev
```

The tarball is placed in the current directory. Install it as described in
[From a release tarball](#from-a-release-tarball).

### Development loop

Install the extension from your checkout once, as described in
[From a directory](#from-a-directory), then run:

```sh
pnpm dev
```

It rebuilds the extension whenever a source file changes, and Freelens
reloads the extension after each rebuild, without a restart and without
packing. Stop it with `ctrl`+`C`.

Neither `pnpm build` nor `pnpm dev` type-checks; run `pnpm type:check` for
that. A change to `main` or `renderer` in `package.json` needs Freelens
restarted once.

### Check the code

```sh
pnpm type:check
pnpm test:unit
pnpm lint:check
pnpm build
pnpm knip:check
```

and, for the formats that Biome does not cover (TOML, shell scripts, workflows):

```sh
pnpm trunk:check
```

### Integration tests

The integration tests drive Freelens dev, started from a
[freelensapp/freelens](https://github.com/freelensapp/freelens) checkout,
against a [kind](https://kind.sigs.k8s.io/) cluster. In the Freelens checkout:

```sh
pnpm dev
```

Freelens dev lists no cluster until a kubeconfig is added in Preferences >
Kubernetes > Kubeconfig Syncs. Add one with the kind cluster, for example:

```sh
kubectl config view --minify --flatten --context kind-kind > ~/kind-kind.kubeconfig
```

Then, with the kind cluster running, in the extension repository:

```sh
pnpm build
pnpm test:integration
```

The tests install the checkout in place, replacing any other installation of
the extension in Freelens dev. They create the namespace `integration-tests`
with a Warning event, and delete it afterwards. They clear the chat of the
kind cluster and set the API key, the base URL and the model in the
extension's preferences. Without Freelens dev or the cluster the tests are
skipped.

Two prompts, one in the chat and one from "Explain", are sent to a model
endpoint given by three variables, in the environment or in a `.env` file of
the repository:

```sh
LLM_API_URL=http://localhost:4000
LLM_API_KEY=sk-...
LLM_API_MODEL=gpt-5.4-mini
```

Without them the prompts are skipped and no API key of OpenAI is left saved.

One more prompt goes to the API of Anthropic and one to that of Google, each with
the variables of its own. `ANTHROPIC_API_URL` is only for another endpoint with the
API of Anthropic, such as the one of DeepSeek. The prompt to Google is skipped when
it limits the requests of the key or is overloaded.

```sh
ANTHROPIC_API_URL=https://api.deepseek.com/anthropic/v1
ANTHROPIC_API_KEY=sk-...
ANTHROPIC_API_MODEL=claude-haiku-5-5
GEMINI_API_KEY=...
GEMINI_API_MODEL=gemini-3.5-flash-lite
```

Optional variables:

- `TEST_KIND_CLUSTER_NAME`: the kind cluster, `kind` by default, used
  through the context `kind-<name>`.
- `FREELENS_CDP_URL`: the CDP endpoint of Freelens dev,
  `http://127.0.0.1:9223` by default.
- `FREELENS_MAIN_LOG`: a log of the main process to check for errors, such
  as its `lens.log`. Without it only the renderer's errors are checked.

How the extension is built, type-checked and tested, and why, is described in
[AGENTS.md](AGENTS.md).

## Additional Resources

- [Contributing to Freelens](https://github.com/freelensapp/freelens/blob/main/CONTRIBUTING.md)
- [Freelens extension documentation](https://github.com/freelensapp/freelens/tree/main/docs/extensions)
- [Freelens discussions](https://github.com/freelensapp/freelens/discussions)

If you find this project useful, please consider giving it a star on
[**_GitHub_**](https://github.com/freelensapp/freelens-ai-extension)!

## License

Copyright (c) 2025-2026 Freelens Authors.

[MIT License](https://opensource.org/licenses/MIT)
