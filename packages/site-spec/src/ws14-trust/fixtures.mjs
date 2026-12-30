// Sample material describes the fixture itself, without business endorsements.
export const modules = [
  { id: 'trust.logo-strip', props: { items: [
    { label: 'Sample label', alt: 'Sample label on a neutral panel', rights: 'owned' }
  ] } },
  { id: 'trust.credentials', props: { items: [
    { title: 'Sample record', issuer: 'Demo archive', year: '2024', note: 'Illustrative entry' }
  ] } },
  { id: 'statistics.metrics-grid', props: { items: [
    { value: '2', label: 'Study panels', source: 'Sample gallery below' }
  ] } },
  { id: 'gallery.project-showcase', props: { items: [
    { title: 'First study', alt: 'Wide gradient panel', rights: 'licensed', caption: 'Opening panel' },
    { title: 'Second study', alt: 'Supporting gradient panel', rights: 'permission-granted' }
  ] } },
  { id: 'projects.project-grid', props: { items: [
    { title: 'Layout study', summary: 'A comparison of two panels', alt: 'Gradient backdrop', rights: 'owned' }
  ] } },
  { id: 'projects.progress-cards', props: { items: [
    { title: 'Sample review', progressState: 'paused', statusLabel: 'Awaiting feedback' }
  ] } }
];

export const appearances = [
  { preset: 'fieldnote', colorMode: 'light' },
  { preset: 'signal', colorMode: 'dark' }
];
