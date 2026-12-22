import { helpIndex } from '#lib/server/help.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ pages: helpIndex() });
