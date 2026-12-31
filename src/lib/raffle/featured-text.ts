/** «A» o «A» y «B» */
export const quoted = (items: Array<{ title: string }>) => new Intl.ListFormat('es', { type: 'conjunction' }).format(items.map(({ title }) => `«${title}»`));
