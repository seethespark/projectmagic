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

## Enter its values

| Setting | Where it comes from |
| --- | --- |
| `github.app_id` | *App ID*, on the App's page |
| `github.client_id` | *Client ID*, on the same page |
| `github.client_secret` | **Generate a new client secret** |
| `github.private_key` | **Generate a private key**, then the contents of the `.pem` file |
| `github.app_slug` | The end of the App's address, `github.com/apps/…` |
| `github.webhook_secret` | The webhook secret you made above |

On a new copy nobody can sign in yet, so enter each from the folder the app is installed in. It asks for the value:

```sh
make setting NAME=github.client_id
```

Set `session.secret` the same way, to the output of `openssl rand -hex 32`, and `admin.bootstrap_login` to your GitHub
login. Once you have signed in, change any of them under **[Settings](/admin/settings)**.

## Check it

Push to a connected repository. The App's *Advanced* tab on GitHub lists each delivery, and the project's time changes
within seconds. *Admin → Operations* says if deliveries are being refused.

The [README](https://github.com/seethespark/projectmagic#setting-up) covers the database and the rest of the set-up.
