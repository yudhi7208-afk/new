// Groups saved before the Story launch do not have these package IDs yet.
// Add only missing options so later edits in the business panel take priority.
const storyRates = [[1, 6000], [3, 17000], [7, 40000], [10, 55000]];

export function withStoryPackages(catalog) {
  const pricing = Object.create(null);
  for (const [group, packages] of Object.entries(catalog.pricing)) {
    const options = [...packages];
    for (const [days, price] of storyRates) {
      const id = `story-${days}x`;
      if (packages.some(item => item.id === id)) continue;
      options.push({
        id, name: `IG Story saja · ${days}×`, price,
        features: [
          days === 1 ? '1 Story untuk 1 hari.' : `1 Story per hari selama ${days} hari.`,
          'Info Instagram: Setiap Story tayang 24 jam sejak diunggah.',
        ],
      });
    }
    pricing[group] = options;
  }
  return { ...catalog, pricing };
}
