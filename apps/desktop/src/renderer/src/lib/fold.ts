/** Lower case and without accents, so "citta" finds "Città". */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
