import type { Profile, ProfileId } from '../types.ts';
import { aimbProfile } from './aimb.ts';
import { iambProfile } from './iamb.ts';

export const profiles: Readonly<Record<ProfileId, Profile>> = {
  iamb: iambProfile,
  aimb: aimbProfile,
};
