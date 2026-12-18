export type AppSource = 'planet' | 'myplanet' | 'myplanet-lite' | 'public-link';
export type AppSourceFilter = AppSource | '';

export const appSources: { value: AppSource, label: string }[] = [
  { value: 'planet', label: $localize`Planet` },
  { value: 'myplanet', label: $localize`myPlanet` },
  { value: 'myplanet-lite', label: $localize`myPlanet Lite` }
];

const submissionSources: typeof appSources = [ ...appSources, { value: 'public-link', label: $localize`Public link` } ];

const normalizeAppSource = (value: any): AppSource | undefined => {
  const normalizedValue = typeof value === 'string' ? value.toLowerCase() : value;
  return submissionSources.find(source => source.value === normalizedValue)?.value;
};

export const appSourceOf = (doc: any): AppSource => {
  const appSource = normalizeAppSource(doc?.app);
  if (appSource) {
    return appSource;
  }
  return doc?.androidId === undefined ? 'planet' : 'myplanet';
};

export const appSourceLabel = (doc: any): string =>
  submissionSources.find(source => source.value === appSourceOf(doc)).label;

export const isFromAppSource = (doc: any, filter: AppSourceFilter): boolean =>
  filter === '' || appSourceOf(doc) === filter;
