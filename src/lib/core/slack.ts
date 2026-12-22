// The Slack app's direct message (PM43): the daily email's content (PM44) as Slack blocks, with plain
// text for notifications and for Slack clients that can't show blocks. Titles and reasons come from
// repositories, so Slack's three special characters are escaped and nobody can be mentioned.
import { m } from '#lib/text.ts';
import { kindWords, type DigestItem, type DigestProject } from './evidence.ts';
import type { Notice } from './email.ts';

/** What the bot may do in a workspace: write to people, in its own direct messages, and offer its
 * shortcuts, which Slack shows only with `commands` (BUG24). `docs/slack-app.yaml` asks for the same. */
export const SLACK_BOT_SCOPES = ['chat:write', 'commands', 'im:write'] as const;
/** What a person's own sign-in gives: who they are in Slack, and nothing else. */
export const SLACK_USER_SCOPES = ['openid'] as const;
/** The shortcuts' `callback_id`s (PM69), as the app's manifest names them. */
export const SHORTCUTS = { raise: 'raise', raiseMessage: 'raise_message' } as const;

/** Items listed for a project before "and N more", as in the email. */
const MOST = 20;
/** Slack refuses a section over 3,000 characters; a project's list is cut before that. */
const SECTION = 2900;
/** Built items given Accept and Send back, at most, so the message stays inside 50 blocks. */
const BUTTONS = 10;

/** What a button carries: the project and the item, as `<project id>:<item id>`. */
export const buttonValue = (project: string, item: string) => `${project}:${item}`;
export function readButton(value: string): { project: string; item: string } | null {
	const m = value.match(/^(prj_[0-7][0-9A-HJKMNP-TV-Z]{25}):([A-Za-z0-9.-]+)$/);
	return m ? { project: m[1], item: m[2] } : null;
}

export interface SlackMessage {
	text: string;
	blocks: Record<string, unknown>[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A link's label can't hold `|` or `>`, which would end it early. */
const label = (s: string) => esc(s).replace(/\|/g, '¦');
const link = (url: string, text: string) =>
	`<${url.replace(/[<>|]/g, encodeURIComponent)}|${label(text)}>`;

/** Titles and reasons come from repositories and can be any length: one line stays well inside a section. */
const short = (s: string, most = 300) => (s.length > most ? `${s.slice(0, most - 1)}…` : s);

const about = (i: DigestItem) => {
	const age =
		i.days === null
			? ''
			: `, ${i.days === 0 ? m.email_digest_today() : m.email_digest_days({ days: i.days })}`;
	return `${kindWords(i.kind)}${age}`;
};

const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } });
const button = (action: string, text: string, value: string, label: string, style?: string) => ({
	type: 'button',
	action_id: action,
	text: { type: 'plain_text', text },
	value,
	accessibility_label: label,
	...(style ? { style } : {})
});
const actions = (value: string, id: string) => ({
	type: 'actions',
	elements: [
		button('accept', m.slack_accept(), value, m.slack_accept_item({ id }), 'primary'),
		button('send_back', m.slack_send_back(), value, m.slack_send_item_back({ id }))
	]
});

/** The form Send back opens: what is wrong, for the agent. `meta` comes back with the answer. */
export function sendBackView(id: string, meta: string) {
	return {
		type: 'modal',
		callback_id: 'send_back',
		private_metadata: meta,
		title: { type: 'plain_text', text: m.slack_send_back() },
		submit: { type: 'plain_text', text: m.slack_send_back() },
		close: { type: 'plain_text', text: m.slack_cancel() },
		blocks: [
			section(m.slack_send_to_agent({ id: esc(id) })),
			{
				type: 'input',
				block_id: 'why',
				label: { type: 'plain_text', text: m.slack_what_is_wrong() },
				hint: {
					type: 'plain_text',
					text: m.slack_send_back_hint()
				},
				element: {
					type: 'plain_text_input',
					action_id: 'text',
					multiline: true,
					max_length: 3000
				}
			}
		]
	};
}

