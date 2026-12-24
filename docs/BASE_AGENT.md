# Base Agent for Freelens-AI

The Base Agent for Freelens-AI is an AI agent designed to assist
users with Kubernetes-related tasks. It intelligently responds to user queries
and interacts with your cluster using a set of built-in tools — all with
optional human approval.

## Features

Cluster Analyzer Scans a specified Kubernetes namespace for warning events,
providing clear explanations and actionable remedies for each issue.

Kubernetes Operator Executes basic Kubernetes operations (see tool list below)
with human-in-the-loop validation for safety and control.

Kubernetes Explainer Answers general questions about Kubernetes concepts,
objects, and best practices.

## Tools

The agent works on any resource kind — built-in kinds and
CRDs alike — and can perform the following actions:

- List, get, create, update, patch, and delete any Kubernetes resource
- Read the values of chosen keys of a Secret; a list or a get of Secrets returns
  the names of the keys only
- Read pod container logs, including the previous instance, with a
  regular-expression filter
- Resize a running pod in place (`resize` subresource) or scale a workload
- Delete pods with eviction, force delete, or finalizer-clearing variants
- Rollout restart of workloads
- Read the Kubernetes server version
- Analyze warning events in a namespace or in the whole cluster
- Tell the version of Freelens, its enabled extensions and the namespaces selected
  in it
- Run `kubectl` and `helm` for what the other tools do not cover

Read and analysis tools return trimmed output: `metadata.managedFields` is
stripped by default, and JSONPath-style field selectors can limit the result to
only the fields that matter. The tools run in the main process of Freelens and
reach the cluster of the chat through Freelens; a list without a namespace
covers all namespaces.

Note: All write actions are gated by human approval to ensure operational
safety, and so is a `kubectl` or `helm` command that is not known to only read.
Reading the values of Secrets and pod logs needs an approval too, unless you turn
it off in the preferences.
