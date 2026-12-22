import { m } from '#lib/text.ts';
import { problem, type Problem } from './problem.ts';
// What the feedback button accepts (PM35). Pure, so the dialog and the server agree.
/** Read when shown, so the words are in the reader's locale. */
export const SCORES = [
	{
		value: 1,
		get label() {
			return m.feedback_score_1();
		}
	},
	{
		value: 2,
		get label() {
			return m.feedback_score_2();
		}
	},
	{
		value: 3,
		get label() {
			return m.feedback_score_3();
		}
	},
	{
		value: 4,
		get label() {
			return m.feedback_score_4();
		}
	},
	{
		value: 5,
		get label() {
			return m.feedback_score_5();
		}
	}
] as const;

export const MAX_COMMENT = 4000;
/** One account may send this many in an hour. */
export const HOURLY_LIMIT = 10;

export interface FeedbackInput {
	score: number | null;
	comment: string;
	page: string;
}

export function readFeedback(body: unknown): FeedbackInput | { error: Problem } {
	const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
	const score = b.score === undefined || b.score === null ? null : b.score;
	if (
		score !== null &&
		!(Number.isInteger(score) && (score as number) >= 1 && (score as number) <= 5)
	)
		return { error: problem('feedback.score_range') };
	const comment = typeof b.comment === 'string' ? b.comment.trim() : '';
	if (comment.length > MAX_COMMENT)
		return { error: problem('feedback.too_long', { most: MAX_COMMENT }) };
	if (score === null && !comment) return { error: problem('feedback.empty') };
	// Only a path on this site: never a URL someone chose.
	const page = typeof b.page === 'string' && /^\/[^\s]{0,300}$/.test(b.page) ? b.page : '';
	return { score: score as number | null, comment, page };
}
