import { useCallback } from 'react';
import { useStore } from '../store.jsx';
import { REQUESTS, isApprover, isDelete, mayDecide, requestChange } from './approvals.js';
import { isLive } from './live.js';

/**
 * Runs an edit / cancellation of a saved entry.
 *   "Live" on:  nobody changes it directly. A request goes to the company e-mail; the change is made after "Approve" there.
 *   "Live" off: Hawas and Rifan change it now (logged); everyone else sends a request.
 *   Deleting and cancelling: never here for a saved entry (see useRemove); if it comes here, it is a request to Hawas.
 * Returns true when it was applied or sent.
 */
export function useChange() {
  const { act, user, S } = useStore();
  const live = isLive(S.settings);
  return useCallback(
    (action, args, { ref, summary, okMessage } = {}) => {
      const spec = REQUESTS[action];
      if (isApprover(user) && !live && !isDelete(action) && mayDecide(user, { action })) {
        return act((s) => spec.run(s, { ...args, approvedBy: user.name }), { action: spec.label, ref, detail: args.reason || summary || '' }, okMessage || 'Saved');
      }
      return act(
        (s) => requestChange(s, { action, args, ref, summary }, user),
        { action: `Asked for approval · ${spec.label}`, ref, detail: args.reason || '' },
        isDelete(action) || (isApprover(user) && !mayDecide(user, { action })) ? 'Sent to Hawas for approval' : live ? 'Not changed yet. An e-mail with “Approve” went to the company mail' : 'Sent for approval. Hawas or Rifan must approve it',
        { undo: false }
      );
    },
    [act, user, live]
  );
}
