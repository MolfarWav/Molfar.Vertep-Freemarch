/** The sections that are pages of the Journal's book, in bookmark order. */
export const BOOK_TABS = ["log", "chronicle", "quests", "people", "world"] as const;
export type BookTab = (typeof BOOK_TABS)[number];
export const isBook = (tab: string): tab is BookTab => (BOOK_TABS as readonly string[]).includes(tab);
