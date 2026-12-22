export const activityDateFields = {
  login: 'loginTime',
  logout: 'logoutTime',
  activity: 'time',
  chat: 'createdDate',
  health: 'date'
} as const;

export type ActivityDateField = typeof activityDateFields[keyof typeof activityDateFields];
