import { agcscanlation } from './agcscanlation.js';
import { ags } from './ags.js';
import { ahstudios } from './ahstudios.js';
import { amascan } from './amascan.js';
import { acescans } from './acescans.js';
// Only providers currently retained for MangaPlay. Unverified/blocked sources remain
// in the repository but are not exposed until their catalogues and readers work.
export const providers = [agcscanlation, acescans];
export const byId = id => providers.find(p => p.id === id);
