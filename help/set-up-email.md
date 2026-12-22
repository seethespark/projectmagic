# Set up email

For someone running their own copy of Project Magic. Email is needed for the daily email, and for people without a
GitHub account. It is sent through [Postmark](https://postmarkapp.com).

## Set up Postmark

1. In Postmark, create a server.
2. Under **Sender Signatures**, add your domain, and add the DNS records it shows you.
3. On the server's **API Tokens** page, copy the server token.

## Enter its values

Under **[Settings](/admin/settings)**, in *Email*:

| Setting | Value |
| --- | --- |
| Postmark server token | The server token |
| Email sender | A sender on the domain you verified, such as `Project Magic <pm@example.com>` |

Then turn *Email* on.

## Check it

In your own [Settings](/settings#email), enter your address. The link to confirm it should arrive within a minute. If it
doesn't, *Admin → Operations* shows what Postmark answered.
