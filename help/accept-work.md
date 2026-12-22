# Accept what was built

When an agent's work is merged, its item becomes *built*. It isn't finished until a person has checked it.

## Accept or send back an item

1. Open the item. *Overview* and the *Board* show what is built.
2. Check the work in the running product.
3. Choose **Accept**. The item is done.

If something is wrong, choose **Send back** and say what. Your words become a comment on the item, and it goes back to
the agent.

## Accept an item from Slack

The daily Slack message has **Accept** and **Send back** beside each built item. They do the same as on the page.
[Link your Slack account](slack.md#link-your-slack-account) first.

## Accept several at once

A project can allow some items to be accepted without checking each one. Set `accept` in its `.projectmagic.yml`:

| Value | What can be accepted together |
| --- | --- |
| `none` | Nothing. Each item is checked by hand. This is the default |
| `internal` | Items marked `Change: routine`, and ones marked `reviewed` whose pull requests were approved |
| `all` | Every built item that waits only for a routine check |

The *Accept built items* page then lists what the rule covers, with the evidence, and what still waits for you and why.
Untick anything you want to look at first.

With `accept_auto: true`, covered items are accepted without anyone pressing a button, once their tests have passed.

## If there is no Accept button

- The item isn't built or in review yet.
- You are a *viewer* on this project. Ask a team admin to make you an editor.
- You have no GitHub account, and accepting hasn't been given to you. An admin chooses *editor, can accept* for you on
  *Access*.
