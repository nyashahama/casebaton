import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';

type ListState = {
  text: string;
  setText: (text: string) => void;
  lastCase: RefObject<string>;
};

const Search = createContext<ListState | null>(null);

// One instance for a list and its case details. The workspace replaces the
// instance when staff leave the section. No patient searches go into storage.
export function ListSearch({ children }: { children: ReactNode }) {
  const [text, setText] = useState('');
  const lastCase = useRef('');
  return <Search.Provider value={{ text, setText, lastCase }}>{children}</Search.Provider>;
}

export function useListSearch() {
  const search = useContext(Search);
  if (!search) throw new Error('List search requires a workspace');
  return search;
}
