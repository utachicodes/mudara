# Governance

## Roles

- **Maintainer:** utachicodes. Reviews and merges pull requests, triages
  issues, sets the roadmap, and makes the final call when there is no
  agreement.
- **Contributors:** anyone who opens an issue, reviews a pull request, or
  sends code or docs.

As the project grows, regular contributors may be invited to become
maintainers. This document will be updated when that happens.

## How decisions are made

| Change | How it is decided |
| --- | --- |
| Bug fixes, tests, docs, small features | A pull request with green CI and maintainer approval |
| New public API, new audit rule, new package | An issue that states the goal, scope, and acceptance criteria, agreed before the pull request |
| Breaking changes, changes to the audit issue format, new integrations | An RFC in `docs/rfcs/`, accepted before implementation |

The maintainer aims to reply to issues and pull requests within a week. Silence
is not a no: ping the thread if it goes quiet.

## Roadmap

The roadmap is the list of issues labeled `roadmap`, summarized in the README.
Every roadmap issue has a goal, scope, and acceptance criteria. Issues that
depend on others say so under "Blocked by".

To propose a roadmap item, open a feature request. If it changes public
behavior widely, write an RFC. The maintainer adds the `roadmap` label when an
item is accepted.

## Stability

Mudara is at 0.x. Minor versions may include breaking changes, and each one
is called out in the release notes with a migration note. Audit issue codes in
`AUDIT_RULES` are treated as stable even before 1.0: renaming or removing one
needs an RFC.
