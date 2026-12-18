// What someone with no GitHub account may write (PM70, spec §11.2a). Project Magic's GitHub App
// commits for them, so GitHub can't refuse them anything: these rules are the only ones.
import { parseBacklog, type Item } from './backlog.ts';
import { splice, SpliceError, type Op } from './splice.ts';
import { routineCheck } from './accept.ts';

/** Their name as it is written in a repository. They chose it, so only letters, numbers and plain
 * punctuation are kept: no `@`, which would mention someone, and no markdown. */
export const writtenName = (name: string | null): string =>
	(name ?? '')
		.replace(/[^\p{L}\p{M}\p{N} .,'’-]/gu, '')
		.replace(/\s+/g, ' ')
		.trim() || 'someone';

/** The body of a commit the App makes for them: a commit on its own would name only the App. */
export const onBehalf = (names: string[]): string => {
	const all = [...new Set(names.map(writtenName))];
	return `Made in Project Magic by ${all.join(', ')}, with no GitHub account.`;
};

/** A commit message the App writes for them, from the one made for a person: without the titles they
 * typed, which GitHub would act on in a commit on main (`Fixes #12`, `[skip ci]`, a mention). Ids are
 * kept, with anything but plain id characters taken out. */
export function plainMessage(message: string): string {
	const m = message.match(/^(\w+): (\d+ edits \([^)]*\)|accept .*|\S+ \S+)/);
	return m ? `${m[1]}: ${m[2].replace(/[^A-Za-z0-9.,() …-]/g, '')}` : 'Backlog: edit';
}

/** Files that steer agents or hold the project's settings, whatever the configuration calls them. */
export const steering = (path: string): boolean =>
	/(^|\/)(agents|claude)\.md$/i.test(path) ||
	/(^|\/)\.(github|claude)\//i.test(path) ||
	path === '.projectmagic.yml';

/** Items by id; a second with the same id is kept apart from the first. */
function byId(text: string): Map<string, Item> {
	const out = new Map<string, Item>();
	for (const i of parseBacklog(text).items) {
		let key = i.id;
		for (let n = 2; out.has(key); n++) key = `${i.id}#${n}`;
		out.set(key, i);
	}
	return out;
}

const JUDGED = ['change', 'waiting', 'comment', 'reply'] as const;

/**
 * Why a change needs permission to accept items, or null. It compares the whole file before and
 * after, so it doesn't matter how the change was made, even through another field's text. Beside
 * making an item done, that is making it built, setting any item's `Change:` (a new item's included),
 * turning what any item waits on from something specific, or one person's check, into a check that
 * could be routine (anyone's, as it can't tell who the project's people are) or nothing, or changing
 * what else the `accept` setting judges a built one by (PM68): each could have it accepted with nobody
 * looking, once it is built. A specific reason can be changed for another one.
 */
export function needsAccept(before: string, after: string): string | null {
	const was = byId(before);
	for (const [key, now] of byId(after)) {
		const status = now.meta?.status;
		const old = was.get(key)?.meta;
		if ((old?.change ?? null) !== (now.meta?.change ?? null))
			return `Setting the kind of change of ${now.id} is for someone who can accept items`;
		const waited = old?.waiting ?? null;
		const waits = now.meta?.waiting ?? null;
		if (old && waits !== waited && !routineCheck(waited, []) && routineCheck(waits, 'anyone'))
			return `${now.id} waits on ${waited}; only someone who can accept items can drop that`;
		if (status !== 'done' && status !== 'built') continue;
		if (old?.status !== status)
			return `You can’t make ${now.id} ${status}: ask a team admin to let you accept items`;
		if (status === 'built' && JUDGED.some((k) => (old[k] ?? '') !== (now.meta![k] ?? '')))
			return `${now.id} is built, and changing what it waits on is for someone who can accept items`;
	}
	return null;
}

/** The same for one edit, from the item's source as it is now, so a refusal comes at once and not
 * when a batch is saved. */
export function opNeedsAccept(op: Op, source: string | null): string | null {
	if (op.op === 'move' || op.op === 'remove') return null;
	const before = op.op === 'add' ? '' : (source ?? '');
	try {
		return needsAccept(
			before,
			splice(before, op.op === 'add' ? { ...op, to: { section: 0, at: 'end' } } : op)
		);
	} catch (e) {
		// What can't be applied is reported by the write itself.
		if (e instanceof SpliceError) return null;
		throw e;
	}
}
