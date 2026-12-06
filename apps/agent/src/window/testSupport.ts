// The two translators the window's tests and stories use, over the real locale files.
import { createAgentI18n, translatorFor } from '../shared/i18n.ts';

export const en = translatorFor(createAgentI18n('en'));
export const ptBR = translatorFor(createAgentI18n('pt-BR'));
export const LANGUAGES = [
  ['en', en],
  ['pt-BR', ptBR],
] as const;
