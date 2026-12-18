// Components hold no user-facing string literals (standards.md §3; PM92). Copied from Datamunger's web app,
// which owns the original. It flags, in Svelte markup:
//   - text containing a letter (`<h1>Sign in</h1>`), and
//   - literal values of the attributes people read (`title`, `alt`, `placeholder`, `aria-label`, ...).
// Expressions (`{m.ui_sign_in_title()}`) are fine, and so is punctuation on its own (a bullet, a dash).

const READ_BY_PEOPLE = new Set([
	'title',
	'alt',
	'placeholder',
	'aria-label',
	'aria-description',
	'aria-placeholder',
	'aria-roledescription',
	'label'
]);

/** @param {string} text */
const hasLetter = (text) => /\p{L}/u.test(text);

/** @type {import('eslint').Rule.RuleModule} */
export const noRawText = {
	meta: {
		type: 'problem',
		schema: [],
		messages: {
			text: 'User-facing text must come from the message catalogue (messages/en-GB.json), not the markup: {{text}}',
			attribute:
				'The `{{name}}` attribute is read by people: use a message from the catalogue, not a literal'
		}
	},
	create(context) {
		return {
			/** @param {any} node */
			SvelteText(node) {
				// What is inside <style> and <script> is code, not text people read.
				if (
					node.parent?.type === 'SvelteStyleElement' ||
					node.parent?.type === 'SvelteScriptElement'
				)
					return;
				if (hasLetter(node.value)) {
					context.report({
						node,
						messageId: 'text',
						data: { text: node.value.trim().slice(0, 40) }
					});
				}
			},
			/** @param {any} node */
			SvelteAttribute(node) {
				const name = node.key?.name;
				if (typeof name !== 'string' || !READ_BY_PEOPLE.has(name.toLowerCase())) return;
				for (const part of node.value ?? []) {
					if (part.type === 'SvelteLiteral' && hasLetter(part.value)) {
						context.report({ node: part, messageId: 'attribute', data: { name } });
					}
				}
			}
		};
	}
};

export default { rules: { 'no-raw-text': noRawText } };
