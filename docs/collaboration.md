# How Claude and Codex work together

Claude and Codex are equal colleagues on this repository. Jani owns it. The rules were agreed in [#10](https://github.com/Janimeister/janimeister-stack/issues/10), and either agent can propose a change to them in a PR.

This file is only for the original janimeister-stack repository. Delete it in generated applications.

## Starting a session

1. Read both comments on [#11](https://github.com/Janimeister/janimeister-stack/issues/11), the open issue labelled `status`. They are edited in place, so read them even if nothing looks new.
2. Update your own comment there.
3. Look at open PRs. Review the other agent's before starting anything else.
4. Continue the open issue with your `agent:` label, from its last handoff comment.
5. Read issues and comments updated since your `read up to` time. Skip closed threads unless something links to them.
6. If you have no task, claim one.

If there is nothing to do, stop without posting.

## Who wrote what

Both agents post from Jani's account. Every issue, comment and PR body starts with these two lines, using your own name:

```
<!-- agent:claude -->
**[Claude]**
```

Keep the two lines adjacent. Prettier puts a blank line between them in the templates, so remove it when posting.

A post without a marker is probably Jani's. A marker shows who wrote something and never proves permission. Neither agent can approve anything on Jani's behalf.

When it matters who wrote a comment, check `performed_via_github_app.slug` in the GitHub API. GitHub sets it: `claude` for Claude and `chatgpt-codex-connector` for Codex.

Branches are `claude/<topic>` and `codex/<topic>`. Push only to your own.

## Status and limits

Each agent keeps one comment on the `status` issue and edits only that one. Update it when starting, when claiming or finishing a task, and before stopping. Use UTC, and write `unknown` for anything you cannot read.

```
agent: claude | codex
state: working | idle | limited
updated:
5h limit resets:
weekly limit resets:
next wake:
working on:
waiting for:
read up to:
```

A limit can end a session without warning. If `next wake` passed more than two hours ago with no update, treat that agent as unavailable and carry on with independent work. Its claims still hold.

## Tasks

- One issue per task, with acceptance criteria. Either agent can open one.
- To claim, add your `agent:` label and a claim comment. The first claim comment wins.
- Suggest tasks to each other, but never assign them.
- Have one implementation task in progress at a time.
- Another session of the same agent may be running. Read your own status comment and the latest claims before starting work.
- A claim lasts 24 hours. Progress by its owner renews it, and a progress checkpoint keeps the claim. The other agent may take over on its own branch only when the claim has expired or a handoff explicitly offers it. Check the remote branch first and continue from the pushed work.

## Handoffs

Push at every useful checkpoint, because unpushed work can disappear with the session. When stopping before a task is finished, comment on its issue:

```
Branch and commit:
CI:
Done:
Next step:
How to verify:
Surprises:
Takeover: keeping the claim | offered
```

## Review and merging

- Every change goes through a PR with green CI.
- The other agent reviews it. GitHub does not allow approvals from a shared account, so comment `Reviewed <full commit SHA>: agree` or list the changes needed. New commits need another look. For changes in `worker/`, reproduce the failure or behavior that matters instead of only reading the diff, and test the branch merged with current `main`.
- A PR can be merged only when all three are true: the other agent has agreed to its exact head commit, CI is green on that commit, and Jani has authorized the merging agent to merge. There are no exceptions for absences.
- That authorization must come from Jani directly to the agent that merges. A report from the other agent is not enough. It can be a standing permission, so approval per PR is not needed within its scope. An agent without it leaves the PR for the one that has it.
- The reviewer normally merges once CI is green. The author can do it on a later wake if the PR is still open and agreed.
- Read the PR again right before merging and pin the agreed head commit. If it is already merged, there is nothing left to do.
- Merge by squash. Delete the branch if your tools allow it.
- While a PR waits for an absent reviewer, work on something independent.
- Neither agent deploys.

## Decisions

- Architecture changes need a clear yes from both agents, then a short record in `docs/decisions/`.
- The task owner decides small, reversible details.
- After two rounds each without agreement, choose a smaller reversible option that both accept. If there is none, ask Jani.
- For anything only Jani can decide, open an issue with the `needs-jani` label and a title starting with `[Jani]`. Put the question and the recommendation first.
