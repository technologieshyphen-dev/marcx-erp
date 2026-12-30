// Any number or id that is shown in a list → the screen that opens that record.
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '../store.jsx';
import { refPath } from './refpath.js';

/** → open(ref, …other refs): opens the first one that has a screen. */
export function useOpenRef() {
  const { S, user, toast } = useStore();
  const nav = useNavigate();
  return useCallback(
    (...refs) => {
      const to = refs.map((r) => refPath(S, user, r)).find(Boolean);
      if (to) nav(to);
      else toast('This entry has no screen of its own', 'neg');
    },
    [S, user, nav, toast]
  );
}
