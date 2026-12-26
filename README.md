# @freelensapp/ai-extension

[![Home](https://img.shields.io/badge/%F0%9F%8F%A0-freelens.app-02a7a0)](https://freelens.app)
[![GitHub](https://img.shields.io/github/stars/freelensapp/freelens-ai-extension?style=flat&label=GitHub%20%E2%AD%90)](https://github.com/freelensapp/freelens-ai-extension)
[![Release](https://img.shields.io/github/v/release/freelensapp/freelens-ai-extension?display_name=tag&sort=semver)](https://github.com/freelensapp/freelens-ai-extension/releases)
[![npm](https://img.shields.io/npm/v/@freelensapp/ai-extension.svg)](https://www.npmjs.com/package/@freelensapp/ai-extension)
[![Unit tests](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/unit-tests.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/unit-tests.yaml)
[![Integration tests](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/integration-tests.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/integration-tests.yaml)
[![Trunk Check](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/trunk-check.yaml/badge.svg?branch=main)](https://github.com/freelensapp/freelens-ai-extension/actions/workflows/trunk-check.yaml)

Freelens AI is a chat with an AI agent in every cluster of
[Freelens](https://freelens.app). Ask about the cluster in your own words: the
agent reads its resources, logs and events, explains what it finds, and, unless you
allow it more, asks for your approval before it changes anything.

**All it needs is an LLM API.** The agent and its Kubernetes tools are part of the
extension, so there is no other AI agent, command line tool or server to install.
Connect it to:

- a model on your own computer or network, served by [Ollama](https://ollama.com),
  [LM Studio](https://lmstudio.ai) or any other server with an OpenAI-compatible API;
- a gateway, such as the [LiteLLM](https://github.com/BerriAI/litellm) of your
  company;
- OpenAI, Anthropic or Google Gemini, with your API key.

It is made for interactive work: you ask, follow what the agent does, and decide
about the changes.

[Video Demo](https://github.com/user-attachments/assets/c0922ddd-08fe-4aa2-a09a-7547e32e07b9)

## Index

- [Requirements](#requirements)
- [Install](#install)
- [Connect a model](#connect-a-model)
- [Use the chat](#use-the-chat)
- [Preferences](#preferences)
- [MCP servers](#mcp-servers)
- [Security and privacy](#security-and-privacy)
- [Similar extensions](#similar-extensions)
- [Build from the source](#build-from-the-source)
- [Additional Resources](#additional-resources)

## Requirements

- Freelens >= 2.2.0. See also
  [Older versions of Freelens](#older-versions-of-freelens)
- An LLM API with a model that supports **tool calling**, as the agent does
  everything in the cluster through tools

The agent can also run `kubectl` and `helm`, which come with Freelens. Only the
optional [MCP servers](#mcp-servers) may need programs of their own, such as
Node.js.

## Install

Open Freelens and go to Extensions (`ctrl`+`shift`+`E` or
`cmd`+`shift`+`E`). The field at the top takes a package name, the URL of a
tarball, or the path to a tarball or a directory.

Once installed, [connect a model](#connect-a-model).

### From the registry

Enter `@freelensapp/ai-extension` and press Install.

Alternatively, open the following URL in the browser to install directly:

[freelens://app/extensions/install/%40freelensapp%2Fai-extension](freelens://app/extensions/install/%40freelensapp%2Fai-extension)

### From a release tarball

Each [release](https://github.com/freelensapp/freelens-ai-extension/releases)
has the extension as `freelensapp-ai-extension-<version>.tgz`, with its
checksum in `freelensapp-ai-extension-<version>.tgz.sha256`.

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

### Older versions of Freelens

- **Freelens 2.0 and 2.1**: update Freelens to 2.2. Do not use the release 1.0.0, which
  loads there: when its agent creates or updates a Pod, a Deployment or a Service from a
  whole manifest, it drops fields such as `env`, `volumes` or the probes, also from the
  resource in the cluster.
- **Freelens 1.4 and later 1.x**: use the release 0.7.1.

## Connect a model

In the preferences of the extension:

1. Turn on the provider: OpenAI, Anthropic or Google Gemini. The OpenAI provider is
   also the one for Ollama, a gateway and any other OpenAI-compatible API.
2. For anything but the provider's own API, set the **Base URL**, with the version
   in its path, such as `http://localhost:4000/v1`.
3. Save the API key.
4. Add the models you want to use. The list shows those that the provider offers to
   your key; type a part of a name to filter it. A model that is not in the list can
   be added by its full name.

Then choose one of the models in the chat. You can change it in the middle of a
conversation.

One provider is used at a time: turning one on turns off the others, which keep
their key, base URL and models. If you need models of several providers side by side,
put a gateway such as LiteLLM in front of them.

### Ollama

1. Install [Ollama](https://ollama.com) and start it.
2. Pull a model that supports
   [tool calling](https://ollama.com/search?c=tools): `ollama pull <model>`.
3. Give it a [large enough context](#the-context-of-a-local-model): move the slider in
   the settings of the Ollama app, or start the server with
   `OLLAMA_CONTEXT_LENGTH=32768 ollama serve`.
4. In the preferences of the extension, turn on **OpenAI** and set its **Base URL** to
   `http://localhost:11434/v1`.
5. Save any text as the **API key**. Ollama ignores it, but the chat needs one.
6. Add the model from the list, which shows what you have pulled, as `ollama list` does.

`ollama ps` shows the context of a loaded model.

### LM Studio

1. Install [LM Studio](https://lmstudio.ai) and download a model that supports tool use,
   which the app marks with a hammer.
2. Load it with a [large enough context](#the-context-of-a-local-model): set the context
   length among the load options of the model, or run
   `lms load <model> --context-length 32768`.
3. Start the server: **Start server** in the Developer tab, or `lms server start`.
4. In the preferences of the extension, turn on **OpenAI** and set its **Base URL** to
   `http://localhost:1234/v1`.
5. Save any text as the **API key**, or your token if you turned on authentication in
   LM Studio.
6. Add the model from the list.

`lms ps` shows the context of a loaded model.

### The context of a local model

A local model is often loaded with a small part of the context it could have, to save
memory. With less than 24 GiB of video memory, Ollama takes 4,096 tokens by default. The
instructions and the tools of the agent alone need more than that, and a list of ten
pods about 20,000 more. So:

- 16,384 tokens is the least that is of use;
- 32,768 or more is better, if your memory allows it.

The extension asks Ollama and LM Studio for the size. When the results of the tools do
not fit, it cuts them and says so in the chat; ask for less then, such as the pods of one
namespace. For another server, type the size into **Context size** of the OpenAI section.
Without it 128,000 tokens are assumed.

If a local model does not do well:

- **It thinks for long before it answers.** Turn on **Disable thinking mode**. With
  Ollama it needs a recent version, and a few models think anyway.
- **It answers without looking into the cluster, or calls the wrong tools.** Try a
  larger model: small ones make such mistakes often.
- **It is not in the list.** Check that the server runs and that the base URL ends
  with `/v1`.

### Gateways and other OpenAI-compatible APIs

Set the **Base URL** and the API key of the gateway in the OpenAI section, and use
the names of the models that it serves. This is also the way to DeepSeek, Qwen and
other providers.

- GPT-6, GPT-5.6, the GPT-5.x Pro models and the Codex models call tools only
  through the Responses API, so a gateway in front of them has to offer
  `/v1/responses` too.
- DeepSeek models work also behind a server that does not parse their tool calls:
  the extension finds the calls in the text.
- The **effort** that you choose in the chat is sent as it is, and a gateway may refuse
  the highest levels.

### API keys

A subscription that you use by signing in to an agent, such as Claude Code, is not an
API key and does not work here.

A key is saved encrypted, with the secret store of your system: the Keychain
on macOS, DPAPI on Windows, GNOME Keyring, KeePassXC or KWallet on Linux.
On a Linux desktop where Freelens does not find the secret store, start
it with `--password-store=gnome-libsecret` or `--password-store=kwallet6`.

Without a secret store, give the key in an environment variable of the Freelens
process. It takes precedence over a saved key, and the provider has to be turned on
for it too:

| Provider      | Environment variable                                                 |
| ------------- | -------------------------------------------------------------------- |
| OpenAI        | `OPENAI_API_KEY`                                                     |
| Anthropic     | `ANTHROPIC_API_KEY`                                                  |
| Google Gemini | `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` or `GOOGLE_API_KEY` |

A key that an earlier version saved in clear text is encrypted when the extension
starts, or removed when there is no secret store. Backups of the earlier preferences
file may still hold it.

## Use the chat

Open a cluster and click **Freelens AI** in the sidebar. Type a question, or start
with one of the ready ones above the prompt, such as "Why are pods failing?". To ask about
one object, use [**Ask AI**](#ask-about-an-object) in its menu.

### What the agent can do

- **Resources of any kind**, custom resources included: list, read, create, update,
  patch and delete them.
- **Pod logs**, also of the previous container after a crash, filtered to the lines
  that matter.
- **Workloads**: scale and restart them, and change the CPU and memory of a running
  Pod in place (Kubernetes 1.33 or newer).
- **Stuck objects**: evict a Pod with respect for its PodDisruptionBudget, force a
  deletion, or clear finalizers.
- **kubectl and helm**, for what the other tools do not cover, such as Helm releases.
- **Freelens itself**: the agent knows the namespaces you selected, the version of
  Freelens and its enabled extensions.

### Ask about an object

**Ask AI** in the menu of an object, or its icon in the toolbar of the details, opens a
dialog that puts the prompt together:

- **Suggested questions** for that kind of object, such as "Why is it crashing?". You can
  edit the question or type your own.
- **Context to read**: what the agent looks at first, such as the manifest, the events or
  the pod logs.
- **Time range** of the events, logs and rollouts.
- **Preview prompt** shows the prompt as it will be sent.

The agent reads all that with its own tools, so it asks for your approval as usual. While
it is still answering in the chat, the prompt waits in the prompt field for you to send it.

The entry is there for Events, the built-in kinds of Kubernetes and the custom resources of
many projects, such as Flux, Argo CD, cert-manager, Istio, Gateway API, External Secrets,
Kyverno and the Prometheus Operator. Secrets have none, as the agent reads them without their
values. For any other object, ask in the chat.

### Approvals

Every change is shown before it runs, as YAML or, when it replaces a whole
resource, as a diff, together with the current state of the resource, so that you
can go back to it. When the agent wants several changes at once, you decide about
each one. Reading the values of Secrets and pod logs asks too, unless you turn that
off in the preferences.

The mode next to the prompt says how much the agent may do without asking, for each
cluster:

- **Manual**, the default: it asks before every change.
- **Accept edits**: it creates, updates and patches resources and reads pod
  logs without asking, and asks before everything else.
- **Auto**: it asks only before a deletion, a `kubectl` or `helm` command not
  known to be safe, and the values of Secrets.
- **YOLO**: it never asks. The chat offers this mode only when you turn it on
  in the preferences.

Auto and YOLO are not remembered after a restart of Freelens.

### Conversations

- Each cluster has its own conversation, which survives a restart of Freelens.
- Each tool call is a line in the chat. Click it to see its input and its result.
- **Stop** ends an answer at any time. The agent remembers what it had already done.
- "/" lists the actions of the chat, such as changing the model, listing the tools,
  and compacting or clearing the conversation.
- The badges next to the prompt show the model and its effort, that is how much it thinks
  before it answers. Click one to change it, also in the middle of a conversation. The
  effort is for the models of Anthropic and Google, and for the reasoning models of
  OpenAI, DeepSeek and Qwen; any other model has no such badge.
- The first ring next to the prompt shows how full the context of the model is. Click
  it to see what fills it, from the definitions of the tools to the largest results,
  and to compact the conversation.
- The second ring shows the estimated cost of the chat against your limit. A note in
  the chat tells when the limit is reached, and the agent goes on. Click the ring for
  the token counts. A model without a known price, such as a local one, has no such
  ring; its token counts are in **Cost** of the "/" menu.
- A long conversation is compacted before it outgrows the context of the model.

## Preferences

Besides the providers and their models, you can set:

- **Context size** and **Disable thinking mode**, for
  [local models](#the-context-of-a-local-model);
- **Your ready questions**, next to the built-in ones;
- **Custom agent rules**, your own instructions for the agent;
- **Change the base prompt**, to replace the instructions of the agent itself. A
  changed prompt is not updated with the extension, so prefer the custom rules;
- the approvals of Secrets and pod logs, and whether the chat offers YOLO.

## MCP servers

This part is optional, and the only one that may need other programs. With
**Enable MCP** in the preferences, the chat uses the tools of your MCP
servers **instead of** the Kubernetes tools of the extension, and every call of a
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

### When an MCP server does not start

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

## Security and privacy

- **What the agent reads goes to the provider of the model**. With a
  local model it stays on your computer. The provider bills you for the requests; the
  extension has no service of its own. The MCP servers, if you use them, get the input
  of their tools.
- **Prices**: for the cost of a chat the extension downloads the public price list of
  LiteLLM. The request has no key and no data of yours.
- **Secrets**: the agent sees the names of the keys, and a value only with your
  approval, unless you turn that off. The value then goes to the model too. The chat hides it, but the
  stored conversation of the agent keeps it on your computer until you clear the
  chat. A value can also reach the agent in other ways, such as a pod log,
  `helm get values` or `kubectl exec`.
- **One cluster per chat**: the agent acts only on the cluster that the chat is open
  for, with your access to it.
- **API keys** are saved encrypted and sent only to the endpoint of their provider.
- **Requests** use the proxy and the certificates of the Freelens preferences. The
  requests to OpenAI ask it to keep no copy (`store: false`).

## Similar extensions

Freelens AI brings its own agent and needs only an LLM API. If you already work with
another AI agent, these extensions bring that one into Freelens. They can be
installed side by side.

- [Freelens for Claude](https://github.com/freelensapp/freelens-for-claude-extension):
  a chat in every cluster that runs on your own Claude Code, with its login.
- [AgentBridge](https://github.com/freelensapp/freelens-agentbridge-extension): OpenCode,
  Claude Code, GitHub Copilot CLI, Codex CLI or Pi in a terminal of Freelens, with a
  workspace for every cluster.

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

Two prompts, one in the chat and one from the dialog of "Ask AI", are sent to a model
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
