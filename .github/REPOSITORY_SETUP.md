# GitHub repository setup

These are recommended settings for maintainers of [gabriel1ll7/Seating-Planner](https://github.com/gabriel1ll7/Seating-Planner). Editing this file does not change the repository settings.

## About

On the repository home page, edit **About** and use this description:

> Self-hosted seating chart planner for weddings, conferences and family events. Arrange tables and guests on a drag-and-drop canvas and share a read-only link.

Suggested topics:

```text
seating-chart seating-arrangement event-planning wedding-planner guest-management drag-and-drop self-hosted docker-compose postgresql react typescript konva jotai vite bun
```

Leave **Website** blank unless you maintain a public deployment. Never link to an actual event: anyone with its venue link can read the guest names.

For **Settings → General → Social preview**, use a 1280 × 640 image of the editor with fictional names. Show a table, the guest list and the project name. Keep the edit-key dialog closed and crop out the address bar.

## Contributions

- Under **Settings → General**, enable Issues. Enable Discussions only if you plan to moderate it.
- Check that [New issue](https://github.com/gabriel1ll7/Seating-Planner/issues/new/choose) offers the [bug report](ISSUE_TEMPLATE/bug_report.md) and [feature request](ISSUE_TEMPLATE/feature_request.md) templates. Keep the `bug` and `enhancement` labels available.
- Check that new pull requests use the [PR template](PULL_REQUEST_TEMPLATE.md) and that contributors can find the [setup and test instructions](../CONTRIBUTING.md).

## Actions and branch protection

1. Keep `main` as the default branch. Allow GitHub Actions to run the [CI workflow](workflows/ci.yml), including the Docker Compose and PostgreSQL concurrency check.
2. Review a [workflow run](https://github.com/gabriel1ll7/Seating-Planner/actions/workflows/ci.yml) before creating rules for `main`. If requiring status checks, select the job names GitHub actually reports. Consider requiring a pull request and resolution of review conversations before merging.
3. Check the [README](../README.md) badges after CI has run on `main`. The CI badge reads the workflow result and the license badge reads GitHub's detection of [LICENSE](../LICENSE). The stack badges identify technologies, not test results.

## Security

Review the repository's security settings and enable Dependabot alerts, security updates, secret scanning and push protection where available. Keep deployment credentials out of the repository, issue reports and CI logs. Use disposable data for tests and public previews.
