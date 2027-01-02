import { useCallback } from 'react';
import { useStore } from '../store.jsx';
import { REQUESTS, isApprover, isDelete, mayDecide, requestChange } from './approvals.js';
import { isLive } from './live.js';
import { ownWorkOnly } from './access.js';
import { api } from '../sync/client.js';

/**
 * Runs an edit / cancellation of a saved entry.
 *   "Live" on:  nobody changes it directly. A request goes to the company e-mail; the change is made after "Approve" there.
 *   "Live" off: the owner and the admins change it now (logged), staff their own purchase bills; everyone else sends a request.
 *   Deleting and cancelling: never here for a saved entry (see useRemove); if it comes here, it is a request to the owner.
 * A popup says what will happen first. Returns a promise: true when it was applied or sent.
 */
export function useChange() {
  const { act, user, S, confirm, preview, mode, saveNow, syncNow, toast } = useStore();
  const live = isLive(S.settings);
  return useCallback(
    (action, args, { ref, summary, okMessage, ask } = {}) => {
      const spec = REQUESTS[action];
      const lines = [ref && ['For', ref], summary && [summary], args.reason && ['Reason', args.reason]].filter(Boolean).map((l) => (l.length === 1 ? l[0] : l));
      if (isApprover(user) && !live && !isDelete(action) && mayDecide(user, { action })) {
        return act((s) => spec.run(s, { ...args, approvedBy: user.name }), { action: spec.label, ref, detail: args.reason || summary || '' }, okMessage || 'Saved', { ask: { title: `${spec.label}?`, lines, yes: ask?.amount > 0 ? undefined : 'Yes, change it', ...ask } });
      }
      if (ownWorkOnly(user) && !live && mode === 'server' && ['editPurchase', 'addSerial'].includes(action)) {
        return confirm({
          title: `${spec.label}?`,
          lines,
          text: 'The old values stay in the history.',
          effect: preview((s) => spec.run(s, { ...args })),
          yes: ask?.amount > 0 ? undefined : 'Yes, change it',
          ...ask,
          run: async () => {
            await saveNow();
            await api.ownChange({ action, args });
            await syncNow();
            toast(okMessage || 'Saved');
          },
        });
      }
      return act(
        (s) => requestChange(s, { action, args, ref, summary }, user),
        { action: `Asked for approval · ${spec.label}`, ref, detail: args.reason || '' },
        isDelete(action) || (isApprover(user) && !mayDecide(user, { action })) ? 'Sent to the owner for approval' : live ? 'Not changed yet. An e-mail with “Approve” went to the company mail' : 'Sent for approval. The owner or an admin must approve it',
        { undo: false, ask: { title: `Ask for: ${spec.label}?`, lines, text: 'Nothing changes before it is approved.', yes: 'Yes, send the request', effect: false } }
      );
    },
    [act, user, live, confirm, preview, mode, saveNow, syncNow, toast]
  );
}
