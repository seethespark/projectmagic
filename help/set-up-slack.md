# Set up the Slack app

For someone running their own copy of Project Magic. If you only want to use Slack with your team, see
[Use Project Magic in Slack](slack.md).

## Create the app

1. Open [api.slack.com/apps](https://api.slack.com/apps) and choose **Create New App → From a manifest**.
2. Pick a workspace.
3. Choose *YAML*, paste this, and create the app:

```yaml
{{slack-manifest}}
```

The request URL must be the address that answers, and not one that redirects to it.

## Copy its values into the environment

All three are on the app's **Basic Information** page. Take them from the same app.

| Variable | Slack calls it |
| --- | --- |
| `SLACK_CLIENT_ID` | Client ID |
| `SLACK_CLIENT_SECRET` | Client Secret |
| `SLACK_SIGNING_SECRET` | Signing Secret |

Deploy again. Without the first two, Slack is off. Without the third, there are no buttons or shortcuts.

## Let other workspaces add it

Under **Manage Distribution**, activate public distribution. The app stays unlisted.

## Connect it

An admin [connects the team's workspace](slack.md#connect-your-teams-workspace), then each person links their own
account.

## Change an app you already have

Paste the manifest into its **App Manifest** page and save. If the scopes changed, each team's admin chooses *Connect
again*.
