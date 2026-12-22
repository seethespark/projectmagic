# Connect a repository

Project Magic reads repositories through a GitHub App that you install on your account or organisation. You need to be
an admin of your team, and to own the GitHub account or be an owner of the organisation.

## Create your team

A team holds your people, your GitHub accounts and your settings. After you sign in for the first time, *Welcome* asks
for its name and its address. The address can't be changed later.

If you see a notice that your team waits for approval, you can connect GitHub once it is approved. If you were invited
to a team, choose **Join** on the same page instead.

## Install the App and choose repositories

1. Open your name at the top right, then **Team → [Installations](/tenant/installations)**.
2. Choose **Install on a GitHub account**. GitHub opens.
3. Pick the account, then *Only select repositories*, and tick the ones you want.
4. Choose **Install**. GitHub brings you back, and the repositories are read for the first time.

Each repository becomes a project in the sidebar. To add or remove one later, change the selection in the App's
settings on GitHub.

If the App is already on the account, it is listed under *Already installed, not yet connected*. Choose **Connect**.

## What is added to your repository

Choosing a repository lets Project Magic commit to it. The first time it sees one, it opens a pull request that adds
whichever of these are missing, and merges it at once:

| File | What it is for |
| --- | --- |
| `backlog.md` | The work to do |
| `bugs.md` | Bugs, in the same format |
| `.projectmagic.yml` | Settings, each commented out at its default |
| `AGENTS.md`, `CLAUDE.md` | How your coding agents should write items, branches and pull requests |

What you already have isn't changed, except that a *Project Magic* section is added to the end of your agents'
instructions. If your main branch is protected, the pull request waits for you to merge it.

## Disconnect a GitHub account

On **Team → [Installations](/tenant/installations)**, choose **Disconnect**. Tick *also uninstall the App on GitHub* to
remove its access there as well. Your files stay in your repositories.