/** The daily message, or null when nothing waits and nothing needs them: an empty one isn't sent. */
export function slackDigest(
	projects: DigestProject[],
	notices: Notice[],
	settings: string,
	/** Whether to offer Accept and Send back (PM43): only when Slack can tell us they were pressed. */
	buttons = false
): SlackMessage | null {
	const some = projects.filter((p) => p.items.length);
	if (!some.length && !notices.length) return null;
	const total = some.reduce((n, p) => n + p.items.length, 0);
	const waiting = total ? m.slack_items_waiting({ count: total }) : null;
	const needs = notices.length ? m.slack_things_need({ count: notices.length }) : null;
	const blocks: Record<string, unknown>[] = [];
	if (needs) {
		blocks.push(section(`*${needs}*`));
		for (const n of notices) blocks.push(section(`${link(n.url, n.title)}\n${esc(n.text)}`));
	}
	if (waiting) blocks.push(section(`*${waiting}*`));
	let left = buttons ? BUTTONS : 0;
	for (const p of some) {
		let lines = [`*${link(p.url, p.name)}*`];
		let shown = 0;
		for (const i of p.items.slice(0, MOST)) {
			const why = i.waiting && i.kind !== 'reply' ? ` — ${esc(short(i.waiting))}` : '';
			const line = `• ${link(i.url, i.id)} ${esc(short(i.title))} (${about(i)})${why}`;
			// Buttons only while there is room for them and a section for each project still to come.
			const room = blocks.length + 4 + (some.length - some.indexOf(p)) <= 48;
			if (p.accept && i.kind === 'built' && left > 0 && room) {
				// A built item they may accept stands on its own, with its two buttons.
				left--;
				if (lines.length) blocks.push(section(lines.join('\n')));
				lines = [];
				blocks.push(section(line), actions(buttonValue(p.accept, i.id), i.id));
				shown++;
				continue;
			}
			if ([...lines, line].join('\n').length > SECTION - 40) break;
			lines.push(line);
			shown++;
		}
		const more = p.items.length - shown;
		if (more > 0) lines.push(`• ${link(p.url, m.slack_more({ count: more }))}`);
		if (lines.length) blocks.push(section(lines.join('\n')));
	}
	blocks.push({
		type: 'context',
		elements: [
			{
				type: 'mrkdwn',
				text: m.slack_asked_for({ settings: link(settings, m.slack_your_settings()) })
			}
		]
	});
	// Slack allows 50 blocks: the last ones give way to a link to everything.
	if (blocks.length > 50)
		blocks.splice(48, blocks.length - 49, section(link(settings, m.slack_and_more_link())));
	const summary = needs && waiting ? m.slack_both({ needs, waiting }) : (needs ?? waiting)!;
	return { text: m.slack_in_project_magic({ summary }), blocks };
}

/** A form that only says something, such as why there is nothing to raise. */
export function noticeView(title: string, text: string) {
	return {
		type: 'modal',
		title: { type: 'plain_text', text: title },
		close: { type: 'plain_text', text: m.slack_close() },
		blocks: [section(esc(text))]
	};
}

const option = (value: string, text: string) => ({
	text: { type: 'plain_text', text: text.slice(0, 75) },
	value
});

/** Raise an item (PM69): project, type, title and detail. Detail may start as a message's text. */
export function raiseView(
	projects: { value: string; label: string }[],
	detail: string,
	meta: string
) {
	return {
		type: 'modal',
		callback_id: 'raise',
		private_metadata: meta,
		title: { type: 'plain_text', text: m.slack_raise_title() },
		submit: { type: 'plain_text', text: m.slack_raise_it() },
		close: { type: 'plain_text', text: m.slack_cancel() },
		blocks: [
			{
				type: 'input',
				block_id: 'project',
				label: { type: 'plain_text', text: m.slack_project() },
				element: {
					type: 'static_select',
					action_id: 'value',
					options: projects.slice(0, 100).map((p) => option(p.value, p.label)),
					...(projects.length === 1
						? { initial_option: option(projects[0].value, projects[0].label) }
						: {})
				}
			},
			{
				type: 'input',
				block_id: 'type',
				label: { type: 'plain_text', text: m.slack_type() },
				element: {
					type: 'static_select',
					action_id: 'value',
					initial_option: option('feature', m.slack_feature()),
					options: [
						option('feature', m.slack_feature()),
						option('bug', m.slack_bug()),
						option('chore', m.slack_chore())
					]
				}
			},
			{
				type: 'input',
				block_id: 'title',
				label: { type: 'plain_text', text: m.slack_title() },
				element: { type: 'plain_text_input', action_id: 'value', max_length: 120 }
			},
			{
				type: 'input',
				block_id: 'detail',
				optional: true,
				label: { type: 'plain_text', text: m.slack_detail() },
				hint: {
					type: 'plain_text',
					text: m.slack_detail_hint()
				},
				element: {
					type: 'plain_text_input',
					action_id: 'value',
					multiline: true,
					max_length: 3000,
					...(detail ? { initial_value: detail.slice(0, 3000) } : {})
				}
			}
		]
	};
}
