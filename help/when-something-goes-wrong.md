# When something goes wrong

What common messages mean, and what to do about them.

## You see an error with a reference

The error was recorded. Try again in a moment. If it happens again, choose **Tell us what you were doing** on the error
page: the message starts with the reference, which lets us find what went wrong.

## A page says "Not found" or "Not allowed"

The page may not exist, or it may belong to a project you can't see. If you belong to more than one team, open the menu
at the top right and switch to the right one. Otherwise ask a team admin for access.

## Your edit hasn't reached the main branch

Edits go through a pull request that is normally merged at once.

- **The main branch needs a review.** The edit waits until someone reviews and merges it. A maintainer can choose
  **Merge** on the project. They can also let Project Magic approve these: open *Approval settings*, beside it.
- **You must sign in to GitHub again.** Your edits are held, and nothing is lost. Sign out, sign in again, and they are
  saved.

## A project isn't up to date

Choose **Refresh** on the project. If it shows an error or a red dot, check that the App is still installed on that
repository, on **Team → [Installations](/tenant/installations)**. A project marked *over the plan* isn't kept up to date.

## An item is missing or looks wrong

Each item needs a heading that starts with its own id, with the status line directly under it:

```markdown
### OR12 Invoices as PDF
**Status:** todo · **Size:** M
```

A heading without an id is treated as a note.

## Tell us

Choose **Feedback** at the top of any page once you are signed in, or write to the address at the foot of this one.
