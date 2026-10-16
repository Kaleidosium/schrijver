# Triage labels

The five canonical triage roles map to these local issue statuses.

| Canonical role    | Status in this tracker | Meaning                                         |
| ----------------- | ---------------------- | ----------------------------------------------- |
| `needs-triage`    | `needs-triage`         | A maintainer needs to evaluate the issue.       |
| `needs-info`      | `needs-info`           | Waiting for more information from the reporter. |
| `ready-for-agent` | `ready-for-agent`      | Specified and ready for an agent to implement.  |
| `ready-for-human` | `ready-for-human`      | Requires human implementation.                  |
| `wontfix`         | `wontfix`              | The issue will not be implemented.              |

When a skill asks to apply a triage label, set the issue file's `Status:` line to the corresponding string. For example, `Status: ready-for-agent`.

`claimed` and `resolved` are workflow statuses defined in `docs/agents/issue-tracker.md`, outside the five triage roles.
