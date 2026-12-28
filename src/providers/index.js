import { agcscanlation } from './agcscanlation.js';
import { ags } from './ags.js';
import { ahstudios } from './ahstudios.js';
import { amascan } from './amascan.js';
export const providers = [agcscanlation, ags, ahstudios, amascan];
export const byId = id => providers.find(p => p.id === id);
