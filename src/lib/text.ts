// The words people read, from the message catalogue in their locale (PM92). Server and browser alike:
// Paraglide's middleware (hooks.server.ts) sets the locale for a request, and the browser reads it
// from the page.
import * as messages from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { messageId, problem, type Code, type ParamsOf, type Problem } from '#lib/core/problem.ts';

export { messages as m };

type MessageFunction = (inputs?: Record<string, unknown>) => string;
/** Not a literal lookup on purpose: any registered code can arrive, and codes.test.ts proves each has a message. */
const lookup = messages as unknown as Record<string, MessageFunction | undefined>;

/** A problem in the reader's words. */
export function say(p: Problem): string {
	const message = lookup[messageId(p.code)];
	return message ? message(p.params ?? {}) : messages.error_unknown();
}

/** A code's words, for the edge: a form's answer, a Slack reply. */
export const sayCode = <C extends Code>(code: C, ...params: ParamsOf<C>): string =>
	say(problem(code, ...params));

/** A refused `Result`, with its code and the reader's words for it. */
export function refuse<C extends Code>(code: C, ...params: ParamsOf<C>) {
	return { ok: false as const, reason: sayCode(code, ...params), code };
}

/** The body for SvelteKit's `error()`: the words, and the code beside them. */
export const errorBody = <C extends Code>(
	code: C,
	...params: ParamsOf<C>
): { message: string; code: Code } => ({
	message: sayCode(code, ...params),
	code
});

/** The reader's locale, or the default outside a request (a cron run, a test). */
export function locale(): string {
	try {
		return getLocale();
	} catch {
		return 'en-GB';
	}
}
