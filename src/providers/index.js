
import { agcscanlation } from './agcscanlation.js';
import { ags } from './ags.js';
import { ahstudios } from './ahstudios.js';
import { amascan } from './amascan.js';
import { acescans } from './acescans.js';
import { adonisfansub } from './adonisfansub.js';

// Active MangaPlay providers
export const providers = [
  agcscanlation,
  acescans,
  adonisfansub
];

export const byId = id =>
  providers.find(p => p.id === id);
