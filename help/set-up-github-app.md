# Set up the GitHub App

For someone running their own copy of Project Magic. The addresses below are filled in for the copy you are reading
this on.

## Register the App

On GitHub, open **Settings → Developer settings → GitHub Apps → New GitHub App**, and copy these values:

| Setting | Value |
| --- | --- |
| GitHub App name | Anything unique on GitHub |
| Homepage URL | `{{origin}}` |
| Callback URL | `{{origin}}/auth/github/callback` |
| Expire user authorization tokens | On |
| Request user authorization (OAuth) during installation | Off |
| Setup URL | `{{origin}}/tenant/installations/setup` |
| Redirect on update | On |
| Webhook URL | `{{origin}}/api/github/webhook` |
| Webhook secret | The output of `openssl rand -hex 32` |

## Give it permissions

Under *Repository permissions*:

| Permission | Access |
| --- | --- |
| Contents | Read and write |
| Pull requests | Read and write |
| Metadata | Read-only |
| Deployments | Read-only |
| Actions | Read-only |

Under *Subscribe to events*, tick **Push**, **Pull request**, **Create** and **Delete**.

## Copy its values into the environment

| Variable | Where it comes from |
| --- | --- |
| `GITHUB_APP_ID` | *App ID*, on the App's page |
| `GITHUB_CLIENT_ID` | *Client ID*, on the same page |
| `GITHUB_CLIENT_SECRET` | **Generate a new client secret** |
| `GITHUB_APP_PRIVATE_KEY` | **Generate a private key**, then the contents of the `.pem` file |
| `GITHUB_APP_SLUG` | The end of the App's address, `github.com/apps/…` |
| `GITHUB_WEBHOOK_SECRET` | The webhook secret you made above |

Deploy again so that they are read.

## Check it

Push to a connected repository. The App's *Advanced* tab on GitHub lists each delivery, and the project's time changes
within seconds. *Admin → Operations* says if deliveries are being refused.

The [README](https://github.com/seethespark/projectmagic#setting-up) covers the database and the rest of the set-up.
