# Look after your own copy

For the platform admin of a copy of Project Magic. These pages are under **Admin**, in the menu at the top right.

## Set it up

- [The GitHub App](set-up-github-app.md), which every copy needs
- [Slack](set-up-slack.md), if you want it
- [Email](set-up-email.md), if you want it

Keys, secrets and which features are on are under **[Settings](/admin/settings)**, in *Service settings*. A change
reaches every server within three minutes.

## See whether it is healthy

**[Operations](/admin/ops)** lists what needs attention, what it means and how to fix it. A person who reports an error
can give you its reference: enter it there to find the error.

Point an uptime check at `{{origin}}/api/health`.

## Decide who can create a team

On **[Settings](/admin/settings)**, choose whether anyone may sign up, whether you approve each new team, or whether
sign-up is closed. You approve waiting teams on **[Tenants](/admin/tenants)**.

## Be told when something breaks

On **[Settings](/admin/settings)**, under *Alerts*, enter a Slack webhook. You get one message when a problem starts and
one when it clears.

## See what changed

**[Audit](/admin/audit)** lists what admins did. *Changes* lists each change to a record, and who made it.

## See what was sent

**Admin → Support** lists the latest emails and Slack messages: what each was, when, which team it was
for, and whether it was sent. Who it went to is masked. If someone says their sign-in link or invitation
never came, look here: *Refused* means the mail service or Slack said no (an address that bounced, or an app no longer in the workspace), *Not set up* that
email is off in **Admin → Settings**, and *Sent* that it left Project Magic, so their spam folder is next.

Sign-in links and the words of a repository are never kept. A record is removed after 400 days, or 90 for
an alert.

## Let an agent read how it is doing

The Insights API at `/insights/v1/` answers five questions, as JSON: `feedback`, `errors`, `events`, `jobs`
and `deploys`. Add `?days=` to look back further than 30 days, up to 400.

In **Admin → Agents**, add an agent by name and copy its token, which is shown once. The agent sends it as
`Authorization: Bearer …`. A token lasts 90 days; **New token** replaces it, and the old one works for one more
day. **Remove** stops it at once.

It gives counts and no names: no error messages, comments with names, addresses and numbers taken out, and
small counts hidden where they could point at someone. Each call is recorded, and an agent may make 60 an hour.
