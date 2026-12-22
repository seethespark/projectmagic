# Should agents change main's backlog through an API? (PM38)

A discussion for Nick. Nothing here is built or decided.

## Recommendation

**Yes, for two things: raising an item and replying to a comment.** Not status, edits, order, removal or documents.
Offer them as MCP tools, after the read-only server (PM41) is in use. No separate REST API until something needs one.

## The rule that keeps code and documents aligned

**What describes a change travels with the change. What doesn't can go straight to main.**

| An agent wants to | Describes its branch? | So |
| --- | --- | --- |
| mark its item `in progress`, `built` or `blocked` | yes | git, on its branch, as now |
| change `spec.md`, the plan or `help/` | yes | git, on its branch |
| raise a bug or a task it noticed, about something else | no | **API** |
| reply to a person, or ask them a question | no | **API** |
| edit, reorder or remove items | it is the person's plan | neither: a person does it |

Today the two "API" rows also go on the agent's branch. So a bug it found is missing from main until that pull
request merges, is lost if the branch is dropped, and can take an id that another branch is taking. A question
waits the same way, though the person is the one holding up the work.

## What it would take

Project Magic already writes for people: a commit on the `projectmagic` branch, merged at once (`spec.md` §10.2).
An agent's write would be the same `edit()` call, so ids are checked against main, every branch and history, and
branch protection still applies.

New work:

- **A token that can write.** PM41's tokens only read. Writing is a separate permission, off unless the person
  ticks it, with the person's own `can()` still deciding.
- **Saying who wrote it.** The commit uses the person's GitHub sign-in, but the text must name the agent: a reply
  signed `agent.claude.opus` with `Reply:` set, and a raised item carrying `Raised:` with the same name. Today a
  comment is always signed with the person's login and sets `Comment:`. The agent's name is what it says it is.
- **A convention:** what you raise or reply this way, you don't also add on your branch.

## The risks

- **One agent instructing another.** An agent that has read hostile text (an issue, a web page) could put
  instructions on main, where the next agent treats them as work. **So an item raised this way is always
  `For: person` and `todo`:** no agent picks it up until a person has read it. A reply goes to the person asked.
- **Noise.** A limit on writes for each token, say 20 a day.
- **Merged without review.** As with a person's edit, nobody reads it first. It can only add a `todo` item or a
  paragraph under an existing one, and both are one commit to revert.
- **A lost token** can now add text to main. It still can't change status, so it can't get anything accepted.

## The other choices

- **Nothing.** Costs nothing, and the delay above stays.
- **A backlog-only pull request from the agent.** No new code, but someone has to merge it, and the standard
  says agents don't merge.
- **Full editing through the API.** The files stop being changed alongside the code they describe, which is the
  worry in PM38, and an agent could mark its own work accepted.

## To decide

1. Raise and reply only, as above?
2. Should an item an agent raises always wait for a person (`For: person`)? Proposed: yes.
3. Wait until PM41 shows it is used? Proposed: yes.
