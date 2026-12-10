export const profileIds = ['standard', 'quick', 'deep'] as const;
export type ProfileId = typeof profileIds[number];
